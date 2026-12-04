import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

// Ensure MediaPipe model files are downloaded into models/
execFileSync(process.execPath, [path.join(root, 'scripts', 'fetch-models.mjs')], {
  cwd: root,
  stdio: 'inherit',
});

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

// 1. Copy public/
await cp(path.join(root, 'public'), dist, { recursive: true });

// 2. Copy models/
await cp(path.join(root, 'models'), path.join(dist, 'models'), { recursive: true });

// 3. Copy @mediapipe/tasks-vision (vision_bundle.mjs + wasm/)
const visionSrc = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision');
const visionDest = path.join(dist, 'vendor', 'vision');
await mkdir(visionDest, { recursive: true });
await cp(path.join(visionSrc, 'vision_bundle.mjs'), path.join(visionDest, 'vision_bundle.mjs'));
await cp(path.join(visionSrc, 'wasm'), path.join(visionDest, 'wasm'), { recursive: true });

// 4. Copy onnxruntime-web/dist (*.mjs, *.wasm)
const ortSrc = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
const ortDest = path.join(dist, 'vendor', 'ort');
await mkdir(ortDest, { recursive: true });
for (const entry of await readdir(ortSrc)) {
  if (entry.endsWith('.mjs') || entry.endsWith('.wasm')) {
    await cp(path.join(ortSrc, entry), path.join(ortDest, entry));
  }
}

// 5. Copy optional trained pose model if present
const trainModelDir = path.join(root, 'train', 'model');
for (const name of ['plush-pose.json', 'plush-pose.onnx']) {
  const srcFile = path.join(trainModelDir, name);
  const info = await stat(srcFile).catch(() => null);
  if (info?.isFile()) {
    await mkdir(path.join(dist, 'train-model'), { recursive: true });
    await cp(srcFile, path.join(dist, 'train-model', name));
  }
}

console.log(`Built static CatPet bundle at ${dist}`);
