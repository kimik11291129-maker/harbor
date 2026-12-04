let visionFiles;

async function loadVision() {
  const vision = await import('/vendor/vision/vision_bundle.mjs');
  const files = await vision.FilesetResolver.forVisionTasks('/vendor/vision/wasm');
  return { vision, files };
}

async function createTask(name, model, options) {
  const { vision, files } = await (visionFiles ??= loadVision());
  const modelAssetPath = `/models/${model}`;
  try {
    return await vision[name].createFromOptions(files, {
      ...options, baseOptions: { modelAssetPath, delegate: 'GPU' },
    });
  } catch {
    return vision[name].createFromOptions(files, {
      ...options, baseOptions: { modelAssetPath, delegate: 'CPU' },
    });
  }
}

export function createObjectDetector() {
  return createTask('ObjectDetector', 'efficientdet_lite0.tflite', {
    runningMode: 'VIDEO', scoreThreshold: 0.3, maxResults: 5,
  });
}

export function createHandLandmarker() {
  return createTask('HandLandmarker', 'hand_landmarker.task', {
    runningMode: 'VIDEO', numHands: 1,
  });
}

export function createInteractiveSegmenter() {
  return createTask('InteractiveSegmenter', 'magic_touch.tflite', {
    outputCategoryMask: true, outputConfidenceMasks: false,
  });
}
