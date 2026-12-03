// Собирает один автономный HTML-файл из готовой сборки dist/.
// Нужен для «просто отправь другу файл» — открывается двойным кликом, без сервера и без интернета.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const outDir = join(root, 'release');
const outFile = join(outDir, 'Орки и рубка.html');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('Нет dist/index.html — сначала выполните: npm run build');
  process.exit(1);
}

let html = readFileSync(join(dist, 'index.html'), 'utf8');
const escapeHtml = (s) => s.replace(/<\/script/gi, '<\\/script');

const scriptTag = html.match(/<script[^>]*src="([^"]+)"[^>]*><\/script>/i);
const styleTag = html.match(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/i);
if (!scriptTag || !styleTag) {
  console.error('Не нашёл ссылки на JS/CSS в dist/index.html');
  process.exit(1);
}

const readAsset = (href) => readFileSync(join(dist, href.replace(/^\.?\//, '')), 'utf8');
const js = escapeHtml(readAsset(scriptTag[1]));
const css = readAsset(styleTag[1]);

html = html
  .replace(styleTag[0], `<style>\n${css}\n</style>`)
  .replace(scriptTag[0], `<script type="module">\n${js}\n</script>`)
  // локальному файлу не нужен полифилл preload: он делает fetch и шумит в консоли
  .replace(/\s*crossorigin/g, '');

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, html, 'utf8');

const kb = (Buffer.byteLength(html) / 1024).toFixed(1);
console.log(`Готово: ${outFile} (${kb} КБ, один файл, всё внутри)`);
