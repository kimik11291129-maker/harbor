// 팔이 오른쪽 아래에서 들어오도록 손 그림을 기울인다.
export const HAND_TILT = -25 * Math.PI / 180;

export function createMousePointer(canvas, toScene) {
  let x = 0;
  let y = 0;
  let vx = 0;
  let vy = 0;
  let lastMove = 0;
  let present = false;
  let activeTouch = null;
  let opacity = 0;
  let tilt = 0;
  let lastRead;

  function clear() {
    present = false;
    vx = vy = 0;
  }

  function update(event) {
    const next = toScene(event.clientX, event.clientY);
    if (!next) {
      clear();
      return;
    }
    const dt = (event.timeStamp - lastMove) / 1000;
    if (present && dt > 0) {
      const weight = -Math.expm1(-dt / 0.035);
      vx += ((next.x - x) / dt - vx) * weight;
      vy += ((next.y - y) / dt - vy) * weight;
    }
    ({ x, y } = next);
    lastMove = event.timeStamp;
    present = true;
  }

  canvas.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch' && activeTouch === null) update(event);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' ? event.pointerId === activeTouch : activeTouch === null) {
      update(event);
    }
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch' && activeTouch === null) {
      activeTouch = event.pointerId;
      clear();
      canvas.setPointerCapture(event.pointerId);
      update(event);
    }
  });
  const endTouch = (event) => {
    if (event.pointerId === activeTouch) {
      activeTouch = null;
      clear();
    }
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, endTouch);
  }
  canvas.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'touch' && activeTouch === null) clear();
  });

  return {
    read(nowMs) {
      const dt = lastRead === undefined ? 0 : Math.max(0, nowMs - lastRead);
      lastRead = nowMs;
      const slowing = Math.exp(-Math.max(0, nowMs - lastMove) / 70);
      const targetTilt = Math.max(-1, Math.min(1, vx * slowing / 450)) * 8 * Math.PI / 180;
      tilt += (targetTilt - tilt) * -Math.expm1(-dt / 120);
      // 터치 중에는 실제 손가락이 화면 위에 있으므로 손 그림을 보이지 않는다.
      const touching = activeTouch !== null;
      if (touching) opacity = 0;
      else opacity = Math.min(1, Math.max(0, opacity + (present ? 1 : -1) * dt / 150));
      const lift = 12 * (1 - opacity);
      return {
        present, x, y, vx: vx * slowing, vy: vy * slowing, source: 'mouse', opacity, touching,
        hand: { x, y: y - lift, rotation: HAND_TILT + tilt, flip: 1 },
      };
    },
  };
}
