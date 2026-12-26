// The light/dark switch (assets/js/theme-init.js): every page loads it in <head>, and the dark theme in
// assets/css/anet-ui.css has a value for every colour of the light theme.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { read, ROOT } from './harness.mjs';

// wallet/ has its own copy (wallet/assets/js/theme-init.js); tools/deploy-*.html load nothing from the network;
// anet-wallet-app/ only holds a generated copy of the extension's page. google<token>.html is Google Search
// Console's ownership file, not a page.
const SKIP = new Set(['wallet', 'tools', 'anet-extension', 'anet-wallet-app', 'contracts', 'node_modules', 'tests']);
const pages = (dir = '') => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
  const rel = path.posix.join(dir, e.name);
  if (e.isDirectory()) return SKIP.has(e.name) || e.name.startsWith('.') ? [] : pages(rel);
  return e.name.endsWith('.html') && !/^google[0-9a-f]+\.html$/.test(e.name) ? [rel] : [];
});
// whitepaper.html and whitepaper-v<version>.html are sealed on Layer 1 byte for byte: anet-ui.js loads it there.
const sealed = (p) => /^whitepaper(-v[\d.]+)?\.html$/.test(p);

test('every page loads theme-init.js in its <head>', () => {
  const all = pages();
  assert.ok(all.length > 40, `${all.length} pages`);
  for (const p of all) {
    const html = read(p);
    if (sealed(p)) {
      assert.match(html, /<script src="assets\/js\/anet-ui\.js/, p);
      continue;
    }
    const head = html.slice(0, html.indexOf('</head>'));
    const src = (head.match(/<script src="([^"?]*theme-init\.js)[^"]*"><\/script>/) || [])[1];
    assert.ok(src, `${p}: no theme-init.js in <head>`);
    const file = src.startsWith('/') ? src.slice(1) : path.posix.join(path.posix.dirname(p), src);
    assert.ok(fs.existsSync(path.join(ROOT, file)), `${p}: ${src} not found`);
  }
  assert.match(read('assets/js/anet-ui.js'), /'theme-init\.js/);
});

test('the dark theme has a value for every colour of the light theme', () => {
  const css = read('assets/css/anet-ui.css');
  const vars = (block) => new Map([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
  const light = vars(css.match(/^:root \{([\s\S]*?)^\}/m)[1]);
  const dark = vars(css.match(/^:root\[data-theme="dark"\] \{([\s\S]*?)^\}/m)[1]);
  const colours = [...light].filter(([, value]) => /#[\da-f]{3,8}\b|rgba?\(/i.test(value)).map(([name]) => name);
  assert.ok(colours.length > 20, `${colours.length} colours`);
  for (const name of colours) assert.ok(dark.has(name), `${name} has no dark value`);
});
