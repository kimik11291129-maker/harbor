import { SCENE, TAIL_BASE, bodyMargin } from './cat-shape.mjs';
import { connectCameraPanel } from './camera-panel.mjs';
import { createCatMotion, drawScene } from './cat-render.mjs';
import { connectControls } from './controls.mjs';
import { HAND_RADIUS, angleDifference, createFur, createTailFur, stepFur } from './fur.mjs';
import { createHandView, gripAngle, handPoses } from './hand.mjs';
import { HAND_TILT, createMousePointer } from './pointer.mjs';
import { createPurr } from './sound.mjs';
import { createTail, stepTail } from './tail.mjs';

const canvas = document.querySelector('#stage > canvas');
const ctx = canvas.getContext('2d', { alpha: false });
const seedParam = new URLSearchParams(location.search).get('seed');
const seed = seedParam !== null && Number.isFinite(Number(seedParam)) ? Number(seedParam) : 20261203;
const fur = createFur(seed, 12000);
const tailFur = createTailFur(seed ^ 0x7421, 1500);
const tail = createTail();
const purr = createPurr();
const catMotion = createCatMotion();
const controls = connectControls(purr);
const camera = connectCameraPanel();
// 공개 배포에서 내놓을 기능(카메라·학습)은 config.json이 정한다. 파일이 없으면 둘 다 숨긴다.
fetch(new URL('../config.json', import.meta.url))
  .then((response) => (response.ok ? response.json() : {}))
  .catch(() => ({}))
  .then((features) => camera.setFeatures(features));
const handView = createHandView();
// 처음 온 사람의 안내를 거두는 데 필요한 쓰다듬은 거리(장면 칸).
const FIRST_STROKE = 200;
let stroked = 0;
// 확인용: ?hand-check=open|curl|grab (뒤에 -left를 붙이면 왼손)으로 손 그림을 화면에 세워 둔다.
const handCheck = new URLSearchParams(location.search).get('hand-check')?.split('-') ?? [];
const GRIP_TURN = [-75 * Math.PI / 180, 60 * Math.PI / 180];
let overBody = false;
let mouseTurn = null;

function choosePose(pointer, held) {
  if (held) return 'grab';
  if (pointer.source === 'camera') return pointer.hand.bent ? 'curl' : 'open';
  // 몸 윤곽 경계에서 자세가 깜빡이지 않도록 들어올 때와 나갈 때 기준을 다르게 둔다.
  const margin = bodyMargin(pointer.x, pointer.y);
  if (margin > 12) overBody = true;
  else if (margin < -18) overBody = false;
  return overBody ? 'curl' : 'open';
}

// 이번 프레임에 그릴 손의 자리·회전·자세를 정한다. 손을 그리지 않으면 null.
function placeHand(pointer, held, elapsed) {
  if (handPoses().includes(handCheck[0])) {
    return { x: 780, y: 450, rotation: HAND_TILT, flip: handCheck[1] === 'left' ? -1 : 1,
      pose: handCheck[0], opacity: 1 };
  }
  if (!(pointer.opacity > 0) || !pointer.hand) {
    mouseTurn = null;
    return null;
  }
  let { rotation } = pointer.hand;
  if (pointer.source === 'mouse') {
    if (held) {
      // 쥔 손은 꼬리가 당겨지는 방향에 맞춰 돌려, 꼬리가 주먹을 가로지르게 한다.
      const pull = Math.atan2(pointer.y - TAIL_BASE.y, pointer.x - TAIL_BASE.x);
      rotation = Math.max(GRIP_TURN[0], Math.min(GRIP_TURN[1], angleDifference(0, pull - gripAngle())));
    }
    mouseTurn = mouseTurn === null ? rotation
      : mouseTurn + angleDifference(mouseTurn, rotation) * -Math.expm1(-elapsed / 90);
    rotation = mouseTurn;
  } else {
    mouseTurn = null;
  }
  return { ...pointer.hand, rotation, pose: choosePose(pointer, held), opacity: pointer.opacity };
}

// 세로 화면에서 꼭 보여야 하는 가로 범위: 귀 끝 왼쪽부터 쉬는 꼬리 오른쪽까지.
const PORTRAIT_FOCUS = { left: 190, right: 1500 };
// 터치할 때 털이 반응하는 반지름의 최소값(CSS 픽셀). 손가락 바깥에서도 자국이 보이게 한다.
const TOUCH_RADIUS_PX = 46;

function sceneView(width, height) {
  if (width >= height) {
    const scale = Math.min(width / SCENE.w, height / SCENE.h);
    return { scale, left: (width - SCENE.w * scale) / 2, top: (height - SCENE.h * scale) / 2 };
  }
  // 세로 화면에서는 좌우 담요 여백을 잘라 고양이를 키운다.
  const scale = Math.min(height / SCENE.h, width / (PORTRAIT_FOCUS.right - PORTRAIT_FOCUS.left));
  const visible = width / scale;
  const viewLeft = Math.max(0, Math.min(SCENE.w - visible,
    (PORTRAIT_FOCUS.left + PORTRAIT_FOCUS.right - visible) / 2));
  return { scale, left: -viewLeft * scale, top: (height - SCENE.h * scale) / 2 };
}

function toScene(clientX, clientY) {
  const box = canvas.getBoundingClientRect();
  if (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) return null;
  const { scale, left, top } = sceneView(box.width, box.height);
  return { x: (clientX - box.left - left) / scale, y: (clientY - box.top - top) / scale };
}

const mouse = createMousePointer(canvas, toScene);
const frameTimes = new Float64Array(120);
let previousTime;
let frames = 0;
let pointer = mouse.read(performance.now());
let pressedCount = 0;
let motion = catMotion.step(performance.now(), false, false);

function frame(now) {
  const elapsed = previousTime === undefined ? 0 : now - previousTime;
  if (previousTime !== undefined) {
    frameTimes[frames % frameTimes.length] = elapsed;
    frames++;
  }
  previousTime = now;
  const box = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.round(box.width * dpr));
  const height = Math.max(1, Math.round(box.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const { scale, left, top } = sceneView(width, height);
  ctx.setTransform(scale, 0, 0, scale, left, top);
  pointer = camera.read(now) ?? mouse.read(now);
  stepTail(tail, pointer, elapsed / 1000);
  const held = tail.mode === 'held';
  const radius = pointer.touching ? Math.max(HAND_RADIUS, TOUCH_RADIUS_PX * dpr / scale) : HAND_RADIUS;
  const furPointer = { ...pointer, radius, present: pointer.present && !held };
  const reaction = stepFur(fur, furPointer, elapsed / 1000);
  pressedCount = reaction.pressedCount;
  motion = catMotion.step(now, reaction.headPressed, held);
  const speed = Math.hypot(pointer.vx, pointer.vy);
  const stroking = pressedCount > 0 && speed > 40;
  purr.setIntensity(stroking ? 1 : 0);
  // 몸을 실제로 쓸었을 때만 센다. 꼬리를 잡거나 담요 위를 지나는 것은 넣지 않는다.
  if (stroked < FIRST_STROKE && stroking && furPointer.present) {
    stroked += speed * elapsed / 1000;
    if (stroked >= FIRST_STROKE) controls.petted();
  }
  const hand = placeHand(pointer, held, elapsed);
  if (hand) handView.update(hand, now);
  const drawHandPart = (part) => {
    ctx.save();
    ctx.globalAlpha = hand.opacity;
    handView.draw(ctx, part);
    ctx.restore();
  };
  drawScene(ctx, { fur, tailFur, tailPoints: tail.points, pointer: furPointer,
    ...controls.read(), motion, pressedCount, beforeTail: hand ? () => drawHandPart('under') : null });
  if (hand) drawHandPart('over');
  requestAnimationFrame(frame);
}

window.__catpet = {
  debug() {
    let combedCount = 0;
    for (let i = 0; i < fur.x.length; i++) {
      if (Math.abs(angleDifference(fur.baseAngle[i], fur.angle[i])) > 0.3) combedCount++;
    }
    const { present, x, y, source } = pointer;
    const frameMs = frameTimes.reduce((sum, ms) => sum + ms, 0)
      / Math.max(1, Math.min(frames, frameTimes.length));
    return {
      pointer: { present, x, y, source }, pressedCount, combedCount, skin: controls.read().skin.id, frameMs,
      hand: { pose: handView.pose(), rotation: mouseTurn ?? pointer.hand?.rotation ?? null,
        flip: pointer.hand?.flip ?? null, reach: pointer.hand?.reach ?? null },
      camera: camera.debug(),
      tail: { ...tail, points: tail.points.map((point) => ({ ...point })) },
      sound: purr.state(),
      motion: { ...motion },
    };
  },
};

requestAnimationFrame(frame);
