const http = require('node:http');
const { createReadStream } = require('node:fs');
const { realpath, stat } = require('node:fs/promises');
const path = require('node:path');
let handleTrainApi = async () => false;
let trainRoot = path.join(__dirname, 'train');
let stopTraining = () => {};
try {
  ({ handleTrainApi, trainRoot, stopTraining } = require('./train-api.js'));
} catch (error) {
  if (error?.code !== 'MODULE_NOT_FOUND') throw error;
}

const mounts = [
  ['/vendor/vision/', 'node_modules/@mediapipe/tasks-vision'],
  ['/vendor/ort/', 'node_modules/onnxruntime-web/dist'],
  ['/models/', 'models'],
  ['/train-model/', path.join(trainRoot, 'model')],
  ['/', 'public'],
];
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.tflite': 'application/octet-stream',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.onnx': 'application/octet-stream',
};

const server = http.createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  if (await handleTrainApi(request, response)) return;
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    const pathname = decodeURIComponent(request.url.split('?')[0]);
    if (!pathname.startsWith('/') || /[\\:\0]/.test(pathname)
        || pathname.split('/').some((part) => part === '..' || part === '.')) {
      response.writeHead(400).end();
      return;
    }
    const [prefix, directory] = mounts.find(([prefix]) => pathname.startsWith(prefix));
    const relative = pathname === '/' ? 'index.html' : pathname.slice(prefix.length);
    if (prefix === '/vendor/vision/' && relative !== 'vision_bundle.mjs'
        && !relative.startsWith('wasm/')) {
      response.writeHead(404).end();
      return;
    }
    if (prefix === '/train-model/' && !['plush-pose.json', 'plush-pose.onnx'].includes(relative)) {
      response.writeHead(404).end();
      return;
    }
    if (prefix === '/vendor/ort/' && !['.mjs', '.wasm'].includes(path.extname(relative))) {
      response.writeHead(404).end();
      return;
    }
    const root = await realpath(path.resolve(__dirname, directory));
    const filename = await realpath(path.resolve(root, relative));
    const file = await stat(filename);
    if (!filename.startsWith(root + path.sep) || !file.isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': types[path.extname(filename)] ?? 'application/octet-stream',
      'Content-Length': file.size,
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(filename).on('error', () => response.destroy()).pipe(response);
  } catch (error) {
    response.writeHead(error instanceof URIError ? 400 : 404).end();
  }
}).listen(Number(process.env.PORT ?? 3200), process.env.HOST ?? 'localhost', function () {
  console.log(`http://${process.env.HOST ?? 'localhost'}:${this.address().port}/`);
});

server.on('close', stopTraining);
process.on('exit', stopTraining);
process.once('SIGINT', () => process.exit(130));
process.once('SIGTERM', () => process.exit(143));
if (process.platform === 'win32') process.once('SIGBREAK', () => process.exit(149));
