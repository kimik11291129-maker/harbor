export const SCENE = { w: 1600, h: 1000 };
export const BODY_CIRCLES = [
  { x: 366, y: 505, r: 122 }, { x: 506, y: 512, r: 95 },
  { x: 655, y: 487, r: 151 }, { x: 819, y: 494, r: 153 },
  { x: 1008, y: 476, r: 173 }, { x: 1144, y: 505, r: 126 },
];
export const CAT_FRAME = { cx: 757, cy: 476, halfLong: 513, halfShort: 173 };
export const TAIL_BASE = { x: 1233, y: 479 };

const head = BODY_CIRCLES[0];
const rear = BODY_CIRCLES.at(-1);
export const BODY_BOUNDS = {
  left: head.x - head.r, right: rear.x + rear.r,
  top: Math.min(...BODY_CIRCLES.map(({ y, r }) => y - r)),
  bottom: Math.max(...BODY_CIRCLES.map(({ y, r }) => y + r)),
};

function makeEars(width, height) {
  return [-65, 65].map((degrees, i) => {
    const angle = Math.PI + degrees * Math.PI / 180;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const x = head.x + 0.72 * head.r * dx;
    const y = head.y + 0.72 * head.r * dy;
    return [
      { x: x - dy * width / 2, y: y + dx * width / 2 },
      { x: x + dx * height - (i === 0 ? 26 : 12), y: y + dy * height },
      { x: x + dy * width / 2, y: y - dx * width / 2 },
    ];
  });
}

export const EARS = makeEars(84, 70);
export const SIAMESE_EARS = makeEars(103, 82);

const segments = BODY_CIRCLES.slice(1).map((b, index) => {
  const a = BODY_CIRCLES[index];
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const slope = (b.r - a.r) / length;
  return {
    a, length, slope, tangent: slope / Math.sqrt(1 - slope * slope),
    dx: (b.x - a.x) / length, dy: (b.y - a.y) / length,
  };
});

// 몸 윤곽 안쪽으로 얼마나 들어왔는지(장면 칸). 바깥이면 음수.
export function bodyMargin(x, y) {
  let margin = -Infinity;
  for (const { a, length, slope, tangent, dx, dy } of segments) {
    const along = (x - a.x) * dx + (y - a.y) * dy;
    const across = Math.abs((y - a.y) * dx - (x - a.x) * dy);
    const t = Math.max(0, Math.min(length, along + across * tangent));
    margin = Math.max(margin, a.r + slope * t - Math.hypot(along - t, across));
  }
  return margin;
}

export function insideBody(x, y) {
  return bodyMargin(x, y) >= 0;
}

export function spineParam(x, y) {
  const i = Math.max(0, BODY_CIRCLES.findIndex((circle, index) => (
    x <= circle.x && index > 0
  )) - 1);
  const [a, b] = x >= rear.x ? BODY_CIRCLES.slice(-2) : [BODY_CIRCLES[i], BODY_CIRCLES[i + 1]];
  const t = Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x)));
  const center = a.y + t * (b.y - a.y);
  const radius = a.r + t * (b.r - a.r);
  return {
    u: Math.max(0, Math.min(1, (x - BODY_BOUNDS.left) / (rear.x - BODY_BOUNDS.left))),
    v: Math.max(-1, Math.min(1, (y - center) / radius)),
    angle: Math.atan2(b.y - a.y, b.x - a.x),
    center,
    radius,
  };
}

export function bodyDepth(x, y) {
  return Math.max(0, Math.min(1, bodyMargin(x, y) / spineParam(x, y).radius));
}

function buildTail() {
  const controls = [TAIL_BASE, { x: 1347, y: 490 }, { x: 1424, y: 557 },
    { x: 1427, y: 660 }, { x: 1351, y: 720 }];
  const samples = [{ ...TAIL_BASE, distance: 0 }];
  for (let i = 0; i < controls.length - 1; i++) {
    const a = controls[Math.max(0, i - 1)];
    const b = controls[i];
    const c = controls[i + 1];
    const d = controls[Math.min(i + 2, controls.length - 1)];
    for (let j = 1; j <= 32; j++) {
      const t = j / 32;
      const curve = (k) => b[k] + t / 2 * (
        c[k] - a[k] + t * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]
          + t * (3 * b[k] - a[k] - 3 * c[k] + d[k]))
      );
      const x = curve('x');
      const y = curve('y');
      const last = samples.at(-1);
      samples.push({ x, y, distance: last.distance + Math.hypot(x - last.x, y - last.y) });
    }
  }
  return Array.from({ length: 14 }, (_, i) => {
    const s = i / 13;
    const distance = samples.at(-1).distance * s;
    const j = samples.findIndex((point) => point.distance >= distance);
    const a = samples[Math.max(0, j - 1)];
    const b = samples[j];
    const t = j === 0 ? 0 : (distance - a.distance) / (b.distance - a.distance);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, r: 48 - 19 * s };
  });
}

export const TAIL_REST = buildTail();
