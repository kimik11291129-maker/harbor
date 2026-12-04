import { BODY_BOUNDS, BODY_CIRCLES, bodyDepth, insideBody, spineParam } from './cat-shape.mjs';

export const HAND_RADIUS = 110;
const TAU = 2 * Math.PI;
const [head, neck, chest] = BODY_CIRCLES;

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function angleDifference(from, to) {
  const difference = to - from;
  return difference - TAU * Math.round(difference / TAU);
}

export function handInfluence(distance, radius = HAND_RADIUS) {
  const t = Math.max(0, 1 - distance / radius);
  return t * t * (3 - 2 * t);
}

export function createFur(seed, count) {
  const random = mulberry32(seed);
  const fields = ['x', 'y', 'baseAngle', 'len', 'shade', 'u', 'v', 'depth', 'angle', 'press',
    'breathOffset', 'coatAngle'];
  const fur = Object.fromEntries(fields.map((field) => [field, new Float32Array(count)]));
  const { left, right, top, bottom } = BODY_BOUNDS;
  for (let i = 0; i < count; i++) {
    let x, y;
    do {
      x = left + random() * (right - left);
      y = top + random() * (bottom - top);
    } while (!insideBody(x, y));
    const { u, v, angle, center } = spineParam(x, y);
    const depth = bodyDepth(x, y);
    const onHead = x < head.x + head.r * 0.7;
    const onForehead = x < head.x - head.r * 0.32;
    const [min, max] = onHead ? [5, 8] : depth < 0.15 ? [8, 12] : [7, 12];
    fur.x[i] = x;
    fur.y[i] = y;
    fur.u[i] = u;
    fur.v[i] = v;
    fur.depth[i] = depth;
    const breathWeight = Math.max(0, Math.min(1, (x - neck.x) / (chest.x - neck.x)));
    fur.breathOffset[i] = (y - center) * breathWeight;
    fur.len[i] = min + random() * (max - min);
    fur.shade[i] = 2 * random() - 1;
    const variation = random();
    const alongSpine = angle + 35 * v * Math.PI / 180;
    const facialSweep = Math.max(0, Math.min(0.8, (head.x + head.r * 0.45 - x) / (neck.x - head.x)));
    const outward = Math.atan2(y - head.y, x - (head.x - head.r * 0.35));
    const direction = alongSpine + angleDifference(alongSpine, outward) * facialSweep;
    fur.baseAngle[i] = fur.angle[i] = direction + (24 * variation - 12) * Math.PI / 180;
    const flow = onForehead ? Math.PI : angle;
    fur.coatAngle[i] = flow + (20 * v + 10 * variation - 5) * Math.PI / 180;
  }
  return fur;
}

export function createEarFur(seed, count) {
  const random = mulberry32(seed);
  return Array.from({ length: count }, () => {
    const height = 0.06 + random() * 0.82;
    return {
      height,
      across: (2 * random() - 1) * (1 - height),
      length: 3 + random() * 4,
      shade: random(),
    };
  });
}

export function createTailFur(seed, count) {
  const random = mulberry32(seed);
  const fur = Object.fromEntries(['s', 'offset', 'len', 'shade', 'turn']
    .map((field) => [field, new Float32Array(count)]));
  for (let i = 0; i < count; i++) {
    fur.s[i] = random();
    fur.offset[i] = 2 * random() - 1;
    fur.len[i] = 7 + 5 * random();
    fur.shade[i] = 2 * random() - 1;
    fur.turn[i] = (20 * fur.offset[i] + 10 * random() - 5) * Math.PI / 180;
  }
  return fur;
}

export function tailStrandPosition(points, s, offsetFraction) {
  const position = s * (points.length - 1);
  const index = Math.min(points.length - 2, Math.floor(position));
  const t = position - index;
  const a = points[index];
  const b = points[index + 1];
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const offset = offsetFraction * (a.r + t * (b.r - a.r));
  return {
    x: a.x + t * (b.x - a.x) - Math.sin(angle) * offset,
    y: a.y + t * (b.y - a.y) + Math.cos(angle) * offset,
    angle,
  };
}

export function stepFur(fur, pointer, dt) {
  const rise = -Math.expm1(-dt / 0.06);
  const fall = -Math.expm1(-dt / 0.45);
  const comb = -Math.expm1(-dt / 0.05);
  const relax = -Math.expm1(-dt / 1.25);
  const speed = Math.hypot(pointer.vx, pointer.vy);
  const strength = Math.min(1, speed / 600);
  const heading = Math.atan2(pointer.vy, pointer.vx);
  const { x, y, angle, baseAngle, press } = fur;
  const radius = pointer.radius ?? HAND_RADIUS;
  let pressedCount = 0;
  let headPressed = false;
  for (let i = 0; i < x.length; i++) {
    const dx = x[i] - pointer.x;
    const dy = y[i] - pointer.y;
    const distanceSquared = dx * dx + dy * dy;
    const f = pointer.present && distanceSquared < radius ** 2
      ? handInfluence(Math.sqrt(distanceSquared), radius) : 0;
    press[i] += (f - press[i]) * (f > press[i] ? rise : fall);
    if (press[i] > 0.5) {
      pressedCount++;
      if (x[i] < head.x + head.r * 0.7) headPressed = true;
    }
    angle[i] += speed > 40 && f > 0
      ? angleDifference(angle[i], heading) * f * strength * comb
      : angleDifference(angle[i], baseAngle[i]) * relax;
  }
  return { pressedCount, headPressed };
}
