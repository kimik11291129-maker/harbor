import { BODY_CIRCLES, EARS, SCENE, SIAMESE_EARS } from './cat-shape.mjs';
import { paintBodyCoat, paintTailCoat } from './cat-coat.mjs';
import { HAND_RADIUS, createEarFur, handInfluence, tailStrandPosition } from './fur.mjs';

const LIGHT_ANGLE = -3 * Math.PI / 4;
const earsBySkin = { usual: EARS.map(makeEar), siamese: SIAMESE_EARS.map(makeEar) };
const blankets = new Map();
const strokeTones = [-0.55, -0.43, -0.31, -0.19, -0.065, 0.055, 0.13, 0.21, 0.29]
  .map((tone) => tone < 0 ? `rgba(26,18,15,${-tone})` : `rgba(255,246,225,${tone})`);

export function createCatMotion() {
  let firstFrame;
  let nextTwitch = Infinity;
  let twitchStarted = -Infinity;
  let wasPressed = false;

  return {
    step(now, headPressed, tailHeld) {
      if (firstFrame === undefined) {
        firstFrame = now;
        nextTwitch = now + 4000 + 5000 * Math.random();
      }
      if (now >= nextTwitch || (headPressed && !wasPressed)) {
        twitchStarted = now;
        nextTwitch = now + 4000 + 5000 * Math.random();
      }
      wasPressed = headPressed;
      const progress = (now - twitchStarted) / 150;
      const breathPhase = ((now - firstFrame) % 3600) / 3600;
      return {
        breathPhase,
        breathScale: 1 + 0.012 * Math.sin(2 * Math.PI * breathPhase),
        earAngle: progress < 1 ? Math.sin(Math.PI * progress) * Math.PI / 15 : 0,
        earHeight: tailHeld ? 0.8 : 1,
      };
    },
  };
}

function drawBlanket(ctx, theme) {
  if (!blankets.has(theme)) {
    const cloth = document.createElement('canvas');
    cloth.width = SCENE.w;
    cloth.height = SCENE.h;
    const fabric = cloth.getContext('2d');
    const pixels = fabric.createImageData(cloth.width, cloth.height);
    const base = theme === 'dark' ? [61, 71, 70] : [149, 164, 151];
    let noise = 34009;
    let offset = 0;
    for (let y = 0; y < cloth.height; y++) {
      for (let x = 0; x < cloth.width; x++) {
        noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
        const u = x / cloth.width - 0.5;
        const v = y / cloth.height - 0.5;
        const grain = (noise / 4294967296 - 0.5) * 13;
        const folds = 4 * Math.sin(u * 30 + v * 11 + 2 * Math.sin(v * 10))
          + 2 * Math.sin(u * 83 - 8 * v + Math.sin(v * 19));
        const light = 7 + folds + grain - 56 * (u ** 2 + v ** 2);
        for (const channel of base) pixels.data[offset++] = channel + light;
        pixels.data[offset++] = 255;
      }
    }
    fabric.putImageData(pixels, 0, 0);
    blankets.set(theme, cloth);
  }
  ctx.save();
  ctx.resetTransform();
  ctx.drawImage(blankets.get(theme), 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

function joinedCirclesPath(points) {
  const path = new Path2D();
  for (const { x, y, r } of points) {
    path.moveTo(x + r, y);
    path.arc(x, y, r, 0, 2 * Math.PI);
  }
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length <= Math.abs(a.r - b.r)) continue;
    const dx = (b.x - a.x) / length;
    const dy = (b.y - a.y) / length;
    const along = (a.r - b.r) / length;
    const across = Math.sqrt(1 - along ** 2);
    const nx = dx * along - dy * across;
    const ny = dy * along + dx * across;
    const mx = dx * along + dy * across;
    const my = dy * along - dx * across;
    path.moveTo(a.x + nx * a.r, a.y + ny * a.r);
    path.lineTo(a.x + mx * a.r, a.y + my * a.r);
    path.lineTo(b.x + mx * b.r, b.y + my * b.r);
    path.lineTo(b.x + nx * b.r, b.y + ny * b.r);
    path.closePath();
  }
  return path;
}

function makeEar([a, tip, b], index) {
  const base = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const width = { x: (b.x - a.x) / 2, y: (b.y - a.y) / 2 };
  const axis = { x: tip.x - base.x, y: tip.y - base.y };
  const point = (u, v) => [base.x + u * width.x + v * axis.x, base.y + u * width.y + v * axis.y];

  function roundedTriangle(halfWidth, bottom, height) {
    const path = new Path2D();
    const at = (u, v) => point(u * halfWidth, bottom + v * height);
    path.moveTo(...at(-1, 0));
    path.bezierCurveTo(...at(-0.9, 0.36), ...at(-0.46, 0.86), ...at(-0.19, 0.96));
    path.quadraticCurveTo(...at(0, 1.04), ...at(0.19, 0.96));
    path.bezierCurveTo(...at(0.52, 0.83), ...at(0.88, 0.45), ...at(1, 0));
    path.quadraticCurveTo(...at(0, -0.22), ...at(-1, 0));
    path.closePath();
    return path;
  }

  const paths = Array.from({ length: 3 }, () => new Path2D());
  const heightSquared = axis.x ** 2 + axis.y ** 2;
  const widthSquared = width.x ** 2 + width.y ** 2;
  const height = Math.sqrt(heightSquared);
  for (const strand of createEarFur(85 + index, 108)) {
    const path = paths[Math.min(2, Math.floor(strand.shade * 3))];
    path.moveTo(...point(strand.across, strand.height));
    path.lineTo(...point(strand.across * 0.86, strand.height + strand.length / height));
  }
  return {
    base, tip, paths, direction: Math.atan2(axis.y, axis.x),
    outer: roundedTriangle(1, 0, 1),
    inner: roundedTriangle(0.78, 0.11, 0.74),
    coversBase(x, y) {
      const dx = x - base.x;
      const dy = y - base.y;
      const along = (dx * axis.x + dy * axis.y) / heightSquared;
      const across = (dx * width.x + dy * width.y) / widthSquared;
      return Math.abs(across) < 1.17 && along > -0.32 && along < 0.29 - 0.18 * across ** 2;
    },
  };
}

function drawEars(ctx, skin, ears, { earAngle, earHeight }) {
  for (const [i, { base, tip, outer, inner, paths, direction }] of ears.entries()) {
    ctx.save();
    ctx.translate(base.x, base.y);
    ctx.rotate(direction + (i === 0 ? -earAngle : earAngle));
    ctx.scale(earHeight, 1);
    ctx.rotate(-direction);
    ctx.translate(-base.x, -base.y);

    const rim = ctx.createLinearGradient(base.x, base.y, tip.x, tip.y);
    rim.addColorStop(0, `color-mix(in srgb, ${skin.ear}, white 8%)`);
    rim.addColorStop(0.57, skin.ear);
    rim.addColorStop(1, `color-mix(in srgb, ${skin.ear}, black 24%)`);
    ctx.fillStyle = rim;
    ctx.fill(outer);
    const innerLight = ctx.createLinearGradient(base.x, base.y, tip.x, tip.y);
    innerLight.addColorStop(0, skin.ear);
    innerLight.addColorStop(0.7, skin.earInner ?? `color-mix(in srgb, ${skin.ear}, #e7aa93 26%)`);
    innerLight.addColorStop(1, skin.ear);
    ctx.fillStyle = innerLight;
    ctx.fill(inner);
    ctx.clip(outer);
    ctx.lineWidth = 1.1;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.55;
    const furTones = [`${skin.ear}88`, '#f5e2d631', '#fff6e14b'];
    for (const [tone, path] of paths.entries()) {
      ctx.strokeStyle = furTones[tone];
      ctx.stroke(path);
    }
    ctx.restore();
  }
}

function drawPressure(ctx, body, pointer, pressedCount) {
  if (!pointer.present || !pressedCount) return;
  const { x, y, radius = HAND_RADIUS } = pointer;
  const shadow = ctx.createRadialGradient(x, y, 0, x, y, radius);
  shadow.addColorStop(0, `rgba(30,18,14,${0.24 * Math.min(1, pressedCount / 250)})`);
  shadow.addColorStop(1, 'rgba(30,18,14,0)');
  ctx.save();
  ctx.clip(body);
  ctx.fillStyle = shadow;
  ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  ctx.restore();
}

function addStrand(paths, x, y, angle, base, length, shade, press) {
  const reflection = Math.cos(angle - LIGHT_ANGLE);
  const velvet = reflection - Math.cos(base - LIGHT_ANGLE);
  const light = 0.12 * reflection + 0.34 * velvet + 0.03 * shade - 0.32 * press;
  const level = Math.max(0, Math.min(strokeTones.length - 1, 5 + Math.floor(light / 0.12)));
  const path = paths[level];
  const len = length * (1 - 0.45 * press);
  path.moveTo(x, y);
  path.lineTo(x + len * Math.cos(angle), y + len * Math.sin(angle));
}

function addBodyFur(paths, earRoots, { fur, pointer, motion }, ears) {
  const radius = pointer.radius ?? HAND_RADIUS;
  for (let i = 0; i < fur.x.length; i++) {
    let x = fur.x[i];
    let y = fur.y[i];
    const press = fur.press[i];
    if (pointer.present && press > 0) {
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 0 && distance < radius) {
        const shift = handInfluence(distance, radius) * press * 10 / distance;
        x += dx * shift;
        y += dy * shift;
      }
    }
    y += (motion.breathScale - 1) * fur.breathOffset[i];
    const base = fur.coatAngle[i];
    const angle = base + (fur.angle[i] - fur.baseAngle[i]);
    addStrand(paths, x, y, angle, base, fur.len[i], fur.shade[i], press);
    if (x < BODY_CIRCLES[0].x + 20 && ears.some((ear) => ear.coversBase(x, y))) {
      addStrand(earRoots, x, y, angle, base, fur.len[i], fur.shade[i], press);
    }
  }
}

function addTailFur(paths, fur, points) {
  for (let i = 0; i < fur.s.length; i++) {
    const { x, y, angle } = tailStrandPosition(points, fur.s[i], fur.offset[i]);
    const direction = angle + fur.turn[i];
    addStrand(paths, x, y, direction, direction, fur.len[i], fur.shade[i], 0);
  }
}

function strokeFur(ctx, shape, paths) {
  ctx.save();
  ctx.clip(shape);
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.55;
  for (const [i, path] of paths.entries()) {
    ctx.strokeStyle = strokeTones[i];
    ctx.stroke(path);
  }
  ctx.restore();
}

export function drawScene(ctx, state) {
  const { skin, tailFur, tailPoints, motion, pointer, pressedCount, theme, beforeTail } = state;
  const ears = skin.id === 'siamese' ? earsBySkin.siamese : earsBySkin.usual;
  const body = joinedCirclesPath(BODY_CIRCLES.map((circle, i) => (
    i < 2 ? circle : { ...circle, r: circle.r * motion.breathScale }
  )));
  const tail = joinedCirclesPath(tailPoints);
  drawBlanket(ctx, theme);
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = '#1b211e';
  ctx.filter = 'blur(8px)';
  ctx.translate(8, 14);
  const shadow = new Path2D(body);
  shadow.addPath(tail);
  ctx.fill(shadow);
  ctx.restore();

  // 쥔 손의 손바닥처럼 꼬리 밑에 깔려야 하는 그림은 여기서 그린다.
  beforeTail?.();
  const tailFurPaths = strokeTones.map(() => new Path2D());
  addTailFur(tailFurPaths, tailFur, tailPoints);
  paintTailCoat(ctx, skin, tail, tailPoints);
  strokeFur(ctx, tail, tailFurPaths);

  paintBodyCoat(ctx, skin, body);
  const bodyFurPaths = strokeTones.map(() => new Path2D());
  const earRoots = strokeTones.map(() => new Path2D());
  addBodyFur(bodyFurPaths, earRoots, state, ears);
  drawPressure(ctx, body, pointer, pressedCount);
  strokeFur(ctx, body, bodyFurPaths);
  drawEars(ctx, skin, ears, motion);
  strokeFur(ctx, body, earRoots);
}
