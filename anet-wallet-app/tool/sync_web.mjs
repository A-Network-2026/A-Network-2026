// Copies the browser extension's wallet page into assets/web, so the app shows exactly that tested code, and writes
// index.html: popup.html whose scripts bridge.js loads once the app has handed it the stored data.
// Run before every build: node tool/sync_web.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.resolve(APP, '../anet-extension');
const OUT = path.join(APP, 'assets/web');

const copy = (rel, from = EXT) => {
  fs.mkdirSync(path.dirname(path.join(OUT, rel)), { recursive: true });
  fs.copyFileSync(path.join(from, rel), path.join(OUT, rel));
};
const walk = (dir) => fs.readdirSync(path.join(EXT, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let html = fs.readFileSync(path.join(EXT, 'popup.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]); // theme.js, then the body's, in order
if (!scripts.includes('popup.js')) throw new Error('popup.html no longer loads popup.js');
html = html
  .replace(/\s*<script src="[^"]+"><\/script>/g, '')
  .replace('<link rel="stylesheet" href="popup.css">', '<link rel="stylesheet" href="popup.css">\n  <link rel="stylesheet" href="app.css">')
  .replace('content="width=device-width, initial-scale=1.0"', 'content="width=device-width, initial-scale=1, viewport-fit=cover"')
  .replace('</body>', `  <script>window.__ANET_SCRIPTS = ${JSON.stringify(scripts)};</script>\n  <script src="bridge.js"></script>\n</body>`);
fs.writeFileSync(path.join(OUT, 'index.html'), html);

for (const rel of ['popup.css', 'vendor/LICENSE-ethers.md', ...scripts, ...walk('icons')]) copy(rel);
for (const rel of ['bridge.js', 'app.css']) copy(rel, path.join(APP, 'web'));
console.log(`assets/web: index.html, ${scripts.length} scripts, icons`);
