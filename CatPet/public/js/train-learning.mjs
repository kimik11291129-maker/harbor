import { currentModel, startTraining, trainingStatus } from './train-store.mjs';

export function connectTraining(byId) {
  const button = byId('start');
  const progress = byId('learning-progress');
  const count = byId('learning-count');
  const status = byId('learning-status');
  const log = byId('learning-log');
  const details = byId('learning-details');
  const summary = byId('model-summary');
  const checkSummary = byId('check-summary');
  const link = byId('use-model');
  let canTrain = false;
  let run = { state: 'idle', epoch: 0, epochs: 0, log: [] };
  let model;
  let starting = false;
  let startError = '';
  let pollError = '';
  let runRequest = 0;

  function render() {
    const running = run.state === 'running';
    button.disabled = starting || running || !canTrain;
    progress.max = run.epochs || 1;
    const epoch = run.result?.epochs ?? Math.min(run.epoch, run.epochs);
    progress.value = epoch;
    count.value = `${epoch} / ${run.epochs}`;
    const message = startError || pollError || (running ? '학습 중입니다'
      : run.state === 'failed' ? run.message : run.state === 'done' ? '학습을 마쳤습니다' : '');
    const minimum = !canTrain && !running ? '인형 구간이 2개 이상 필요합니다' : '';
    const statusText = [...new Set([message, minimum].filter(Boolean))].join(' · ');
    if (status.textContent !== statusText) status.textContent = statusText;
    const logText = run.log.slice(-8).join('\n');
    if (log.textContent !== logText) log.textContent = logText;
    details.hidden = !logText;
    const activeModel = model;
    link.hidden = !activeModel;
    if (!activeModel) return;
    const { trainedAt, plushSessions, plushFrames, emptyFrames, check, valShared } = activeModel;
    summary.textContent = `${new Date(trainedAt).toLocaleString('ko-KR')} 학습 · 인형 ${plushSessions}구간 ${plushFrames}장 · 빈 장면 ${emptyFrames}장`;
    const errors = check.headError === null ? ''
      : `, 머리 점 오차 몸 길이의 ${(check.headError * 100).toFixed(1)}%, 엉덩이 점 오차 ${(check.rumpError * 100).toFixed(1)}%`;
    checkSummary.textContent = `검증 장면 ${check.total}장 중 ${check.found}장에서 찾음${errors}${valShared ? ' · 학습과 검증에 같은 인형 장면 사용' : ''}`;
  }

  async function poll() {
    const request = runRequest;
    try {
      const updated = await trainingStatus();
      if (!starting && request === runRequest) {
        run = updated;
        if (run.state === 'done') model = run.result;
      }
      pollError = '';
    } catch {
      pollError = '학습 상태를 불러오지 못했습니다';
    }
    render();
    setTimeout(poll, 1000);
  }

  button.addEventListener('click', async () => {
    runRequest++;
    starting = true;
    startError = '';
    render();
    try {
      run = await startTraining();
    } catch (error) {
      startError = error.message;
    } finally {
      starting = false;
      render();
    }
  });
  void currentModel().then((value) => {
    model ??= value;
    render();
  }).catch(() => {
    summary.textContent = '현재 모델 정보를 불러오지 못했습니다';
  });
  void poll();
  return (plushSessions) => {
    canTrain = plushSessions >= 2;
    render();
  };
}
