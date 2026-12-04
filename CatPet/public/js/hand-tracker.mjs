const PALM_JOINTS = [0, 5, 9, 13, 17];
const MISSING = { present: false, landmarks: [], palm: null, box: null };

export function createHandTracker(landmarker) {
  let videoTime;
  let lastSeen = -Infinity;
  let lastHand = MISSING;

  return {
    update(video, nowMs) {
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight
          && video.currentTime !== videoTime) {
        videoTime = video.currentTime;
        const points = landmarker.detectForVideo(video, nowMs).landmarks[0];
        if (points?.length === 21) {
          const landmarks = points.map(({ x, y }) => ({ x: x * video.videoWidth, y: y * video.videoHeight }));
          const palm = { x: 0, y: 0 };
          for (const joint of PALM_JOINTS) {
            palm.x += landmarks[joint].x / PALM_JOINTS.length;
            palm.y += landmarks[joint].y / PALM_JOINTS.length;
          }
          const xs = landmarks.map(({ x }) => x);
          const ys = landmarks.map(({ y }) => y);
          lastHand = { present: true, landmarks, palm, box: {
            x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys),
          } };
          lastSeen = nowMs;
        }
      }
      return nowMs - lastSeen <= 200 ? lastHand : MISSING;
    },
  };
}
