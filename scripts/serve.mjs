import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const port = Number(process.env.PORT ?? process.argv[2] ?? 4173);
const root = resolve('dist');
const types = {'.html':'text/html', '.json':'application/json', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.md':'text/markdown', '.txt':'text/plain'};
createServer(async (request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405).end(); return; }
  try {
    const url = new URL(request.url, 'http://localhost');
    let path = resolve(root, '.' + decodeURIComponent(url.pathname));
    if (path !== root && !path.startsWith(root + sep)) { response.writeHead(404).end(); return; }
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    const entry = await stat(path);
    if (!entry.isFile()) { response.writeHead(404).end(); return; }
    response.writeHead(200, {
      'Content-Type': (types[extname(path)] ?? 'application/octet-stream') + '; charset=utf-8',
      'Content-Length': entry.size,
      'Permissions-Policy': 'autoplay=(), camera=(), microphone=()',
      'Cache-Control': url.pathname.startsWith('/data/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(path).pipe(response);
  } catch { response.writeHead(404).end('未找到页面'); }
}).listen(port, '127.0.0.1', () => console.log('http://localhost:' + port));
