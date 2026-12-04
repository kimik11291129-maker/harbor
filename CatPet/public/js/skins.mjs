export const SKINS = [
  { id: 'siamese', name: '샴', palette: ['#d8c6a6', '#bfa480', '#6e4e3a', '#2b1d17'],
    ear: '#2b1d17', earInner: '#603d34' },
  { id: 'black', name: '검정', palette: ['#353334', '#454144'], ear: '#262126' },
  { id: 'ginger', name: '치즈', palette: ['#e4a360', '#ad602f', '#f6bc77'], ear: '#a35741' },
  { id: 'white', name: '흰색', palette: ['#faf7ef', '#ede9e1'], ear: '#e3c8c5' },
  { id: 'gray', name: '회색', palette: ['#a2a9af', '#797f88'], ear: '#656670' },
  { id: 'calico', name: '삼색', palette: ['#f6eee0', '#c98046', '#463c3b'], ear: '#61504a' },
];

function lattice(x, y) {
  let hash = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801);
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

function valueNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = (1 - sx) * lattice(ix, iy) + sx * lattice(ix + 1, iy);
  const bottom = (1 - sx) * lattice(ix, iy + 1) + sx * lattice(ix + 1, iy + 1);
  return (1 - sy) * top + sy * bottom;
}

function smooth(low, high, value) {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

function siameseTones(u, v) {
  const noise = 2 * valueNoise(25 * u + 8, 6 * v + 3) - 1;
  const face = u + 0.048 * v * v + 0.019 * noise;
  const dark = 1 - smooth(0.105, 0.155, face);
  const mask = 1 - smooth(0.166, 0.249, face);
  const backNoise = valueNoise(u * 13 + 14, v * 4 + 8);
  const saddle = smooth(0.27, 0.91, u) * (1 - 0.75 * v * v) * (0.32 + 0.56 * backNoise);
  return [(1 - mask) * (1 - saddle), (1 - mask) * saddle, mask - dark, dark];
}

export function bodyTones(skin, u, v) {
  switch (skin.id) {
    case 'ginger': {
      const stripe = Math.sin(43 * u + 3 * valueNoise(u * 6, v * 3));
      const dark = 0.77 * smooth(0.22, 0.82, stripe);
      const light = 0.55 * (1 - smooth(-0.88, -0.25, stripe));
      return [1 - dark - light, dark, light];
    }
    case 'calico': {
      const patch = valueNoise(4 * u + 7, 2.2 * v + 5);
      const dark = 1 - smooth(0.30, 0.37, patch);
      const orange = smooth(0.53, 0.61, patch);
      return [1 - dark - orange, orange, dark];
    }
    case 'siamese': return siameseTones(u, v);
    default: {
      const blend = 0.12 + 0.48 * valueNoise(u * 5 + 7, v * 2.5 + 6);
      return [1 - blend, blend];
    }
  }
}

export function tailTones(skin, s, v) {
  if (skin.id === 'siamese') {
    if (s >= 0.15) return [0, 0, 0, 1];
    const t = s + s * (0.15 - s) * (3 * v + 5 * valueNoise(s * 24, v * 5));
    const cream = 1 - smooth(0.015, 0.09, t);
    const dark = smooth(0.04, 0.15, t);
    return [cream, 0, (1 - cream) * (1 - dark), (1 - cream) * dark];
  }
  return bodyTones(skin, 0.82 + s * 0.65, 0.32 * v + 0.24 * Math.sin(s * 6));
}
