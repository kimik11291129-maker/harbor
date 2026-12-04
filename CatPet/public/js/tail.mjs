import { TAIL_BASE, TAIL_REST } from './cat-shape.mjs';

const lastIndex = TAIL_REST.length - 1;
const restLength = TAIL_REST.slice(1).reduce((length, point, index) => (
  length + Math.hypot(point.x - TAIL_REST[index].x, point.y - TAIL_REST[index].y)
), 0);
const spacing = restLength / lastIndex;
const FIRST_GRIP = 5;
const restMiddle = TAIL_REST[Math.floor(TAIL_REST.length / 2)];
const velocities = new WeakMap();
const targets = TAIL_REST.map(() => ({ x: 0, y: 0 }));
const damping = 14 / 2;
const frequency = Math.sqrt(120 - damping ** 2);

export function createTail() {
  // grip: 손이 잡은 꼬리 지점(마디 번호, 소수 포함). settle: 잡은 직후 모양을 이어 주는 진행도.
  const tail = { mode: 'rest', points: TAIL_REST.map((point) => ({ ...point })), stretch: 0,
    grip: lastIndex, settle: 1 };
  velocities.set(tail, tail.points.map(() => ({ x: 0, y: 0 })));
  return tail;
}

function setThickness(tail) {
  for (const [i, point] of tail.points.entries()) {
    // 늘어나는 것은 몸과 손 사이뿐이다. 손 바깥쪽 꼬리 끝은 굵기를 유지한다.
    const pulled = Math.max(0, Math.min(1, tail.grip - i + 1));
    point.r = TAIL_REST[i].r * (1 - 0.5 * tail.stretch * pulled);
  }
}

// 손에 가장 가까운 꼬리 지점을 마디 번호로 돌려준다. 몸 가까운 쪽은 잡히지 않는다.
function nearestGrip(points, x, y) {
  let grip = lastIndex;
  let nearest = Infinity;
  for (let i = FIRST_GRIP + 1; i <= lastIndex; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
    const distance = Math.hypot(a.x + t * dx - x, a.y + t * dy - y);
    if (distance < nearest) {
      nearest = distance;
      grip = i - 1 + t;
    }
  }
  return { grip, distance: nearest };
}

function followPointer(tail, dx, dy, distance, dt) {
  const { grip, points } = tail;
  const length = spacing * grip;
  const sag = Math.max(0, length - distance) * 0.5;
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
  // 몸에서 잡힌 지점까지는 손을 따라 당겨진다.
  const whole = Math.floor(grip);
  let sample = 1;
  for (let i = 1; i <= whole; i++) {
    const along = samples[divisions] * i / grip;
    while (sample < divisions && samples[sample] < along) sample++;
    const segment = samples[sample] - samples[sample - 1];
    const part = segment > 0 ? Math.min(1, (along - samples[sample - 1]) / segment) : 0;
    Object.assign(targets[i], at((sample - 1 + part) / divisions));
  }
  // 잡힌 지점 바깥쪽은 손 뒤로 끌려가며 조금씩 펴진다.
  let anchor = at(1);
  let headingX = dx - 2 * nx * side * sag;
  let headingY = dy - 2 * ny * side * sag;
  const heading = Math.hypot(headingX, headingY) || 1;
  headingX /= heading;
  headingY /= heading;
  const straighten = -Math.expm1(-dt / 0.25);
  let gap = (whole + 1 - grip) * spacing;
  for (let i = whole + 1; i <= lastIndex; i++) {
    let ux = points[i].x - anchor.x;
    let uy = points[i].y - anchor.y;
    const reach = Math.hypot(ux, uy);
    if (reach > 1e-6) {
      ux = ux / reach + (headingX - ux / reach) * straighten;
      uy = uy / reach + (headingY - uy / reach) * straighten;
    } else {
      ux = headingX;
      uy = headingY;
    }
    const unit = Math.hypot(ux, uy) || 1;
    headingX = ux / unit;
    headingY = uy / unit;
    targets[i].x = anchor.x + headingX * gap;
    targets[i].y = anchor.y + headingY * gap;
    anchor = targets[i];
    gap = spacing;
  }
  // 잡은 직후에는 잡기 전 모양에서 짧게 이어 가고, 그 뒤에는 손을 그대로 따른다.
  const follow = tail.settle >= 1 ? 1 : -Math.expm1(-dt / (0.05 * (1 - tail.settle) + 0.005));
  tail.settle = Math.min(1, tail.settle + dt / 0.15);
  for (let i = 1; i <= lastIndex; i++) {
    points[i].x += (targets[i].x - points[i].x) * follow;
    points[i].y += (targets[i].y - points[i].y) * follow;
  }
  tail.stretch = Math.max(0, distance / length - 1);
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
    tail.grip = lastIndex;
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
    if (!pointer.present || !(outwardSpeed > 60)) return;
    const touched = nearestGrip(tail.points, pointer.x, pointer.y);
    if (!(touched.distance < 45)) return;
    tail.mode = 'held';
    tail.grip = touched.grip;
    tail.settle = 0;
  }
  if (tail.mode === 'held') {
    if (pointer.present && dx >= -20 && distance <= restLength * 1.5) {
      // 잡은 지점이 버틸 수 있는 길이보다 멀리 당기면 꼬리가 손 안에서 끝 쪽으로 미끄러진다.
      tail.grip = Math.min(lastIndex, Math.max(tail.grip, distance / (1.5 * spacing)));
      followPointer(tail, dx, dy, distance, dt);
    } else {
      tail.mode = 'return';
    }
    return;
  }
  returnToRest(tail, dt);
}
