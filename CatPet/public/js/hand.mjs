// 완성된 손 그림 세 장(편 손·약간 굽힌 손·쥔 손)을 손바닥 중심 기준으로 그린다.
// 그림 파일과 기준점은 public/hands/hands.json이 정한다.
const BASE = new URL('../hands/', import.meta.url);
const FADE_MS = 120;
const RADIAN = Math.PI / 180;

let sprites = null;

async function load() {
  const response = await fetch(new URL('hands.json', BASE));
  if (!response.ok) throw new Error(`hands.json ${response.status}`);
  const { unitScale, axisDeg, gripDeg, poses } = await response.json();
  const loaded = {};
  const read = async (file) => {
    const image = new Image();
    image.src = new URL(file, BASE).href;
    await image.decode();
    return image;
  };
  await Promise.all(Object.entries(poses).map(async ([name, { file, under, palm }]) => {
    // under는 꼬리 밑에 깔리는 그림(선택). 쥔 손을 손바닥과 앞 손가락 두 장으로 나눌 때 쓴다.
    loaded[name] = { image: await read(file), under: under ? await read(under) : null, palm };
  }));
  sprites = { unitScale, axis: axisDeg * RADIAN, grip: gripDeg * RADIAN, poses: loaded };
}

export const handsReady = load().catch((error) => {
  console.error('손 그림을 불러오지 못했습니다', error);
});

export const handPoses = () => (sprites ? Object.keys(sprites.poses) : []);
// 손 그림 안에서 손목→가운데 손가락 뿌리 방향이 위쪽에서 기운 각도.
export const handAxis = () => sprites?.axis ?? 0;
// 쥔 손 그림 안에서 쥔 꼬리가 놓이는 방향.
export const gripAngle = () => sprites?.grip ?? 0;

export function createHandView() {
  let current = null;
  let previous = null;
  let mix = 1;
  let lastUpdate = -Infinity;
  let placed = null;
  let layers = [];

  return {
    pose: () => current,
    // 한 프레임에 한 번 부른다. hand: { x, y, rotation, flip, pose }. x·y는 손바닥 중심의 장면 좌표.
    update(hand, nowMs) {
      placed = null;
      if (!sprites?.poses[hand.pose]) return;
      const elapsed = nowMs - lastUpdate;
      lastUpdate = nowMs;
      if (hand.pose !== current) {
        // 손이 사라졌다 다시 나타난 직후에는 이전 자세를 끌고 오지 않는다.
        previous = elapsed > 300 ? null : current;
        current = hand.pose;
        mix = previous ? 0 : 1;
      } else {
        mix = Math.min(1, mix + elapsed / FADE_MS);
      }
      // 앞 절반은 새 자세가 덮이고 뒤 절반은 이전 자세가 빠져, 중간에 손이 비쳐 보이지 않는다.
      layers = previous && mix < 1
        ? [[previous, Math.min(1, 2 - 2 * mix)], [current, Math.min(1, 2 * mix)]]
        : [[current, 1]];
      placed = hand;
    },
    // part 'under'는 꼬리 밑에 깔리는 그림, 'over'는 맨 위에 그리는 손.
    draw(ctx, part = 'over') {
      if (!placed) return;
      const alpha = ctx.globalAlpha;
      const scale = sprites.unitScale;
      ctx.save();
      ctx.translate(placed.x, placed.y);
      ctx.rotate(placed.rotation);
      ctx.scale(placed.flip < 0 ? -1 : 1, 1);
      ctx.shadowColor = '#251c1947';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetX = 6;
      ctx.shadowOffsetY = 10;
      for (const [name, weight] of layers) {
        const { palm, ...parts } = sprites.poses[name];
        const image = part === 'under' ? parts.under : parts.image;
        if (!image) continue;
        ctx.globalAlpha = alpha * weight;
        ctx.drawImage(image, -palm[0] / scale, -palm[1] / scale,
          image.naturalWidth / scale, image.naturalHeight / scale);
      }
      ctx.restore();
    },
  };
}
