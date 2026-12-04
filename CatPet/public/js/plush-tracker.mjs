const ACCEPT_LABELS = ['cat', 'teddy bear', 'dog', 'bear', 'sheep'];
const BINS = 64;
const SMOOTHING = 0.3;

function overlap(a, b) {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  const intersection = Math.max(0, width) * Math.max(0, height);
  return intersection / (a.width * a.height + b.width * b.height - intersection);
}

function overlapsHand(box, hand) {
  if (!box || !hand) return false;
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  const w = (hand.x1 - hand.x0) / 2;
  const h = (hand.y1 - hand.y0) / 2;
  const dx = hand.x0 + w - box.cx;
  const dy = hand.y0 + h - box.cy;
  const c = Math.abs(cos);
  const s = Math.abs(sin);
  return Math.abs(dx) <= w + box.halfLong * c + box.halfShort * s
    && Math.abs(dy) <= h + box.halfLong * s + box.halfShort * c
    && Math.abs(dx * cos + dy * sin) <= box.halfLong + w * c + h * s
    && Math.abs(-dx * sin + dy * cos) <= box.halfShort + w * s + h * c;
}

function detectionBox({ x, y, width, height }) {
  return { cx: x + width / 2, cy: y + height / 2,
    halfLong: Math.max(width, height) / 2, halfShort: Math.min(width, height) / 2,
    angle: width >= height ? 0 : Math.PI / 2 };
}

function readDetections(detector, video, time) {
  return detector.detectForVideo(video, time).detections.flatMap(({ categories, boundingBox }) => {
    const best = categories[0];
    if (!best || !boundingBox || boundingBox.width <= 0 || boundingBox.height <= 0) return [];
    const { originX: x, originY: y, width, height } = boundingBox;
    return [{ label: best.categoryName, score: best.score, box: { x, y, width, height } }];
  });
}

function* maskPoints(mask, width, height) {
  const scaleX = width / mask.width;
  const scaleY = height / mask.height;
  for (let i = 0; i < mask.pixels.length; i++) {
    if (mask.pixels[i]) yield [(i % mask.width + 0.5) * scaleX, (Math.floor(i / mask.width) + 0.5) * scaleY];
  }
}

function principalAngle(mask, width, height) {
  let count = 0, xSum = 0, ySum = 0, xx = 0, yy = 0, xy = 0;
  for (const [x, y] of maskPoints(mask, width, height)) {
    count++;
    xSum += x;
    ySum += y;
    xx += x * x;
    yy += y * y;
    xy += x * y;
  }
  if (count < 2) return null;
  const varianceDifference = xx - yy - (xSum * xSum - ySum * ySum) / count;
  const covariance = xy - xSum * ySum / count;
  return 0.5 * Math.atan2(2 * covariance, varianceDifference);
}

function maskGeometry(mask, width, height) {
  const angle = principalAngle(mask, width, height);
  if (angle === null) return null;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const points = [];
  let minLong = Infinity, maxLong = -Infinity;
  for (const [x, y] of maskPoints(mask, width, height)) {
    const long = x * cos + y * sin;
    points.push([long, -x * sin + y * cos]);
    minLong = Math.min(minLong, long);
    maxLong = Math.max(maxLong, long);
  }
  const binSize = (maxLong - minLong) / BINS;
  if (!binSize) return null;
  const binOf = (long) => Math.min(BINS - 1, Math.floor((long - minLong) / binSize));
  const bins = Array.from({ length: BINS }, () => ({ min: Infinity, max: -Infinity }));
  for (const [long, short] of points) {
    const bin = bins[binOf(long)];
    bin.min = Math.min(bin.min, short);
    bin.max = Math.max(bin.max, short);
  }
  const widths = bins.map(({ min, max }) => max - min);
  const maxWidth = Math.max(...widths);
  if (maxWidth <= 0) return null;
  const bodyWidth = maxWidth * 0.45;
  let first = widths.indexOf(maxWidth), last = first;
  while (first > 0 && widths[first - 1] >= bodyWidth) first--;
  while (last + 1 < BINS && widths[last + 1] >= bodyWidth) last++;
  const shortValues = [];
  let bodyMin = Infinity, bodyMax = -Infinity;
  for (const [long, short] of points) {
    const index = binOf(long);
    if (index < first || index > last) continue;
    shortValues.push(short);
    bodyMin = Math.min(bodyMin, long);
    bodyMax = Math.max(bodyMax, long);
  }
  shortValues.sort((a, b) => a - b);
  const low = shortValues[Math.floor((shortValues.length - 1) * 0.02)];
  const high = shortValues[Math.ceil((shortValues.length - 1) * 0.98)];
  const centerLong = (bodyMin + bodyMax) / 2;
  const centerShort = (low + high) / 2;
  const minusTail = first > 0 && Number.isFinite(widths[first - 1]);
  const plusTail = last + 1 < BINS && Number.isFinite(widths[last + 1]);
  return {
    box: { cx: centerLong * cos - centerShort * sin, cy: centerLong * sin + centerShort * cos,
      halfLong: (bodyMax - bodyMin) / 2, halfShort: (high - low) / 2, angle },
    tailHead: Number(minusTail) - Number(plusTail),
    longBounds: [minLong - centerLong, maxLong - centerLong],
  };
}

function segmentAt(segmenter, frame, point) {
  if (point.x < 0 || point.y < 0 || point.x >= 1 || point.y >= 1) return null;
  let mask;
  segmenter.segment(frame, { keypoint: point }, ({ categoryMask }) => {
    if (!categoryMask) return;
    const { width, height } = categoryMask;
    const raw = categoryMask.getAsUint8Array();
    const selected = raw[Math.floor(point.y * height) * width + Math.floor(point.x * width)];
    mask = { width, height, pixels: raw.map((value) => Number(value === selected)) };
  });
  return mask ?? null;
}

function describeMask(mask, frame) {
  const geometry = maskGeometry(mask, frame.width, frame.height);
  return geometry?.box.halfLong > 0 && geometry.box.halfShort > 0 ? { ...geometry, mask } : null;
}

function maskArea(mask) {
  return mask.pixels.reduce((area, pixel) => area + pixel, 0);
}

function touchesMask(a, b) {
  if (a.width !== b.width || a.height !== b.height) return false;
  const { width, pixels } = a;
  for (let i = 0; i < pixels.length; i++) {
    if (!b.pixels[i]) continue;
    const x = i % width;
    if (pixels[i] || pixels[i - width] || pixels[i + width]
        || (x > 0 && pixels[i - 1]) || (x + 1 < width && pixels[i + 1])) return true;
  }
  return false;
}

function unionMask(a, b) {
  return { ...a, pixels: a.pixels.map((pixel, index) => pixel | b.pixels[index]) };
}

function imagePoint(box, seed, frame) {
  const cos = Math.cos(box.angle), sin = Math.sin(box.angle);
  const long = seed.long * box.halfLong, short = seed.short * box.halfShort;
  return {
    x: (box.cx + long * cos - short * sin) / frame.width,
    y: (box.cy + long * sin + short * cos) / frame.height,
  };
}

function relativeSeed(box, point, frame) {
  const cos = Math.cos(box.angle), sin = Math.sin(box.angle);
  const dx = point.x * frame.width - box.cx, dy = point.y * frame.height - box.cy;
  return {
    long: (dx * cos + dy * sin) / box.halfLong,
    short: (-dx * sin + dy * cos) / box.halfShort,
  };
}

function expandMask(segmenter, frame, first, point) {
  const [start, end] = first.longBounds;
  const distance = 0.25 * (end - start);
  const originalArea = maskArea(first.mask);
  let combined = first.mask;
  const points = [point];
  for (const long of [start - distance, end + distance]) {
    const seed = imagePoint(first.box, { long: long / first.box.halfLong, short: 0 }, frame);
    const extra = segmentAt(segmenter, frame, seed);
    if (!extra) continue;
    const ratio = maskArea(extra) / originalArea;
    if (ratio < 0.1 || ratio > 1.2 || !touchesMask(first.mask, extra)) continue;
    points.push(seed);
    combined = unionMask(combined, extra);
  }
  return { combined, points };
}

function darkEnd(frame, box, mask) {
  const { width, height } = frame;
  const { cx, cy, angle, halfLong, halfShort } = box;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const radiusX = Math.abs(cos) * halfLong + Math.abs(sin) * halfShort;
  const radiusY = Math.abs(sin) * halfLong + Math.abs(cos) * halfShort;
  const rgba = frame.getContext('2d').getImageData(0, 0, width, height).data;
  const total = [0, 0], dark = [0, 0];
  for (let y = Math.max(0, Math.floor(cy - radiusY)); y < Math.min(height, cy + radiusY); y++) {
    for (let x = Math.max(0, Math.floor(cx - radiusX)); x < Math.min(width, cx + radiusX); x++) {
      const long = (x + 0.5 - cx) * cos + (y + 0.5 - cy) * sin;
      const short = -(x + 0.5 - cx) * sin + (y + 0.5 - cy) * cos;
      if (Math.abs(long) < halfLong / 3 || Math.abs(long) > halfLong || Math.abs(short) > halfShort) continue;
      if (mask && !mask.pixels[Math.floor(y * mask.height / height) * mask.width + Math.floor(x * mask.width / width)]) continue;
      const end = Number(long > 0);
      const i = (y * width + x) * 4;
      total[end]++;
      if (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2] < 70) dark[end]++;
    }
  }
  if (!total[0] || !total[1]) return 0;
  const difference = dark[1] / total[1] - dark[0] / total[0];
  return Math.abs(difference) >= 0.03 ? Math.sign(difference) : 0;
}

function alignBox(candidate, previous) {
  if (!previous) return { box: candidate, sign: 1 };
  const turns = Math.round((previous.angle - candidate.angle) / Math.PI);
  const box = {};
  for (const key of Object.keys(candidate)) {
    const value = key === 'angle' ? candidate.angle + turns * Math.PI : candidate[key];
    box[key] = previous[key] + (value - previous[key]) * SMOOTHING;
  }
  return { box, sign: turns % 2 ? -1 : 1 };
}

export function createPlushTracker({ detector, segmenter, plushModel }) {
  let current, nextSample, lastSeen, lastDetection, mask, previousHead, headStreak;
  let lastModelRequest = -Infinity;
  let lastModelTime = -Infinity;
  let seeds = [];
  let detections = [];
  let hand;
  const frame = document.createElement('canvas');
  frame.getContext('2d', { willReadFrequently: true });

  function setMode(mode) {
    if (mode !== 'auto' && mode !== 'manual') throw new Error(`Unknown mode: ${mode}`);
    clear(mode);
  }

  function clear(mode) {
    current = { status: 'searching', mode, box: null, headSign: 0 };
    nextSample = -Infinity;
    lastModelTime = lastModelRequest;
    lastSeen = -Infinity;
    lastDetection = mask = null;
    seeds = [];
    previousHead = headStreak = 0;
    detections = [];
  }

  function reset() {
    clear(current.mode);
  }

  function accept(candidate, image, time) {
    const { box, sign } = alignBox(candidate.box, current.box);
    const head = (candidate.headSign ?? (darkEnd(image, candidate.box, candidate.mask) || candidate.tailHead || 0)) * sign;
    headStreak = head && head === previousHead ? headStreak + 1 : Number(Boolean(head));
    previousHead = head;
    current = { ...current, status: 'tracking', box, ...(candidate.classification ?? {}) };
    if (headStreak >= 3) current.headSign = head;
    mask = candidate.mask ?? null;
    lastSeen = time;
  }

  function pick(xNorm, yNorm, frameCanvas) {
    if (!Number.isFinite(xNorm) || !Number.isFinite(yNorm) || xNorm < 0 || yNorm < 0
        || xNorm >= 1 || yNorm >= 1 || !frameCanvas.width || !frameCanvas.height) return;
    if (current.mode !== 'manual') setMode('manual');
    if (seeds.length >= 5 || overlapsHand(current.box, hand)) return;
    const point = { x: xNorm, y: yNorm };
    const picked = segmentAt(segmenter, frameCanvas, point);
    if (!picked) return;

    let selection;
    if (seeds.length) {
      const points = seeds.map((seed) => imagePoint(current.box, seed, frameCanvas));
      const currentMask = maskFromPoints(frameCanvas, points);
      if (!currentMask || !touchesMask(currentMask, picked) || maskArea(picked) > 2 * maskArea(currentMask)) return;
      selection = { combined: unionMask(currentMask, picked), points: [...points, point] };
    } else {
      const first = describeMask(picked, frameCanvas);
      if (!first || overlapsHand(first.box, hand)) return;
      selection = expandMask(segmenter, frameCanvas, first, point);
    }

    const candidate = describeMask(selection.combined, frameCanvas);
    if (!candidate || overlapsHand(candidate.box, hand)) return;
    const time = performance.now();
    nextSample = time + 2000;
    accept(candidate, frameCanvas, time);
    seeds = selection.points.map((seed) => relativeSeed(current.box, seed, frameCanvas));
  }

  function maskFromPoints(image, points) {
    let combined = null;
    for (const point of points) {
      const part = segmentAt(segmenter, image, point);
      if (!part) return null;
      combined = combined ? unionMask(combined, part) : part;
    }
    return combined;
  }

  function videoFrame(video) {
    if (frame.width !== video.videoWidth) frame.width = video.videoWidth;
    if (frame.height !== video.videoHeight) frame.height = video.videoHeight;
    frame.getContext('2d').drawImage(video, 0, 0);
    return frame;
  }

  function updateAuto(video, time) {
    detections = readDetections(detector, video, time);
    const rank = ({ score, box }) => score * (lastDetection ? overlap(box, lastDetection) : 1);
    const best = detections.filter(({ label }) => ACCEPT_LABELS.includes(label))
      .sort((a, b) => rank(b) - rank(a) || b.score - a.score)[0];
    if (!best) return;
    const box = detectionBox(best.box);
    if (overlapsHand(box, hand)) return;
    lastDetection = best.box;
    accept({ box, classification: { label: best.label, score: best.score } }, videoFrame(video), time);
  }

  function updateModel(video, time, held) {
    if (time >= nextSample) {
      nextSample = time + 250;
      lastModelRequest = time;
      void plushModel.request(video, time);
    }
    const candidate = plushModel.latest();
    if (!candidate || candidate.time <= lastModelTime) return;
    lastModelTime = candidate.time;
    const { box, score, pointScores } = candidate;
    if (!(score >= 0.5) || pointScores.length !== 4 || !pointScores.every((value) => value >= 0.5)
        || !(box.halfLong > 0 && box.halfShort > 0)) return;
    if (held) {
      const ratio = box.halfLong * box.halfShort / (current.box.halfLong * current.box.halfShort);
      if (ratio < 0.7 || ratio > 1.4) return;
    }
    accept({ ...candidate, classification: { label: 'plush-model', score } }, null, time);
  }

  function updateManual(video, time) {
    if (!seeds.length) return;
    const image = videoFrame(video);
    const combined = maskFromPoints(image, seeds.map((seed) => imagePoint(current.box, seed, image)));
    if (!combined) return;
    const candidate = describeMask(combined, image);
    if (!candidate || overlapsHand(candidate.box, hand)) return;
    if (current.box) {
      const ratio = candidate.box.halfLong * candidate.box.halfShort
        / (current.box.halfLong * current.box.halfShort);
      if (ratio < 0.5 || ratio > 2) return;
    }
    accept(candidate, image, time);
  }

  // handBox is axis-aligned, in video pixels: { x0, y0, x1, y1 }.
  function update(video, nowMs, handBox) {
    hand = handBox;
    const auto = current.mode === 'auto';
    const useModel = auto && plushModel && !plushModel.failed;
    const hasVideo = video.videoWidth && video.videoHeight;
    if ((current.status === 'tracking' || current.status === 'held') && overlapsHand(current.box, hand)) {
      if (useModel && hasVideo) updateModel(video, nowMs, true);
      current.status = 'held';
      return;
    }
    if (!hasVideo) return;
    if (current.status === 'held') {
      current.status = 'tracking';
      lastSeen = nowMs;
    }
    if (useModel) updateModel(video, nowMs, false);
    else if (nowMs >= nextSample) {
      nextSample = nowMs + (auto ? 250 : 2000);
      if (auto) updateAuto(video, nowMs);
      else updateManual(video, nowMs);
    }
    if (current.box && nowMs - lastSeen >= 3000) current.status = 'lost';
  }

  setMode('auto');
  return { setMode, pick, reset, update, state: () => current, diagnostics: () => ({ detections, mask }) };
}
