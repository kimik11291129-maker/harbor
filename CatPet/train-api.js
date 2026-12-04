const fs = require('node:fs/promises');
const path = require('node:path');
const { createTrainRun } = require('./train-run.js');

const trainRoot = path.resolve(__dirname, process.env.CATPET_TRAIN_ROOT || 'train');
const dataRoot = path.join(trainRoot, 'data');
const training = createTrainRun(trainRoot);
const sessionId = /^\d{8}-\d{6}-\d{2}(?![\s\S])/;
const frameName = /^\d{4}\.jpg(?![\s\S])/;
const pointNames = ['head', 'rump', 'sideA', 'sideB'];
const jsonLimit = 64 * 1024;
const frameLimit = 2 * 1024 * 1024;
let pendingWrite = Promise.resolve();

class RequestError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function readBody(request, limit, type) {
  if (Number(request.headers['content-length']) > limit) {
    request.resume();
    throw new RequestError(413);
  }
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== type) {
    request.resume();
    throw new RequestError(415);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
      else {
        chunks.length = 0;
        reject(new RequestError(413));
      }
    });
    request.once('end', () => resolve(Buffer.concat(chunks)));
    request.once('error', reject);
  });
}

async function readJson(request) {
  const body = await readBody(request, jsonLimit, 'application/json');
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new RequestError(400);
  }
}

async function readSessionInput(request) {
  const input = await readJson(request);
  const { kind, width, height, points } = input ?? {};
  if (!['plush', 'empty'].includes(kind)
      || ![width, height].every((size) => Number.isSafeInteger(size) && size > 0)) {
    throw new RequestError(400);
  }
  if (kind === 'empty') {
    if (points !== null) throw new RequestError(400);
    return { kind, width, height, points };
  }
  const entries = pointNames.map((name) => [name, points?.[name]]);
  if (!entries.every(([, point]) => Array.isArray(point) && point.length === 2
      && point.every(Number.isFinite))) throw new RequestError(400);
  return { kind, width, height, points: Object.fromEntries(entries) };
}

function serializeWrite(write) {
  const result = pendingWrite.then(write);
  pendingWrite = result.catch(() => {});
  return result;
}

async function readMeta(directory) {
  return JSON.parse(await fs.readFile(path.join(directory, 'meta.json'), 'utf8'));
}

async function writeMeta(directory, meta) {
  const temporary = path.join(directory, 'meta.json.tmp');
  await fs.writeFile(temporary, JSON.stringify(meta, null, 2) + '\n', 'utf8');
  await fs.rename(temporary, path.join(directory, 'meta.json'));
}

async function listSessions() {
  const entries = await fs.readdir(dataRoot, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const sessions = [];
  let plushSessions = 0, plushFrames = 0, emptyFrames = 0;
  for (const entry of entries) {
    if (!entry.isDirectory() || !sessionId.test(entry.name)) continue;
    const { id, kind, width, height, points, frames } = await readMeta(path.join(dataRoot, entry.name));
    sessions.push({ id, kind, width, height, points, frames: frames.length });
    if (kind === 'plush') {
      plushSessions++;
      plushFrames += frames.length;
    } else emptyFrames += frames.length;
  }
  sessions.sort((a, b) => b.id.localeCompare(a.id));
  return { sessions, plushSessions, plushFrames, emptyFrames };
}

async function createSession(input) {
  await fs.mkdir(dataRoot, { recursive: true });
  const createdAt = new Date().toISOString();
  const prefix = createdAt.slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  for (let number = 1; number <= 99; number++) {
    const id = `${prefix}-${String(number).padStart(2, '0')}`;
    const directory = path.join(dataRoot, id);
    try {
      await fs.mkdir(directory);
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    try {
      await writeMeta(directory, { id, ...input, frames: [], createdAt });
    } catch (error) {
      await fs.rm(directory, { recursive: true, force: true });
      throw error;
    }
    return { id };
  }
  throw new RequestError(409);
}

async function addFrame(directory, jpeg) {
  if (jpeg.length < 4 || jpeg.readUInt16BE(0) !== 0xffd8 || jpeg.readUInt16BE(jpeg.length - 2) !== 0xffd9) {
    throw new RequestError(400);
  }
  const meta = await readMeta(directory);
  if (meta.frames.length >= 9999) throw new RequestError(409);
  const name = `${String(meta.frames.length + 1).padStart(4, '0')}.jpg`;
  const file = path.join(directory, name);
  await fs.writeFile(file, jpeg);
  meta.frames.push(name);
  try {
    await writeMeta(directory, meta);
  } catch (error) {
    await fs.rm(file, { force: true });
    throw error;
  }
  return { name };
}

async function route(request, response, parts) {
  const { method, headers, socket } = request;
  if (['POST', 'DELETE'].includes(method) && headers.origin !== undefined
      && headers.origin !== `http://localhost:${socket.localPort}`) throw new RequestError(403);
  const [resource, id, action] = parts;
  if (resource === 'run' && parts.length === 1) {
    if (method === 'GET') return sendJson(response, 200, training.status());
    if (method !== 'POST') throw new RequestError(405);
    if (training.status().state === 'running') {
      request.resume();
      return sendJson(response, 409, { message: '이미 학습 중입니다' });
    }
    const input = await readJson(request);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RequestError(400);
    const { epochs } = input;
    if (epochs !== undefined && (!Number.isInteger(epochs) || epochs < 1 || epochs > 300)) {
      throw new RequestError(400);
    }
    const { code, body } = training.start(epochs);
    return sendJson(response, code, body);
  }
  if (resource !== 'sessions' || parts.length > 3) throw new RequestError(404);
  if (id !== undefined && !sessionId.test(id)) throw new RequestError(400);

  if (id === undefined) {
    if (method === 'GET') return sendJson(response, 200, await serializeWrite(listSessions));
    if (method === 'POST') {
      const input = await readSessionInput(request);
      return sendJson(response, 201, await serializeWrite(() => createSession(input)));
    }
    throw new RequestError(405);
  }

  const directory = path.join(dataRoot, id);
  if (action === undefined && method === 'DELETE') {
    await serializeWrite(() => fs.rm(directory, { recursive: true }));
    return sendJson(response, 200, { ok: true });
  }
  if (action === 'frames' && method === 'POST') {
    const jpeg = await readBody(request, frameLimit, 'image/jpeg');
    return sendJson(response, 201, await serializeWrite(() => addFrame(directory, jpeg)));
  }
  if (action !== undefined && method === 'GET') {
    if (!frameName.test(action)) throw new RequestError(400);
    const jpeg = await serializeWrite(async () => {
      const { frames } = await readMeta(directory);
      if (!frames.includes(action)) throw new RequestError(404);
      return fs.readFile(path.join(directory, action));
    });
    response.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': jpeg.length });
    return response.end(jpeg);
  }
  throw new RequestError(405);
}

async function handleTrainApi(request, response) {
  const pathname = request.url.split('?')[0];
  if (!pathname.startsWith('/api/train/')) return false;
  try {
    await route(request, response, pathname.slice('/api/train/'.length).split('/').map(decodeURIComponent));
  } catch (error) {
    request.resume();
    const status = error.status ?? (error instanceof URIError ? 400 : error.code === 'ENOENT' ? 404 : 500);
    sendJson(response, status, { error: status });
  }
  return true;
}

module.exports = { handleTrainApi, trainRoot, stopTraining: training.stop };
