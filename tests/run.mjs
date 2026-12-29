import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const suites = [
  'makola', 'round2', 'routing', 'nobanner', 'layout', 'removals',
  'voice', 'voice-interrupt', 'installed-voice', 'campuses'
];
const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.webp': 'image/webp'
};
const root = new URL('../', import.meta.url);
let server;
let base = process.env.BASE;

try {
  if (!base) {
    server = createServer(async (request, response) => {
      const pathname = new URL(request.url, 'http://localhost').pathname;
      const path = pathname === '/' ? '/index.html' : pathname;
      if (!/^\/(?:[a-z0-9-]+\.html|sw\.js|manifest\.webmanifest|assets\/[a-z0-9_./-]+)$/i.test(path) ||
          path.split('/').includes('..')) {
        response.writeHead(404).end();
        return;
      }
      try {
        const body = await readFile(new URL('.' + path, root));
        response.writeHead(200, {
          'Content-Type': types[extname(path)] || 'application/octet-stream'
        }).end(body);
      } catch (error) {
        response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  }

  for (const suite of suites) {
    const child = spawn(process.execPath, [`${suite}.e2e.mjs`], {
      cwd: new URL('./', import.meta.url),
      env: { ...process.env, BASE: base },
      stdio: 'inherit'
    });
    const [code] = await once(child, 'exit');
    if (code !== 0) process.exitCode = 1;
  }
} finally {
  if (server) server.close();
}
