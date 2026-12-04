export function createCamera(video, onStatus = () => {}) {
  const media = navigator.mediaDevices;
  let attempt = 0;

  function stopTracks(stream) {
    stream?.getTracks().forEach((track) => track.stop());
  }

  function clearVideo() {
    stopTracks(video.srcObject);
    video.srcObject = null;
  }

  function stop() {
    attempt++;
    clearVideo();
    onStatus('idle');
  }

  async function list() {
    try {
      const devices = await media?.enumerateDevices();
      return (devices ?? []).filter((device) => device.kind === 'videoinput');
    } catch {
      return [];
    }
  }

  async function start(deviceId) {
    const current = ++attempt;
    clearVideo();
    onStatus('connecting');
    try {
      const stream = await media.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 640 }, height: { ideal: 480 },
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        },
      });
      if (current !== attempt) {
        stopTracks(stream);
        return;
      }
      video.srcObject = stream;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (current !== attempt) return;
          attempt++;
          clearVideo();
          onStatus('unavailable');
        }, { once: true });
      }
      await video.play();
      if (current === attempt) onStatus('open');
    } catch (error) {
      if (current !== attempt) return;
      clearVideo();
      onStatus(error.name === 'NotAllowedError' || error.name === 'SecurityError'
        ? 'denied' : 'unavailable');
    }
  }

  return { start, stop, list };
}
