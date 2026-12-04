function poseBox({ head, rump, sideA, sideB }) {
  const dx = head.x - rump.x;
  const dy = head.y - rump.y;
  return {
    cx: (head.x + rump.x) / 2,
    cy: (head.y + rump.y) / 2,
    halfLong: Math.hypot(dx, dy) / 2,
    halfShort: Math.hypot(sideA.x - sideB.x, sideA.y - sideB.y) / 2,
    angle: Math.atan2(dy, dx),
  };
}

export async function createPlushModel({ signal } = {}) {
  let worker;
  try {
    const response = await fetch('/train-model/plush-pose.json', { method: 'HEAD', signal });
    if (response.status !== 200 || signal?.aborted) return null;
    worker = new Worker(new URL('./plush-model-worker.mjs', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }

  let ready = false;
  let busy = false;
  let closed = false;
  let failed = false;
  let result = null;

  function close() {
    if (closed) return;
    closed = true;
    result = null;
    worker.terminate();
    signal?.removeEventListener('abort', close);
  }

  function fail(message) {
    if (closed) return;
    failed = true;
    close();
    console.warn('학습 모델을 사용할 수 없습니다.', message);
  }

  worker.onmessage = ({ data }) => {
    if (closed) return;
    if (data.type === 'ready') ready = true;
    if (data.type === 'error') fail(data.message);
    if (data.type === 'result') {
      busy = false;
      const { time, score, points, pointScores } = data;
      result = points ? { time, score, box: poseBox(points), headSign: 1, pointScores } : null;
    }
  };
  worker.onerror = (event) => {
    event.preventDefault();
    fail(event.message);
  };
  worker.onmessageerror = () => fail('워커 응답을 읽을 수 없습니다');
  signal?.addEventListener('abort', close, { once: true });

  return {
    async request(video, time) {
      if (!ready || busy || closed) return;
      busy = true;
      let bitmap;
      try {
        bitmap = await createImageBitmap(video);
        if (closed) bitmap.close();
        else worker.postMessage({ type: 'frame', bitmap, time }, [bitmap]);
      } catch (error) {
        bitmap?.close();
        fail(String(error));
      }
    },
    latest: () => result,
    get failed() { return failed; },
    close,
  };
}
