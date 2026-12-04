import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

async function browserTarget(profile, browserDone) {
  const file = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 80; i++) {
    if (browserDone()) throw new Error('Browser exited before opening DevTools');
    if (existsSync(file)) {
      try {
        const [port] = (await readFile(file, 'utf8')).split(/\r?\n/);
        const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
          signal: AbortSignal.timeout(1000),
        });
        const target = (await response.json()).find(({ type }) => type === 'page');
        if (target) return target.webSocketDebuggerUrl;
      } catch { /* Retry while the debugging endpoint starts. */ }
    }
    await sleep(250);
  }
  throw new Error('Browser DevTools endpoint did not open');
}

async function connect(socket, errors) {
  await new Promise((resolveOpen, reject) => {
    const timeout = setTimeout(() => reject(new Error('WebSocket connection timed out')), 10000);
    socket.addEventListener('open', () => { clearTimeout(timeout); resolveOpen(); }, { once: true });
    socket.addEventListener('error', () => {
      clearTimeout(timeout);
      reject(new Error('WebSocket connection failed'));
    }, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
    if (message.method === 'Runtime.exceptionThrown') {
      const detail = message.params.exceptionDetails;
      errors.push(detail.exception?.description ?? detail.text);
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map((arg) => arg.description ?? arg.value ?? arg.type).join(' '));
    }
  });
  socket.addEventListener('close', () => {
    for (const finish of pending.values()) finish({ error: { message: 'DevTools connection closed' } });
  });
  return (method, params = {}) => new Promise((resolveCall, reject) => {
    if (socket.readyState !== WebSocket.OPEN) {
      reject(new Error('DevTools connection is closed'));
      return;
    }
    const id = ++sequence;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${method} timed out`));
    }, 20000);
    pending.set(id, (message) => {
      clearTimeout(timeout);
      pending.delete(id);
      if (message.error) reject(new Error(`${method}: ${message.error.message}`));
      else resolveCall(message.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function playScenario(send, actions, out) {
  const mouse = (type, x, y, options) => send('Input.dispatchMouseEvent', { type, x, y, ...options });
  for (const action of actions) {
    switch (action.type) {
      case 'wait':
        await sleep(action.ms);
        break;
      case 'move':
        await mouse('mouseMoved', action.x, action.y);
        break;
      case 'glide':
      case 'drag': {
        if (!Number.isSafeInteger(action.steps) || action.steps < 1) {
          throw new Error(`${action.type} steps must be a positive integer`);
        }
        const dragging = action.type === 'drag';
        if (dragging) {
          await mouse('mousePressed', action.x0, action.y0, { button: 'left', buttons: 1, clickCount: 1 });
        }
        for (let i = 0; i <= action.steps; i++) {
          const progress = i / action.steps;
          await mouse('mouseMoved', action.x0 + (action.x1 - action.x0) * progress,
            action.y0 + (action.y1 - action.y0) * progress, dragging ? { buttons: 1 } : undefined);
          if (i < action.steps) await sleep(action.ms ?? 25);
        }
        if (dragging) {
          await mouse('mouseReleased', action.x1, action.y1, { button: 'left', buttons: 0, clickCount: 1 });
        }
        break;
      }
      case 'click':
        await mouse('mousePressed', action.x, action.y, { button: 'left', buttons: 1, clickCount: 1 });
        await mouse('mouseReleased', action.x, action.y, { button: 'left', buttons: 0, clickCount: 1 });
        break;
      case 'shot': {
        const { file, clip } = action;
        const extension = extname(file).toLowerCase();
        if (file !== basename(file) || !['.png', '.jpg', '.jpeg'].includes(extension)) {
          throw new Error('shot file must be a PNG or JPEG filename');
        }
        const options = extension === '.png' ? { format: 'png' } : { format: 'jpeg', quality: 90 };
        if (clip !== undefined) {
          const { x, y, width, height, scale } = clip ?? {};
          if (![x, y, width, height, scale].every(Number.isFinite)
              || x < 0 || y < 0 || width <= 0 || height <= 0 || scale <= 0) {
            throw new Error('shot clip requires nonnegative x/y and positive width/height/scale');
          }
          options.clip = { x, y, width, height, scale };
        }
        const { data } = await send('Page.captureScreenshot', options);
        await writeFile(join(out, file), Buffer.from(data, 'base64'));
        break;
      }
      case 'viewport':
        await send('Emulation.setDeviceMetricsOverride', {
          width: action.width, height: action.height, deviceScaleFactor: action.dpr ?? 1,
          mobile: action.mobile ?? false,
        });
        if (action.mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
        break;
      case 'swipe': {
        // 손가락 하나로 민다. hold가 참이면 손가락을 떼지 않고 끝낸다(lift로 뗀다).
        if (!Number.isSafeInteger(action.steps) || action.steps < 1) {
          throw new Error('swipe steps must be a positive integer');
        }
        const touch = (type, x, y) => send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y }] });
        await touch('touchStart', action.x0, action.y0);
        for (let i = 1; i <= action.steps; i++) {
          const progress = i / action.steps;
          await sleep(action.ms ?? 25);
          await touch('touchMove', action.x0 + (action.x1 - action.x0) * progress,
            action.y0 + (action.y1 - action.y0) * progress);
        }
        if (!action.hold) await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        break;
      }
      case 'lift':
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        break;
      case 'eval': {
        const { result, exceptionDetails } = await send('Runtime.evaluate', {
          expression: action.expression, returnByValue: true, awaitPromise: true,
        });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        console.log(JSON.stringify(result.value ?? null));
        break;
      }
      default:
        throw new Error(`Unknown scenario action: ${action.type}`);
    }
  }
}

async function run(args) {
  const { values } = parseArgs({ args, options: {
    url: { type: 'string' }, out: { type: 'string' }, scenario: { type: 'string' },
    'fake-video': { type: 'string' },
  } });
  const { url, out, scenario, 'fake-video': fakeVideo } = values;
  if (!url || !out || !scenario) throw new Error('run requires --url, --out and --scenario');
  const actions = JSON.parse(await readFile(scenario, 'utf8'));
  if (!Array.isArray(actions)) throw new Error('Scenario must be a JSON array');
  const executable = existsSync(CHROME) ? CHROME : EDGE;
  if (!existsSync(executable)) throw new Error('Chrome and Edge were not found');
  if (fakeVideo && !existsSync(resolve(fakeVideo))) throw new Error('Fake video file was not found');
  await mkdir(out, { recursive: true });
  const profile = await mkdtemp(join(tmpdir(), 'catpet-shot-'));
  const flags = ['--headless=new', '--no-first-run', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--window-size=1280,900'];
  if (fakeVideo) flags.push('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-video-capture=${resolve(fakeVideo)}`);
  const browser = spawn(executable, [...flags, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let finished = false;
  const exited = new Promise((resolveExit) => {
    const finish = () => { finished = true; resolveExit(); };
    browser.once('exit', finish);
    browser.once('error', finish);
  });
  const errors = [];
  let socket, send;
  try {
    socket = new WebSocket(await browserTarget(profile, () => finished));
    send = await connect(socket, errors);
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
    });
    const navigation = await send('Page.navigate', { url });
    if (navigation.errorText) throw new Error(navigation.errorText);
    await playScenario(send, actions, out);
  } finally {
    if (!finished && send) {
      await Promise.race([send('Browser.close').catch(() => {}), exited, sleep(2000)]);
    }
    socket?.close();
    if (!finished) await Promise.race([exited, sleep(2000)]);
    if (!finished) {
      browser.kill();
      await exited;
    }
    // The target is the private profile returned by mkdtemp above.
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    console.log(`콘솔 오류 ${errors.length}건`);
    for (const error of errors) console.log(error);
  }
}

async function makeMjpeg([output, count, ...paths]) {
  const repetitions = Number(count);
  if (!output || !paths.length || !Number.isSafeInteger(repetitions) || repetitions < 1) {
    throw new Error('mjpeg requires output, a positive repeat count and JPEG files');
  }
  const images = await Promise.all(paths.map((path) => readFile(path)));
  for (const data of images) {
    if (data[0] !== 0xff || data[1] !== 0xd8 || data.at(-2) !== 0xff || data.at(-1) !== 0xd9) {
      throw new Error('Invalid JPEG frame');
    }
  }
  await mkdir(dirname(output), { recursive: true });
  const file = await open(output, 'w');
  try {
    for (const image of images) {
      for (let i = 0; i < repetitions; i++) await file.writeFile(image);
    }
  } finally {
    await file.close();
  }
}

const [command, ...args] = process.argv.slice(2);
if (command === 'run') await run(args);
else if (command === 'mjpeg') await makeMjpeg(args);
else throw new Error('Expected run or mjpeg');
