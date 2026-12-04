import { createCamera } from './camera.mjs';
import { drawTrackingOverlay } from './camera-overlay.mjs';
import { createCameraPointer } from './camera-pointer.mjs';
import { createHandTracker } from './hand-tracker.mjs';
import { createPlushModel } from './plush-model.mjs';
import { createPlushTracker } from './plush-tracker.mjs';
import { createHandLandmarker, createInteractiveSegmenter, createObjectDetector } from './vision.mjs';

const HEAD_LABELS = { auto: '자동', same: '그대로', reverse: '반대로' };
const NEXT_HEAD = { auto: 'same', same: 'reverse', reverse: 'auto' };
const STATUS_TEXT = {
  idle: '카메라를 켜 주세요',
  connecting: '카메라에 연결하는 중',
  loading: '모델을 불러오는 중',
  searching: '인형을 찾는 중',
  tracking: '인형을 찾음',
  held: '인형을 찾음',
  lost: '인형을 놓쳤습니다. 미리보기에서 인형을 눌러 주세요',
  denied: '카메라 권한이 없습니다. 마우스로 쓰다듬을 수 있습니다',
  unavailable: '카메라를 찾지 못했습니다',
  modelError: '인식 모델을 열지 못했습니다. 모델 다운로드를 확인해 주세요',
  trackingError: '인식 중 오류가 발생했습니다. 카메라를 다시 켜 주세요',
};
// 설정 창을 접었을 때 무대 구석에 남기는 짧은 상태.
const CHIP_TEXT = {
  connecting: '카메라 연결 중',
  loading: '모델 불러오는 중',
  searching: '인형 찾는 중',
  tracking: '인형을 찾음',
  held: '인형을 찾음',
  lost: '인형을 놓침',
  modelError: '모델 오류',
  trackingError: '인식 오류',
};

function saved(name) {
  try {
    return localStorage.getItem('catpet-' + name);
  } catch {
    return null;
  }
}

function save(name, value) {
  try {
    localStorage.setItem('catpet-' + name, value);
  } catch {
    // Keep using the current setting without persistent storage.
  }
}

async function loadVisionModels() {
  const tasks = [];
  try {
    tasks.push(await createObjectDetector());
    tasks.push(await createHandLandmarker());
    tasks.push(await createInteractiveSegmenter());
    const [detector, landmarker, segmenter] = tasks;
    return { detector, landmarker, segmenter };
  } catch (error) {
    for (const task of tasks) task.close();
    throw error;
  }
}

async function loadModels(vision, signal) {
  const tasks = await vision;
  return { ...tasks, plushModel: signal.aborted ? null : await createPlushModel({ signal }) };
}

export function connectCameraPanel() {
  const byId = (id) => document.getElementById(id);
  const button = byId('camera');
  const panel = byId('camera-panel');
  const toggle = byId('camera-toggle');
  const device = byId('camera-device');
  const mode = byId('plush-mode');
  const autoMode = mode.querySelector('option[value="auto"]');
  const head = byId('head-dir');
  const mirror = byId('camera-mirror');
  const reset = byId('plush-reset');
  const status = byId('camera-status');
  const chip = byId('camera-chip');
  const trainLink = byId('train-link');
  const preview = byId('camera-preview');
  const video = byId('camera-video');
  const overlay = byId('camera-overlay');
  const pen = overlay.getContext('2d');
  const image = document.createElement('canvas');
  const imagePen = image.getContext('2d', { willReadFrequently: true });
  let deviceId = saved('camera-id') ?? '';
  const headDir = saved('head-dir');
  const settings = {
    headDir: Object.hasOwn(HEAD_LABELS, headDir) ? headDir : 'auto',
    mirror: saved('mirror') === '1' ? -1 : 1,
  };
  mode.value = saved('plush-mode') === 'manual' ? 'manual' : 'auto';
  let connection = 'idle';
  let visionModels, trackingSession, plushModel, tracker, pointer, errorStatus;
  let lastPresent = -Infinity;
  let searchStarted = 0;
  let tracked = false;
  let troubled = false;

  function plushState() {
    return tracker?.state() ?? { status: 'searching', mode: mode.value, box: null, headSign: 0 };
  }

  function renderStatus(now = performance.now()) {
    const active = connection === 'open';
    const running = active || connection === 'connecting';
    const toggleLabel = running ? '카메라 끄기' : '카메라 켜기';
    if (toggle.textContent !== toggleLabel) toggle.textContent = toggleLabel;
    const autoLabel = plushModel && !plushModel.failed ? '자동(학습 모델)' : '자동';
    if (autoMode.textContent !== autoLabel) autoMode.textContent = autoLabel;
    preview.hidden = !active || !video.videoWidth;
    preview.disabled = !tracker || Boolean(errorStatus);
    const plush = plushState();
    reset.disabled = preview.disabled || !plush.box;
    const state = active ? errorStatus || (tracker ? plush.status : 'loading') : connection;
    const hint = state === 'searching' && mode.value === 'auto' && now - searchStarted >= 5000;
    const message = STATUS_TEXT[state] + (hint ? '. 미리보기에서 인형을 눌러 주세요' : '');
    if (status.textContent !== message) status.textContent = message;

    // 인형을 찾은 뒤에만 설정을 접는다. 그 전에는 권한·준비·오류 안내가 보여야 한다.
    // 사용자가 다시 연 창은 같은 추적이 이어지는 동안 닫지 않는다.
    const nowTracked = state === 'tracking' || state === 'held';
    const trouble = active && (Boolean(errorStatus) || state === 'lost');
    if (nowTracked && !tracked && !panel.hidden) {
      if (panel.contains(document.activeElement)) button.focus();
      setPanel(false);
    }
    // 놓치거나 오류가 나면 다시 지정할 수 있게 설정을 연다.
    if (trouble && !troubled && panel.hidden) setPanel(true);
    tracked = nowTracked;
    troubled = trouble;
    const chipLabel = running && panel.hidden ? `${CHIP_TEXT[state] ?? STATUS_TEXT[state]} · 설정` : '';
    chip.hidden = !chipLabel;
    if (chip.textContent !== chipLabel) chip.textContent = chipLabel;
    chip.dataset.alert = String(trouble);
  }

  function renderDirections() {
    head.textContent = '머리 방향 · ' + HEAD_LABELS[settings.headDir];
    mirror.textContent = '거울 뒤집기 · ' + (settings.mirror === 1 ? '끔' : '켬');
    mirror.setAttribute('aria-pressed', String(settings.mirror === -1));
  }

  async function refreshDevices() {
    const cameras = (await camera.list()).filter((item) => item.deviceId);
    device.replaceChildren(new Option('기본 카메라', ''), ...cameras.map((item, index) =>
      new Option(item.label || `카메라 ${index + 1}`, item.deviceId)));
    if (deviceId && !cameras.some((item) => item.deviceId === deviceId)) {
      device.add(new Option('저장된 카메라', deviceId));
    }
    device.value = deviceId;
  }

  async function prepareTracking(signal) {
    try {
      const loaded = await loadModels(visionModels ??= loadVisionModels().catch((error) => {
        visionModels = null;
        throw error;
      }), signal);
      if (signal.aborted) {
        loaded.plushModel?.close();
        return;
      }
      plushModel = loaded.plushModel;
      tracker = createPlushTracker(loaded);
      tracker.setMode(mode.value);
      pointer = createCameraPointer({ video, plushTracker: tracker,
        handTracker: createHandTracker(loaded.landmarker), settings });
      searchStarted = performance.now();
    } catch (error) {
      if (signal.aborted) return;
      plushModel?.close();
      plushModel = null;
      errorStatus = 'modelError';
      console.error(error);
    }
    renderStatus();
  }

  const camera = createCamera(video, (state) => {
    connection = state;
    trackingSession?.abort();
    plushModel?.close();
    trackingSession = plushModel = tracker = pointer = errorStatus = null;
    lastPresent = -Infinity;
    pen.clearRect(0, 0, overlay.width, overlay.height);
    renderStatus();
    if (state === 'open') {
      trackingSession = new AbortController();
      void refreshDevices();
      void prepareTracking(trackingSession.signal);
    }
  });

  function drawPreview() {
    if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
      overlay.width = video.videoWidth;
      overlay.height = video.videoHeight;
      preview.style.aspectRatio = `${overlay.width} / ${overlay.height}`;
    }
    pen.clearRect(0, 0, overlay.width, overlay.height);
    drawTrackingOverlay(pen, plushState(), pointer.hand()?.landmarks ?? []);
  }

  function changeMode(value) {
    mode.value = value;
    save('plush-mode', value);
    tracker?.setMode(value);
    searchStarted = performance.now();
    lastPresent = -Infinity;
  }

  function setPanel(open) {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) void refreshDevices();
    renderStatus();
  }
  button.addEventListener('click', () => setPanel(panel.hidden));
  chip.addEventListener('click', () => setPanel(true));
  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    setPanel(false);
    button.focus();
  });
  toggle.addEventListener('click', () => {
    if (connection === 'open' || connection === 'connecting') camera.stop();
    else void camera.start(deviceId);
  });
  device.addEventListener('change', () => {
    deviceId = device.value;
    save('camera-id', deviceId);
    if (connection === 'open' || connection === 'connecting') void camera.start(deviceId);
  });
  mode.addEventListener('change', () => changeMode(mode.value));
  head.addEventListener('click', () => {
    settings.headDir = NEXT_HEAD[settings.headDir];
    save('head-dir', settings.headDir);
    renderDirections();
  });
  mirror.addEventListener('click', () => {
    settings.mirror *= -1;
    save('mirror', settings.mirror === -1 ? '1' : '0');
    renderDirections();
  });
  reset.addEventListener('click', () => {
    tracker.reset();
    searchStarted = performance.now();
    lastPresent = -Infinity;
    preview.focus();
  });
  preview.addEventListener('click', (event) => {
    if (!tracker || video.readyState < 2) return;
    const bounds = video.getBoundingClientRect();
    const x = event.detail ? (event.clientX - bounds.left) / bounds.width : 0.5;
    const y = event.detail ? (event.clientY - bounds.top) / bounds.height : 0.5;
    if (mode.value !== 'manual') changeMode('manual');
    image.width = video.videoWidth;
    image.height = video.videoHeight;
    imagePen.drawImage(video, 0, 0);
    try {
      tracker.pick(x, y, image);
    } catch (error) {
      errorStatus = 'trackingError';
      console.error(error);
    }
  });
  window.addEventListener('pagehide', () => camera.stop());
  renderDirections();
  renderStatus();

  return {
    // 배포 설정에 따라 카메라 단추와 학습 링크를 따로 내놓는다.
    setFeatures({ camera: allowCamera = false, training = false } = {}) {
      button.hidden = !allowCamera;
      trainLink.hidden = !training;
    },
    read(now) {
      let current;
      if (pointer && !errorStatus && video.readyState >= 2) {
        try {
          current = pointer.read(now);
          drawPreview();
          if (current.present) lastPresent = now;
        } catch (error) {
          errorStatus = 'trackingError';
          console.error(error);
        }
      }
      if (connection === 'open') renderStatus(now);
      return !errorStatus && now - lastPresent <= 1000 ? current : null;
    },
    debug: () => ({ active: connection === 'open', status: errorStatus || connection,
      plush: plushState(), dir: pointer?.direction() ?? 1 }),
  };
}
