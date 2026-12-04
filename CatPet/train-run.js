const { spawn, spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { stripVTControlCharacters } = require('node:util');

function createTrainRun(root) {
  const python = path.join(__dirname, 'train', '.venv', 'Scripts', 'python.exe');
  let child;
  let status = { state: 'idle', epoch: 0, epochs: 0, log: [], result: null, message: null };

  function readLine(line) {
    line = stripVTControlCharacters(line).trim();
    if (!line) return;
    const marker = /(?:^|\s)CATPET_(PROGRESS|RESULT|ERROR) (\{.*\})$/.exec(line);
    if (marker) {
      try {
        const value = JSON.parse(marker[2]);
        if (marker[1] === 'PROGRESS') ({ epoch: status.epoch, epochs: status.epochs } = value);
        else if (marker[1] === 'RESULT') status.result = value;
        else status.message = value.message;
        return;
      } catch { /* Keep incomplete protocol lines in the log. */ }
    }
    status.log.push(line);
    if (status.log.length > 30) status.log.shift();
  }

  function start(epochs) {
    if (child) return { code: 409, body: { message: '이미 학습 중입니다' } };
    if (!existsSync(python)) {
      return { code: 400, body: { message: '학습 환경이 없습니다. CatPet\\train\\setup.bat을 실행해 주세요' } };
    }

    const args = ['train/plush_train.py', 'train'];
    if (epochs !== undefined) args.push('--epochs', String(epochs));
    status = { state: 'running', epoch: 0, epochs: epochs ?? 150, log: [], result: null, message: null };
    child = spawn(python, args, {
      cwd: __dirname,
      env: { ...process.env, CATPET_TRAIN_ROOT: root, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      createInterface({ input: stream, crlfDelay: Infinity }).on('line', readLine);
    }
    child.once('error', () => { status.message = '학습 프로그램을 실행하지 못했습니다'; });
    child.once('close', (code) => {
      child = undefined;
      if (code === 0 && status.result && !status.message) {
        status.epoch = status.result.epochs;
        status.state = 'done';
      } else {
        status.state = 'failed';
        status.result = null;
        status.message ??= '학습을 마치지 못했습니다. 기록을 확인해 주세요';
      }
    });
    return { code: 202, body: status };
  }

  function stop() {
    if (!child?.pid) return;
    if (process.platform === 'win32') {
      const result = spawnSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
      if (result.status === 0) return;
    }
    child.kill();
  }

  return { start, stop, status: () => status };
}

module.exports = { createTrainRun };
