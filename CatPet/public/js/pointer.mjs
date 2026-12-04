import { placePose, POSE_GRAB, POSE_OPEN } from './hand.mjs';

const WIDTH = 120;
const scale = WIDTH / Math.hypot(POSE_OPEN[17].x - POSE_OPEN[5].x, POSE_OPEN[17].y - POSE_OPEN[5].y);
const palmJoints = [0, 1, 5, 9, 13, 17];
function centeredPose(joints, anchor, degrees) {
  const pose = placePose(joints, 0, 0, scale, degrees * Math.PI / 180);
  const center = anchor.reduce((sum, i) => ({
    x: sum.x + pose[i].x / anchor.length,
    y: sum.y + pose[i].y / anchor.length,
  }), { x: 0, y: 0 });
  return pose.map((point) => ({ x: point.x - center.x, y: point.y - center.y }));
}

const poses = {
  open: centeredPose(POSE_OPEN, palmJoints, -20),
  grab: centeredPose(POSE_GRAB, [5, 9, 13, 17], 48),
};

export function createMousePointer(canvas, toScene) {
  let x = 0;
  let y = 0;
  let vx = 0;
  let vy = 0;
  let lastMove = 0;
  let present = false;
  let activeTouch = null;
  let pose = poses.open;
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
    setPose(name) {
      pose = poses[name];
    },
    read(nowMs) {
      const dt = lastRead === undefined ? 0 : Math.max(0, nowMs - lastRead);
      lastRead = nowMs;
      const slowing = Math.exp(-Math.max(0, nowMs - lastMove) / 70);
      const targetTilt = Math.max(-1, Math.min(1, vx * slowing / 450)) * 8 * Math.PI / 180;
      tilt += (targetTilt - tilt) * -Math.expm1(-dt / 120);
      opacity = Math.min(1, Math.max(0, opacity + (present ? 1 : -1) * dt / 150));
      const lift = 12 * (1 - opacity);
      return {
        present, x, y, vx: vx * slowing, vy: vy * slowing, source: 'mouse', opacity,
        landmarks: placePose(pose, x, y - lift, 1, tilt),
      };
    },
  };
}
