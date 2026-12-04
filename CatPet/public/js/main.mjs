import { SCENE } from './cat-shape.mjs';
import { connectCameraPanel } from './camera-panel.mjs';
import { createCatMotion, drawScene } from './cat-render.mjs';
import { connectControls } from './controls.mjs';
import { angleDifference, createFur, createTailFur, stepFur } from './fur.mjs';
import { drawHand, placePose, POSE_OPEN } from './hand.mjs';
import { createMousePointer } from './pointer.mjs';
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
const handCheck = new URLSearchParams(location.search).get('hand-check');
const flippedHand = handCheck === 'flipped' ? placePose(
  POSE_OPEN.map(({ x, y }) => ({ x: -x, y })), 780, 450, 120, 150 * Math.PI / 180,
) : null;

function sceneView(width, height) {
  const scale = Math.min(width / SCENE.w, height / SCENE.h);
  return { scale, left: (width - SCENE.w * scale) / 2, top: (height - SCENE.h * scale) / 2 };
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
  const wasHeld = tail.mode === 'held';
  stepTail(tail, pointer, elapsed / 1000);
  const held = tail.mode === 'held';
  if (held !== wasHeld) {
    mouse.setPose(held ? 'grab' : 'open');
    if (pointer.source === 'mouse') pointer = mouse.read(now);
  }
  const furPointer = held ? { ...pointer, present: false } : pointer;
  const reaction = stepFur(fur, furPointer, elapsed / 1000);
  pressedCount = reaction.pressedCount;
  motion = catMotion.step(now, reaction.headPressed, held);
  purr.setIntensity(pressedCount > 0 && Math.hypot(pointer.vx, pointer.vy) > 40 ? 1 : 0);
  drawScene(ctx, { fur, tailFur, tailPoints: tail.points, pointer: furPointer,
    ...controls.read(), motion, pressedCount });
  if (flippedHand || pointer.opacity > 0) {
    ctx.save();
    ctx.globalAlpha = flippedHand ? 1 : pointer.opacity;
    drawHand(ctx, flippedHand ?? pointer.landmarks);
    ctx.restore();
  }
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
      camera: camera.debug(),
      tail: { ...tail, points: tail.points.map((point) => ({ ...point })) },
      sound: purr.state(),
      motion: { ...motion },
    };
  },
};

requestAnimationFrame(frame);
