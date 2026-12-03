// Мини-сервер для проверки сборки так, как её увидит хостинг:
// http://localhost:8099/orcs/  — dist/ (как на GitHub Pages в подпапке)
// http://localhost:8099/sa/    — release/ (один файл)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8099);
const mounts = { '/orcs/': join(root, 'dist'), '/sa/': join(root, 'release') };
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const mount = Object.keys(mounts).find((m) => url.startsWith(m));
  if (!mount) { res.writeHead(404).end('no mount'); return; }
  let rel = url.slice(mount.length) || 'index.html';
  const base = mounts[mount];
  const file = normalize(join(base, rel));
  if (!file.startsWith(base)) { res.writeHead(403).end('no'); return; }
  try {
    const buf = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(buf);
    console.log('200', url);
  } catch {
    res.writeHead(404).end('404');
    console.log('404', url);
  }
}).listen(PORT, '127.0.0.1', () => console.log(`serving on http://127.0.0.1:${PORT}/orcs/`));
