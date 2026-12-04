import { TAIL_BASE, TAIL_REST } from './cat-shape.mjs';

const restLength = TAIL_REST.slice(1).reduce((length, point, index) => (
  length + Math.hypot(point.x - TAIL_REST[index].x, point.y - TAIL_REST[index].y)
), 0);
const outerPoints = TAIL_REST.slice(5);
const restMiddle = TAIL_REST[Math.floor(TAIL_REST.length / 2)];
const velocities = new WeakMap();
const damping = 14 / 2;
const frequency = Math.sqrt(120 - damping ** 2);

export function createTail() {
  const tail = { mode: 'rest', points: TAIL_REST.map((point) => ({ ...point })), stretch: 0 };
  velocities.set(tail, tail.points.map(() => ({ x: 0, y: 0 })));
  return tail;
}

function setThickness(tail) {
  const width = 1 - 0.5 * tail.stretch;
  for (const [i, point] of tail.points.entries()) point.r = TAIL_REST[i].r * width;
}

function followPointer(tail, dx, dy, distance) {
  const sag = Math.max(0, restLength - distance) * 0.5;
  const nx = distance > 0 ? -dy / distance : 0;
  const ny = distance > 0 ? dx / distance : 1;
  const side = Math.sign(nx * (restMiddle.x - TAIL_BASE.x) + ny * (restMiddle.y - TAIL_BASE.y)) || 1;
  const at = (t) => ({
    x: TAIL_BASE.x + t * dx + 2 * t * (1 - t) * nx * side * sag,
    y: TAIL_BASE.y + t * dy + 2 * t * (1 - t) * ny * side * sag,
  });

  // Use accumulated arc length so curved sections keep the same spacing.
  const samples = [0];
  const divisions = sag > 0 ? 48 : 1;
  let previous = TAIL_BASE;
  for (let i = 1; i <= divisions; i++) {
    const point = at(i / divisions);
    samples.push(samples[i - 1] + Math.hypot(point.x - previous.x, point.y - previous.y));
    previous = point;
  }
  let sample = 1;
  const last = tail.points.length - 1;
  for (let i = 1; i < last; i++) {
    const length = samples[divisions] * i / last;
    while (samples[sample] < length) sample++;
    const segment = samples[sample] - samples[sample - 1];
    const part = segment > 0 ? (length - samples[sample - 1]) / segment : 0;
    Object.assign(tail.points[i], at((sample - 1 + part) / divisions));
  }
  Object.assign(tail.points[last], at(1));
  tail.stretch = Math.max(0, distance / restLength - 1);
  setThickness(tail);
}

function returnToRest(tail, dt) {
  const decay = Math.exp(-damping * dt);
  const cos = Math.cos(frequency * dt);
  const sin = Math.sin(frequency * dt);
  const speed = velocities.get(tail);
  let settled = true;
  for (const [i, point] of tail.points.entries()) {
    const rest = TAIL_REST[i];
    for (const axis of ['x', 'y']) {
      const offset = point[axis] - rest[axis];
      const slope = (speed[i][axis] + damping * offset) / frequency;
      const oscillation = offset * cos + slope * sin;
      point[axis] = rest[axis] + decay * oscillation;
      speed[i][axis] = decay * (frequency * (slope * cos - offset * sin) - damping * oscillation);
    }
    if (Math.hypot(point.x - rest.x, point.y - rest.y) >= 1) settled = false;
  }
  if (settled) {
    tail.mode = 'rest';
    tail.stretch = 0;
    for (const [i, point] of tail.points.entries()) {
      Object.assign(point, TAIL_REST[i]);
      speed[i].x = speed[i].y = 0;
    }
  } else {
    tail.stretch *= decay;
    setThickness(tail);
  }
}

export function stepTail(tail, pointer, dt) {
  const dx = pointer.x - TAIL_BASE.x;
  const dy = pointer.y - TAIL_BASE.y;
  const distance = Math.hypot(dx, dy);
  if (tail.mode === 'rest') {
    const outwardSpeed = (pointer.vx * dx + pointer.vy * dy) / distance;
    if (!pointer.present || !(outwardSpeed > 60) || !outerPoints.some(
      (point) => Math.hypot(point.x - pointer.x, point.y - pointer.y) < 45
    )) return;
    tail.mode = 'held';
  }
  if (tail.mode === 'held') {
    if (pointer.present && dx >= -20 && distance <= restLength * 1.5) {
      followPointer(tail, dx, dy, distance);
    } else {
      tail.mode = 'return';
    }
    return;
  }
  returnToRest(tail, dt);
}
