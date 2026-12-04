const sessionsUrl = '/api/train/sessions';
const runUrl = '/api/train/run';

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new Error(failure?.message ?? `저장 서버 응답 ${response.status}`);
  }
  return response.json();
}

export function listSessions() {
  return request(sessionsUrl);
}

export function createSession(meta) {
  return request(sessionsUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta),
  });
}

export function addFrame(id, jpeg) {
  return request(`${sessionsUrl}/${encodeURIComponent(id)}/frames`, {
    method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: jpeg,
  });
}

export function deleteSession(id) {
  return request(`${sessionsUrl}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function firstFrameUrl(id) {
  return `${sessionsUrl}/${encodeURIComponent(id)}/0001.jpg`;
}

export function trainingStatus() {
  return request(runUrl);
}

export function startTraining() {
  return request(runUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
}

export async function currentModel() {
  const response = await fetch('/train-model/plush-pose.json');
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`모델 서버 응답 ${response.status}`);
  return response.json();
}
