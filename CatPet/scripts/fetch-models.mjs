import { mkdir, stat, writeFile, rename, rm } from 'node:fs/promises';

const models = [
  ['object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite', 7254339],
  ['hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', 7819105],
  ['interactive_segmenter/magic_touch/float32/1/magic_touch.tflite', 6227884],
];
const directory = new URL('../models/', import.meta.url);
await mkdir(directory, { recursive: true });
for (const [path, size] of models) {
  const name = path.split('/').at(-1);
  const destination = new URL(name, directory);
  const existing = await stat(destination, { throwIfNoEntry: false });
  if (existing?.isFile() && existing.size === size) {
    console.log(`${name}: ${size} bytes (existing)`);
    continue;
  }
  const response = await fetch(`https://storage.googleapis.com/mediapipe-models/${path}`, {
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length !== size) throw new Error(`${name}: ${data.length} bytes, expected ${size}`);
  const temporary = new URL(`${name}.${process.pid}.part`, directory);
  try {
    await writeFile(temporary, data);
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`${name}: ${size} bytes`);
}
