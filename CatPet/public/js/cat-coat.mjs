import { BODY_BOUNDS, bodyDepth, spineParam } from './cat-shape.mjs';
import { bodyTones, tailTones } from './skins.mjs';

const bodyMaps = new WeakMap();
const tailMaps = new WeakMap();

function makeMap(skin, bounds, sampleSize, sample) {
  const { left, top, right, bottom } = bounds;
  const width = right - left;
  const height = bottom - top;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width / sampleSize);
  canvas.height = Math.ceil(height / sampleSize);
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(canvas.width, canvas.height);
  const palette = skin.palette.map((color) => color.slice(1).match(/../g).map(
    (channel) => parseInt(channel, 16)
  ));
  let pixel = 0;
  for (let row = 0; row < canvas.height; row++) {
    for (let column = 0; column < canvas.width; column++) {
      const x = left + (column + 0.5) * width / canvas.width;
      const y = top + (row + 0.5) * height / canvas.height;
      const { weights, light } = sample(skin, x, y);
      for (let channel = 0; channel < 3; channel++) {
        let color = 0;
        for (let i = 0; i < weights.length; i++) color += weights[i] * palette[i][channel];
        pixels.data[pixel++] = light < 1 ? color * light : color + (255 - color) * (light - 1);
      }
      pixels.data[pixel++] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return { canvas, left, top, width, height };
}

function bodyMap(skin) {
  if (!bodyMaps.has(skin)) {
    const { left, top, right, bottom } = BODY_BOUNDS;
    const bounds = { left: left - 8, top: top - 8, right: right + 8, bottom: bottom + 8 };
    bodyMaps.set(skin, makeMap(skin, bounds, 4, (skin, x, y) => {
      const { u, v } = spineParam(x, y);
      const depth = bodyDepth(x, y);
      const light = 0.79 + 0.27 * Math.sin(depth * Math.PI / 2) - 0.055 * v;
      return { weights: bodyTones(skin, u, v), light };
    }));
  }
  return bodyMaps.get(skin);
}

function tailMap(ctx, skin, points) {
  const cached = tailMaps.get(ctx);
  if (cached?.skin === skin && points.every(({ x, y, r }, i) => (
    x === cached.points[i].x && y === cached.points[i].y && r === cached.points[i].r
  ))) return cached.map;

  const bounds = {
    left: Math.min(...points.map(({ x, r }) => x - r)) - 4,
    top: Math.min(...points.map(({ y, r }) => y - r)) - 4,
    right: Math.max(...points.map(({ x, r }) => x + r)) + 4,
    bottom: Math.max(...points.map(({ y, r }) => y + r)) + 4,
  };
  const segments = points.slice(1).map((b, i) => {
    const a = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return { a, dx, dy, dr: b.r - a.r, lengthSquared: dx ** 2 + dy ** 2 };
  });
  const map = makeMap(skin, bounds, 7, (skin, x, y) => {
    let distanceSquared = Infinity;
    let s = 0;
    let side = 0;
    for (const [i, { a, dx, dy, dr, lengthSquared }] of segments.entries()) {
      const px = x - a.x;
      const py = y - a.y;
      const t = lengthSquared ? Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSquared)) : 0;
      const radius = a.r + t * dr;
      const distance = ((px - t * dx) ** 2 + (py - t * dy) ** 2) / radius ** 2;
      if (distance < distanceSquared) {
        distanceSquared = distance;
        s = (i + t) / segments.length;
        side = Math.sign(dx * py - dy * px);
      }
    }
    const across = Math.min(1, Math.sqrt(distanceSquared));
    const light = 0.78 + 0.33 * Math.cos(across * Math.PI / 2) - 0.08 * side * across;
    return { weights: tailTones(skin, s, side * across), light };
  });
  tailMaps.set(ctx, { skin, points: points.map((point) => ({ ...point })), map });
  return map;
}

function paintMap(ctx, shape, { canvas, left, top, width, height }) {
  ctx.save();
  ctx.clip(shape);
  ctx.drawImage(canvas, left, top, width, height);
  ctx.restore();
}

export function paintTailCoat(ctx, skin, tail, tailPoints) {
  paintMap(ctx, tail, tailMap(ctx, skin, tailPoints));
}

export function paintBodyCoat(ctx, skin, body) {
  paintMap(ctx, body, bodyMap(skin));
}

export function makeCoatSwatch(skin) {
  return makeMap(skin, { left: 0, right: 1, top: -1, bottom: 1 }, 1 / 48, (choice, u, v) => ({
    weights: bodyTones(choice, u, v),
    light: 1.05 - 0.17 * (v * 0.6 + u * 0.4) ** 2,
  })).canvas;
}
