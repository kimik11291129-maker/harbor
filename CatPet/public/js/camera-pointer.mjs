import { CAT_FRAME } from './cat-shape.mjs';

const ABSENT = { present: false, x: 0, y: 0, vx: 0, vy: 0, landmarks: [], opacity: 0, source: 'camera' };

export function createCameraPointer({ video, plushTracker, handTracker, settings }) {
  let previous = ABSENT;
  let previousTime;
  let videoTime;
  let observedHand;
  let projectedHand;
  let projectedBox;
  let orientation = { dir: 1, mirror: 1 };

  return {
    read(nowMs) {
      observedHand = handTracker.update(video, nowMs);
      if (video.readyState >= 2 && video.currentTime !== videoTime) {
        videoTime = video.currentTime;
        plushTracker.update(video, nowMs, observedHand.box);
      }
      const { box, headSign, status } = plushTracker.state();
      const { headDir, mirror } = settings;
      const dir = headDir === 'reverse' || (headDir === 'auto' && headSign === 1) ? -1 : 1;
      const longFlip = dir * orientation.dir;
      const shortFlip = longFlip * mirror * orientation.mirror;
      const remapped = longFlip === -1 || shortFlip === -1;
      orientation = { dir, mirror };
      if (!observedHand.present || !box || (status !== 'tracking' && status !== 'held')) {
        previous = { ...previous, present: false, vx: 0, vy: 0, opacity: 0 };
        return previous;
      }
      const sameObservation = observedHand === projectedHand && box === projectedBox;
      if (previous.present && !remapped && sameObservation) {
        return { ...previous, vx: 0, vy: 0 };
      }
      const cos = Math.cos(box.angle);
      const sin = Math.sin(box.angle);
      const { palm, landmarks } = observedHand;
      const dx = palm.x - box.cx;
      const dy = palm.y - box.cy;
      const scale = CAT_FRAME.halfLong / box.halfLong;
      const targetX = CAT_FRAME.cx + dir * (dx * cos + dy * sin) * scale;
      const targetY = CAT_FRAME.cy + dir * mirror * (-dx * sin + dy * cos) * CAT_FRAME.halfShort / box.halfShort;
      const oldX = CAT_FRAME.cx + longFlip * (previous.x - CAT_FRAME.cx);
      const oldY = CAT_FRAME.cy + shortFlip * (previous.y - CAT_FRAME.cy);
      const weight = previous.present ? (sameObservation ? 0 : 0.5) : 1;
      const x = oldX + (targetX - oldX) * weight;
      const y = oldY + (targetY - oldY) * weight;
      const dt = previous.present && !remapped ? (nowMs - previousTime) / 1000 : 0;
      previous = {
        present: true, x, y, vx: dt > 0 ? (x - previous.x) / dt : 0,
        vy: dt > 0 ? (y - previous.y) / dt : 0, source: 'camera', opacity: 1,
        landmarks: landmarks.map((point) => {
          const jointX = point.x - palm.x;
          const jointY = point.y - palm.y;
          return {
            x: x + dir * (jointX * cos + jointY * sin) * scale,
            y: y + dir * mirror * (-jointX * sin + jointY * cos) * scale,
          };
        }),
      };
      previousTime = nowMs;
      projectedHand = observedHand;
      projectedBox = box;
      return previous;
    },
    hand: () => observedHand,
    direction: () => orientation.dir,
  };
}
