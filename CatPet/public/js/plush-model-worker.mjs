import * as ort from '/vendor/ort/ort.webgpu.min.mjs';

const SIZE = 640;
const PIXELS = SIZE * SIZE;
const CANDIDATES = 8400;
const POINT_NAMES = ['head', 'rump', 'sideA', 'sideB'];
const MODEL_URL = '/train-model/plush-pose.onnx';
ort.env.wasm.wasmPaths = '/vendor/ort/';
ort.env.webgpu.powerPreference = 'high-performance';

const canvas = new OffscreenCanvas(SIZE, SIZE);
const pen = canvas.getContext('2d', { willReadFrequently: true });
const input = new ort.Tensor('float32', new Float32Array(3 * PIXELS), [1, 3, SIZE, SIZE]);
let session;
let provider;

async function openSession(executionProvider) {
  session = await ort.InferenceSession.create(MODEL_URL, {
    executionProviders: [executionProvider],
  });
  provider = executionProvider;
}

function prepareInput(bitmap) {
  const scale = SIZE / Math.max(bitmap.width, bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const left = Math.floor((SIZE - width) / 2);
  const top = Math.floor((SIZE - height) / 2);
  pen.fillStyle = 'rgb(114, 114, 114)';
  pen.fillRect(0, 0, SIZE, SIZE);
  pen.drawImage(bitmap, left, top, width, height);
  const { data: rgba } = pen.getImageData(0, 0, SIZE, SIZE);
  const { data } = input;
  for (let i = 0; i < PIXELS; i++) {
    data[i] = rgba[4 * i] / 255;
    data[PIXELS + i] = rgba[4 * i + 1] / 255;
    data[2 * PIXELS + i] = rgba[4 * i + 2] / 255;
  }
  return { scale, left, top };
}

function decode(output, { scale, left, top }) {
  if (output?.dims.join(',') !== `1,17,${CANDIDATES}`) {
    throw new Error('ONNX 출력 형식이 올바르지 않습니다');
  }
  const { data } = output;
  let best = -1;
  let score = 0;
  for (let i = 0; i < CANDIDATES; i++) {
    const confidence = data[4 * CANDIDATES + i];
    if (Number.isFinite(confidence) && confidence > score) {
      best = i;
      score = confidence;
    }
  }
  if (best < 0) return { score: 0, points: null, pointScores: [0, 0, 0, 0] };
  const points = {};
  const pointScores = [];
  for (const [index, name] of POINT_NAMES.entries()) {
    const row = 5 + 3 * index;
    const x = (data[row * CANDIDATES + best] - left) / scale;
    const y = (data[(row + 1) * CANDIDATES + best] - top) / scale;
    const confidence = data[(row + 2) * CANDIDATES + best];
    if (![x, y, confidence].every(Number.isFinite)) {
      throw new Error('ONNX 점 좌표나 점수가 올바르지 않습니다');
    }
    points[name] = { x, y };
    pointScores.push(confidence);
  }
  return { score, points, pointScores };
}

function reportError(error) {
  self.postMessage({ type: 'error', message: String(error) });
}

async function runInference() {
  try {
    return await session.run({ images: input });
  } catch (error) {
    if (provider !== 'webgpu') throw error;
    try {
      await session.release().catch(() => {});
      await openSession('wasm');
      return await session.run({ images: input });
    } catch (fallbackError) {
      throw new Error(`WebGPU: ${error} / WASM: ${fallbackError}`);
    }
  }
}

self.onmessage = async ({ data: { type, bitmap, time } }) => {
  if (type !== 'frame') return;
  try {
    let transform;
    try {
      transform = prepareInput(bitmap);
    } finally {
      bitmap.close();
    }
    const { output0 } = await runInference();
    try {
      self.postMessage({ type: 'result', time, ...decode(output0, transform) });
    } finally {
      output0?.dispose();
    }
  } catch (error) {
    reportError(error);
  }
};

async function initialize() {
  let gpuError;
  if (navigator.gpu) {
    try {
      await openSession('webgpu');
    } catch (error) {
      gpuError = error;
    }
  }
  if (!session) {
    try {
      await openSession('wasm');
    } catch (error) {
      throw gpuError ? new Error(`WebGPU: ${gpuError} / WASM: ${error}`) : error;
    }
  }
  self.postMessage({ type: 'ready' });
}

initialize().catch(reportError);
