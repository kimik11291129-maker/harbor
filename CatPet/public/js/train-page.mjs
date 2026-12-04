import { createCamera } from './camera.mjs';
import { createFrameEditor, drawTrainingFrame } from './frame-editor.mjs';
import { createPlushTracker } from './plush-tracker.mjs';
import { connectTraining } from './train-learning.mjs';
import { addFrame, createSession, deleteSession, firstFrameUrl, listSessions } from './train-store.mjs';
import { createInteractiveSegmenter } from './vision.mjs';

const byId = (name) => document.getElementById(`train-${name}`);
const updateTraining = connectTraining(byId);
const video = byId('video');
const overlay = byId('overlay');
const device = byId('device');
const toggle = byId('camera');
const pick = byId('pick');
const flip = byId('flip');
const reset = byId('reset');
const record = byId('record');
const empty = byId('empty');
const list = byId('sessions');
const storageKey = 'catpet-camera-id';
const counts = { plush: 20, empty: 10 };
const cameraText = {
  idle: '카메라를 켜 주세요', connecting: '카메라에 연결하는 중', open: '카메라 연결됨',
  denied: '카메라 권한이 없습니다', unavailable: '카메라를 찾지 못했습니다',
};
const pickHint = '인형의 머리 끝에서 엉덩이 끝(꼬리가 시작되는 곳)까지 끌어 주세요. 한 번 눌러도 됩니다';
const nextHint = '인형을 다른 자리·다른 방향으로 놓고 다시 지정해 주세요';
const sessionsState = { sessions: [], plushSessions: 0, plushFrames: 0, emptyFrames: 0 };
let connection = 'idle', deviceId = '';
let recording = false, selecting = false, stopRequested = false;
let saved = 0, goal = counts.plush, hint = pickHint, segmenter;
let listRequest = 0;

try {
  deviceId = localStorage.getItem(storageKey) ?? '';
} catch { /* The camera still works without persistent storage. */ }

function renderControls() {
  const open = connection === 'open';
  const hasFrame = Boolean(editor.points());
  toggle.textContent = open || connection === 'connecting' ? '카메라 끄기' : '카메라 켜기';
  toggle.disabled = device.disabled = recording;
  overlay.hidden = !open;
  editor.setEnabled(open && !recording && selecting);
  pick.disabled = !open || recording || selecting || hasFrame;
  flip.disabled = reset.disabled = !open || recording || !hasFrame;
  empty.disabled = !open || recording;
  record.disabled = recording ? stopRequested : !open || !hasFrame;
  record.textContent = recording ? '촬영 멈춤' : '촬영 시작';
  byId('camera-status').textContent = cameraText[connection];
  byId('hint').textContent = hint;
  byId('progress').value = `${saved} / ${goal}`;
}

function grabFrame(canvas, width, height) {
  if (connection !== 'open' || video.readyState < 2
      || video.videoWidth !== width || video.videoHeight !== height) {
    throw new Error('카메라 영상 크기가 바뀌었거나 연결이 끊겼습니다');
  }
  canvas.getContext('2d').drawImage(video, 0, 0);
}

async function suggestFrame([x, y]) {
  const image = document.createElement('canvas');
  image.width = overlay.width;
  image.height = overlay.height;
  grabFrame(image, image.width, image.height);
  hint = '인형 틀을 찾는 중';
  renderControls();
  const model = await (segmenter ??= createInteractiveSegmenter().catch((error) => {
    segmenter = null;
    throw error;
  }));
  const tracker = createPlushTracker({ segmenter: model });
  tracker.pick(x / image.width, y / image.height, image);
  const result = tracker.state();
  return result.box ? result : null;
}

const editor = createFrameEditor(overlay, {
  suggest: suggestFrame,
  onChange() {
    if (editor.points()) hint = '양옆 동그라미를 끌어 틀을 몸 폭에 맞추고, 엉덩이 쪽 끝은 꼬리가 시작되는 곳에 맞춘 뒤 촬영 시작을 눌러 주세요';
    renderControls();
  },
  onSuggestError() {
    hint = '인형 틀을 찾지 못했습니다. 머리 끝에서 엉덩이 끝까지 끌어 주세요';
    renderControls();
  },
});

async function refreshDevices() {
  const cameras = (await camera.list()).filter((item) => item.deviceId);
  device.replaceChildren(new Option('기본 카메라', ''), ...cameras.map((item, index) =>
    new Option(item.label || `카메라 ${index + 1}`, item.deviceId)));
  if (deviceId && !cameras.some((item) => item.deviceId === deviceId)) {
    device.add(new Option('저장된 카메라', deviceId));
  }
  device.value = deviceId;
}

function fitVideo() {
  if (!video.videoWidth || !video.videoHeight
      || (overlay.width === video.videoWidth && overlay.height === video.videoHeight)) return;
  overlay.width = video.videoWidth;
  overlay.height = video.videoHeight;
  byId('preview').style.aspectRatio = `${overlay.width} / ${overlay.height}`;
  if (!recording) hint = pickHint;
  editor.clear();
}

const camera = createCamera(video, (state) => {
  connection = state;
  selecting = false;
  if (!recording) hint = pickHint;
  editor.clear();
  if (state === 'open') {
    fitVideo();
    void refreshDevices();
  }
});

function sessionCard({ id, kind, width, height, points, frames }) {
  const card = document.createElement('li');
  card.className = 'train-session sheet';
  const label = kind === 'plush' ? '인형 구간' : '빈 장면';
  if (frames > 0) {
    const thumbnail = document.createElement('div');
    thumbnail.className = 'train-thumbnail preview';
    thumbnail.style.aspectRatio = `${width} / ${height}`;
    const image = document.createElement('img');
    image.alt = `${label} 첫 장면`;
    image.src = firstFrameUrl(id);
    thumbnail.append(image);
    if (points) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.setAttribute('aria-hidden', 'true');
      drawTrainingFrame(canvas.getContext('2d'), points);
      thumbnail.append(canvas);
    }
    card.append(thumbnail);
  }
  const title = document.createElement('strong');
  title.textContent = `${label} · ${frames}장`;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn';
  remove.textContent = '지우기';
  remove.setAttribute('aria-label', `${label} ${id} 지우기`);
  remove.addEventListener('click', async () => {
    if (!confirm(`${label} ${frames}장을 지울까요?`)) return;
    remove.disabled = true;
    try {
      await deleteSession(id);
      await refreshSessions();
    } catch {
      byId('list-status').textContent = '구간을 지우지 못했습니다. 다시 시도해 주세요';
      remove.disabled = false;
    }
  });
  card.append(title, remove);
  return card;
}

function renderSessions() {
  const { sessions, plushSessions, plushFrames, emptyFrames } = sessionsState;
  list.replaceChildren(...sessions.map(sessionCard));
  byId('totals').textContent = `구간 ${plushSessions} / 15 · 인형 장면 ${plushFrames} / 300 · 빈 장면 ${emptyFrames} / 30`;
  byId('list-status').textContent = sessions.length ? '' : '아직 모은 자료가 없습니다';
  updateTraining(plushSessions);
}

async function refreshSessions() {
  const request = ++listRequest;
  try {
    const result = await listSessions();
    if (request !== listRequest) return;
    Object.assign(sessionsState, result);
    renderSessions();
  } catch {
    if (request === listRequest) byId('list-status').textContent = '모은 자료를 불러오지 못했습니다';
  }
}

function captureJpeg(image) {
  grabFrame(image, image.width, image.height);
  return new Promise((resolve, reject) => {
    image.toBlob((jpeg) => jpeg ? resolve(jpeg) : reject(new Error('JPEG 변환 실패')), 'image/jpeg', 0.92);
  });
}

async function capture(kind) {
  if (recording || connection !== 'open') return;
  const points = kind === 'plush' ? editor.points() : null;
  if (kind === 'plush' && !points) return;
  const { videoWidth: width, videoHeight: height } = video;
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height;
  recording = true;
  stopRequested = false;
  saved = 0;
  goal = counts[kind];
  hint = kind === 'plush' ? '인형은 그대로 두고, 손을 올렸다 내렸다 쓰다듬어 주세요'
    : '인형 없이 빈 장면을 찍고 있습니다';
  renderControls();
  let id;
  try {
    ({ id } = await createSession({ kind, width, height, points }));
    let next = performance.now() + 400;
    while (!stopRequested && saved < goal) {
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, next - performance.now())));
      if (stopRequested) break;
      next = performance.now() + 400;
      const jpeg = await captureJpeg(image);
      if (stopRequested) break;
      await addFrame(id, jpeg);
      saved++;
      byId('progress').value = `${saved} / ${goal}`;
    }
    hint = nextHint;
  } catch {
    hint = '촬영을 계속할 수 없습니다. 카메라 연결과 모은 자료를 확인해 주세요';
  } finally {
    recording = false;
    if (id) {
      selecting = false;
      editor.clear();
    }
    renderControls();
    await refreshSessions();
  }
}

toggle.addEventListener('click', () => {
  if (connection === 'open' || connection === 'connecting') camera.stop();
  else void camera.start(deviceId);
});
device.addEventListener('change', () => {
  deviceId = device.value;
  try {
    localStorage.setItem(storageKey, deviceId);
  } catch { /* Keep the current selection. */ }
  if (connection === 'open' || connection === 'connecting') void camera.start(deviceId);
});
video.addEventListener('resize', fitVideo);
pick.addEventListener('click', () => {
  selecting = true;
  hint = pickHint;
  renderControls();
  overlay.focus();
});
flip.addEventListener('click', editor.flip);
reset.addEventListener('click', () => {
  selecting = true;
  hint = pickHint;
  editor.clear();
  overlay.focus();
});
record.addEventListener('click', () => {
  if (recording) {
    stopRequested = true;
    renderControls();
  } else void capture('plush');
});
empty.addEventListener('click', () => void capture('empty'));
window.addEventListener('pagehide', () => {
  stopRequested = true;
  camera.stop();
});
window.__catpetTrain = {
  debug: () => ({ camera: connection, points: editor.points(), recording, saved,
    sessions: structuredClone(sessionsState.sessions) }),
};
renderControls();
renderSessions();
void refreshDevices();
void refreshSessions();
