import { SCENE } from './cat-shape.mjs';

const pose = (points) => points.map(([x, y]) => ({ x, y }));

export const POSE_OPEN = pose([
  [0, 0], [-0.27, -0.34], [-0.49, -0.61], [-0.64, -0.78], [-0.72, -0.94],
  [-0.40, -0.99], [-0.40, -1.37], [-0.40, -1.63], [-0.37, -1.84],
  [-0.12, -1.05], [-0.14, -1.47], [-0.14, -1.77], [-0.13, -2.00],
  [0.17, -1.01], [0.12, -1.39], [0.10, -1.65], [0.10, -1.86],
  [0.55, -0.78], [0.41, -1.08], [0.36, -1.28], [0.32, -1.44],
]);

export const POSE_GRAB = pose([
  [0, 0], [-0.28, -0.38], [-0.45, -0.69], [-0.35, -0.89], [-0.15, -1.00],
  [-0.40, -0.99], [-0.48, -1.28], [-0.44, -1.42], [-0.29, -1.22],
  [-0.12, -1.05], [-0.16, -1.40], [-0.10, -1.53], [0.04, -1.28],
  [0.17, -1.01], [0.20, -1.34], [0.28, -1.44], [0.37, -1.22],
  [0.55, -0.78], [0.50, -1.13], [0.49, -1.25], [0.41, -1.06],
]);

const DIGITS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const RADII = [[0.14, 0.13, 0.12, 0.11], [0.12, 0.11, 0.10, 0.095],
  [0.125, 0.116, 0.106, 0.095], [0.12, 0.111, 0.103, 0.095], [0.10, 0.094, 0.087, 0.08]];

export function placePose(points, x, y, scale, rotation) {
  const cos = Math.cos(rotation) * scale;
  const sin = Math.sin(rotation) * scale;
  return points.map((p) => ({ x: x + p.x * cos - p.y * sin, y: y + p.x * sin + p.y * cos }));
}

function handFrame(points) {
  if (points.length !== 21 || points.some((p) => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))) return null;
  const wrist = points[0];
  const width = Math.hypot(points[17].x - points[5].x, points[17].y - points[5].y);
  const dx = wrist.x - points[9].x;
  const dy = wrist.y - points[9].y;
  const length = Math.hypot(dx, dy);
  if (!(width > 0 && length > 0 && Number.isFinite(width + length))) return null;
  const down = { x: dx / length, y: dy / length };
  const side = { x: down.y, y: -down.x };
  const project = ({ x, y }) => ({
    x: ((x - wrist.x) * side.x + (y - wrist.y) * side.y) / width,
    y: ((x - wrist.x) * down.x + (y - wrist.y) * down.y) / width,
  });
  const local = points.map(project);
  const sign = Math.sign(local[17].x - local[5].x);
  if (!sign || local.some(({ x, y }) => !(Math.abs(x) < 8 && Math.abs(y) < 8))) return null;
  for (const digit of DIGITS) {
    if (digit.slice(1).some((joint, i) => {
      const a = local[digit[i]], b = local[joint];
      return Math.hypot(b.x - a.x, b.y - a.y) < 1e-6;
    })) return null;
  }
  return { wrist, width, down, side, points: local.map(({ x, y }) => ({ x: x * sign, y })), sign };
}

function palmPath(points) {
  const [, thumb, , , , index, , , , middle, , , , ring, , , , pinky] = points;
  const folded = points[12].y > points[10].y;
  const path = new Path2D();
  path.moveTo(-0.30, 0.10);
  path.bezierCurveTo(-0.31, -0.08, thumb.x - 0.22, thumb.y + 0.13, thumb.x - 0.11, thumb.y - 0.08);
  path.bezierCurveTo(thumb.x - 0.03, thumb.y - 0.22, index.x - 0.12, index.y + 0.15, index.x - 0.105, index.y);
  path.quadraticCurveTo(index.x - 0.02, index.y - 0.18, index.x + 0.10, index.y - 0.15);
  for (const [root, knuckle] of [[middle, points[10]], [ring, points[14]], [pinky, points[18]]]) {
    path.quadraticCurveTo(knuckle.x - 0.12, knuckle.y + (folded ? -0.14 : 0.14),
      root.x + 0.08, root.y - 0.13);
  }
  path.bezierCurveTo(pinky.x + 0.10, pinky.y + 0.32, 0.31, -0.21, 0.30, 0.10);
  path.quadraticCurveTo(0, 0.24, -0.30, 0.10);
  path.closePath();
  return path;
}

function digitShapes(points) {
  const shapes = [];
  for (const [finger, digit] of DIGITS.entries()) {
    const radii = RADII[finger];
    for (const [i, joint] of digit.entries()) {
      const a = points[joint];
      const radius = radii[i];
      const cap = new Path2D();
      cap.arc(a.x, a.y, radius, 0, Math.PI * 2);
      shapes.push(cap);
      if (i === digit.length - 1) continue;
      const b = points[digit[i + 1]];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const nx = -(b.y - a.y) / length;
      const ny = (b.x - a.x) / length;
      const next = radii[i + 1];
      const body = new Path2D();
      body.moveTo(a.x + nx * radius, a.y + ny * radius);
      body.lineTo(a.x - nx * radius, a.y - ny * radius);
      body.lineTo(b.x - nx * next, b.y - ny * next);
      body.lineTo(b.x + nx * next, b.y + ny * next);
      body.closePath();
      shapes.push(body);
    }
  }
  return shapes;
}

function skinDetails(ctx, points) {
  const grasp = Math.hypot(points[12].x - points[9].x, points[12].y - points[9].y) < 0.55;
  for (const [i, digit] of DIGITS.entries()) {
    const [root, knuckle, joint, tip] = digit.map((j) => points[j]);
    const radius = RADII[i][1];
    const reach = Math.hypot(tip.x - root.x, tip.y - root.y);
    const folded = reach < 0.55 && i !== 0;
    const taper = ctx.createRadialGradient(knuckle.x, knuckle.y + 0.13, 0,
      knuckle.x, knuckle.y + 0.13, radius * 1.8);
    taper.addColorStop(0, folded ? '#ac664b4d' : '#cb8d6743');
    taper.addColorStop(1, '#cb8d6700');
    ctx.fillStyle = taper;
    ctx.fillRect(knuckle.x - 2 * radius, knuckle.y - radius, 4 * radius, 4 * radius);
    for (const [position, toward] of [[knuckle, joint], [joint, tip]]) {
      ctx.save();
      ctx.translate(position.x, position.y);
      ctx.rotate(Math.atan2(toward.y - position.y, toward.x - position.x));
      const ridge = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      ridge.addColorStop(0, folded ? '#fff1dbaf' : '#fff1db64');
      ridge.addColorStop(1, '#fff1db00');
      ctx.fillStyle = ridge;
      ctx.fillRect(-radius, -radius, 2 * radius, 2 * radius);
      ctx.strokeStyle = folded ? '#924f3d90' : '#985e4a59';
      ctx.lineWidth = folded ? 0.014 : 0.009;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -radius * 0.49);
      ctx.quadraticCurveTo(-0.022, 0, 0, radius * 0.49);
      ctx.stroke();
      ctx.restore();
    }
    if (i === 0 && grasp) {
      const shade = ctx.createLinearGradient(knuckle.x, knuckle.y, tip.x, tip.y);
      shade.addColorStop(0, '#96574000');
      shade.addColorStop(0.68, '#96574080');
      shade.addColorStop(1, '#96574000');
      ctx.strokeStyle = shade;
      ctx.lineWidth = 0.027;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(knuckle.x + 0.11, knuckle.y + 0.13);
      ctx.quadraticCurveTo(joint.x + 0.03, joint.y + 0.15, tip.x + 0.10, tip.y + 0.06);
      ctx.stroke();
    }
    if (folded) continue;
    ctx.save();
    ctx.translate(tip.x, tip.y);
    ctx.rotate(Math.atan2(tip.y - joint.y, tip.x - joint.x));
    const gloss = ctx.createLinearGradient(-0.09, 0, 0.07, 0);
    gloss.addColorStop(0, '#db9e8790');
    gloss.addColorStop(1, '#fff1daea');
    ctx.fillStyle = gloss;
    ctx.beginPath();
    ctx.ellipse(-0.021, 0, radius * (i === 0 && grasp ? 0.47 : 0.68), radius * 0.57, 0, 0, 2 * Math.PI);
    ctx.fill();
    ctx.restore();
  }
}

const layers = new WeakMap();

function paintSkin(ctx, width, points) {
  const cached = layers.get(ctx);
  if (cached && Math.abs(width - cached.width) < 1e-6 && points.every(({ x, y }, i) => (
    Math.abs(x - cached.points[i].x) < 1e-6 && Math.abs(y - cached.points[i].y) < 1e-6
  ))) return cached.image;
  const canvas = cached?.image.canvas ?? document.createElement('canvas');
  const left = Math.min(-0.5, ...points.map(({ x }) => x)) - 0.20;
  const top = Math.min(0, ...points.map(({ y }) => y)) - 0.20;
  const right = Math.max(0.5, ...points.map(({ x }) => x)) + 0.20;
  const bottom = Math.max(0.25, ...points.map(({ y }) => y)) + 0.20;
  const resolution = Math.min(384, Math.max(16, 3 * width));
  const w = Math.ceil((right - left) * resolution), h = Math.ceil((bottom - top) * resolution);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const layer = canvas.getContext('2d');
  layer.resetTransform();
  layer.clearRect(0, 0, w, h);
  layer.save();
  layer.setTransform(resolution, 0, 0, resolution, -left * resolution, -top * resolution);
  const shapes = [palmPath(points), ...digitShapes(points)];
  layer.strokeStyle = '#000';
  layer.lineWidth = 0.027;
  layer.lineJoin = 'round';
  for (const path of shapes) {
    layer.fill(path);
    layer.stroke(path);
  }
  layer.globalCompositeOperation = 'source-in';
  layer.fillStyle = '#87534199';
  layer.fillRect(left, top, w / resolution, h / resolution);
  layer.globalCompositeOperation = 'source-over';
  layer.globalCompositeOperation = 'source-over';
  const light = layer.createRadialGradient(-0.1, -0.84, 0.02, -0.04, -1.06, 1.35);
  light.addColorStop(0, '#ffdfbb');
  light.addColorStop(0.45, '#efc29e');
  light.addColorStop(0.83, '#e2a786');
  light.addColorStop(1, '#c8856a');
  // The interior is a second union so the outline never crosses an overlap.
  const interior = new Path2D();
  for (const path of shapes) interior.addPath(path);
  layer.clip(interior);
  layer.fillStyle = light;
  layer.fillRect(left, top, w / resolution, h / resolution);
  skinDetails(layer, points);
  layer.restore();
  const image = { canvas, left, top, w: w / resolution, h: h / resolution };
  layers.set(ctx, { width, points, image });
  return image;
}

function sleevePath(length) {
  const path = new Path2D();
  path.moveTo(-0.31, 0.02);
  path.quadraticCurveTo(0, -0.045, 0.31, 0.02);
  path.bezierCurveTo(0.32, 0.72, 0.40, 1.55, 0.425, 2.2);
  path.lineTo(0.46, length);
  path.lineTo(-0.46, length);
  path.lineTo(-0.425, 2.2);
  path.bezierCurveTo(-0.40, 1.44, -0.34, 0.68, -0.31, 0.02);
  path.closePath();
  return path;
}

function drawSleeve(ctx, path, length) {
  ctx.save();
  ctx.clip(path);
  const knit = ctx.createLinearGradient(-0.46, 0, 0.46, 0);
  knit.addColorStop(0, '#3f5352');
  knit.addColorStop(0.42, '#85958c');
  knit.addColorStop(0.7, '#6c817a');
  knit.addColorStop(1, '#3f5650');
  ctx.fillStyle = knit;
  ctx.fillRect(-0.5, 0, 1, length);
  const cuff = ctx.createLinearGradient(0, 0.1, 0, 0.37);
  cuff.addColorStop(0, '#173f3946');
  cuff.addColorStop(0.8, '#cce2d239');
  cuff.addColorStop(1, '#173f3955');
  ctx.fillStyle = cuff;
  ctx.fillRect(-0.5, 0, 1, 0.36);
  ctx.lineWidth = 0.01;
  for (let i = -12; i <= 12; i++) {
    const x = i * 0.025;
    ctx.strokeStyle = '#d0ded143';
    ctx.beginPath();
    ctx.moveTo(x, 0.09);
    ctx.lineTo(x * 1.08, 0.35);
    ctx.stroke();
  }
  ctx.strokeStyle = '#dae6d422';
  ctx.beginPath();
  for (let y = 0.40; y < length; y += 0.042) {
    for (let i = -9; i < 9; i++) {
      const x = i * 0.053 + 0.01 * Math.sin(y * 20 + i);
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 0.020, y + 0.023, x + 0.042, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function drawHand(ctx, landmarks) {
  const frame = handFrame(landmarks);
  if (!frame) return;
  const { wrist, width, down, side, points, sign } = frame;
  const skin = paintSkin(ctx, width, points);
  const length = Math.max(2.2, Math.hypot(SCENE.w, SCENE.h) / width);
  const sleeve = sleevePath(length);
  const orient = () => ctx.transform(side.x * width * sign, side.y * width * sign,
    down.x * width, down.y * width, wrist.x, wrist.y);
  const drawSkin = () => ctx.drawImage(skin.canvas, skin.left, skin.top, skin.w, skin.h);

  ctx.save();
  ctx.shadowColor = '#251c1947';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 10;
  orient();
  ctx.fillStyle = '#40504b';
  ctx.fill(sleeve);
  ctx.restore();
  ctx.save();
  orient();
  drawSleeve(ctx, sleeve, length);
  ctx.shadowColor = '#251c1947';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 10;
  drawSkin();
  ctx.restore();
}
