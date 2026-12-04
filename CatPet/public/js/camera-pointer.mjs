import { CAT_FRAME } from './cat-shape.mjs';
import { angleDifference } from './fur.mjs';
import { handAxis } from './hand.mjs';

const ABSENT = { present: false, x: 0, y: 0, vx: 0, vy: 0, hand: null, opacity: 0, source: 'camera' };
const FINGERS = [[8, 5], [12, 9], [16, 13], [20, 17]];
// 손가락 길이 ÷ 손바닥 길이. 굽힐 때와 펼 때 기준을 달리해 경계에서 자세가 깜빡이지 않게 한다.
const BEND_ENTER = 0.55;
const BEND_LEAVE = 0.63;

function fingerReach(landmarks) {
  const palm = Math.hypot(landmarks[9].x - landmarks[0].x, landmarks[9].y - landmarks[0].y);
  if (!(palm > 0)) return 1;
  let total = 0;
  for (const [tip, root] of FINGERS) {
    total += Math.hypot(landmarks[tip].x - landmarks[root].x, landmarks[tip].y - landmarks[root].y);
  }
  return total / FINGERS.length / palm;
}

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
      // 손이 새로 잡혔거나 인형 기준이 뒤집히면 이전 속도·회전·자세를 이어 쓰지 않는다.
      const fresh = !previous.present || remapped || !previous.hand;
      const weight = previous.present ? (sameObservation ? 0 : 0.5) : 1;
      const x = oldX + (targetX - oldX) * weight;
      const y = oldY + (targetY - oldY) * weight;
      const dt = previous.present && !remapped ? (nowMs - previousTime) / 1000 : 0;

      // 손 방향만 장면으로 옮긴다. 손 그림 크기는 인형 틀 길이와 무관하게 장면 기준으로 고정된다.
      const direction = (from, to) => {
        const jointX = landmarks[to].x - landmarks[from].x;
        const jointY = landmarks[to].y - landmarks[from].y;
        return { x: dir * (jointX * cos + jointY * sin), y: dir * mirror * (-jointX * sin + jointY * cos) };
      };
      const axis = direction(0, 9);
      const index = direction(0, 5);
      const pinky = direction(0, 17);
      const side = (index.x * pinky.y - index.y * pinky.x) / (axis.x ** 2 + axis.y ** 2 || 1);
      // 손이 옆으로 서서 좌우를 가리기 어려울 때는 이전 판단을 유지한다.
      const flip = fresh || Math.abs(side) > 0.15 ? (side < 0 ? -1 : 1) : previous.hand.flip;
      const targetRotation = Math.atan2(axis.x, -axis.y) - flip * handAxis();
      const rotation = fresh || flip !== previous.hand.flip ? targetRotation
        : previous.hand.rotation + angleDifference(previous.hand.rotation, targetRotation) * weight;
      const reach = fingerReach(landmarks);
      const bent = fresh ? reach < (BEND_ENTER + BEND_LEAVE) / 2
        : reach < (previous.hand.bent ? BEND_LEAVE : BEND_ENTER);

      previous = {
        present: true, x, y, vx: dt > 0 ? (x - previous.x) / dt : 0,
        vy: dt > 0 ? (y - previous.y) / dt : 0, source: 'camera', opacity: 1,
        hand: { x, y, rotation, flip, bent, reach },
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
