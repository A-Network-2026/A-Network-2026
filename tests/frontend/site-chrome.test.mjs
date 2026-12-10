// Site chrome: every page shares one app bar and one footer, and every (i) button has its tip.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { read, ROOT } from './harness.mjs';

// nft-marketplace.html is a redirect stub. whitepaper.html is included: its bytes are sealed on Layer 1,
// so a site-wide chrome change also needs a new whitepaper version.
const SKIP = new Set(['nft-marketplace.html']);
const pages = [
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && !SKIP.has(f)),
  'identity/index.html',
  'marketplace/index.html',
  'governance/index.html',
  'fund/index.html',
  'transparency/index.html',
];
// Root-relative form of local links, so 'dex.html', '../dex.html' and '/dex.html' compare equal.
const local = (html) => html.replace(/(href|src)="(?:\.\.\/|\/)?(?!https?:|mailto:|#)([^"]*)"/g, '$1="$2"');
const block = (html, re) => local((html.match(re) || [''])[0]);

test('every page has the shared app bar links', () => {
  const nav = (p) => block(read(p), /<nav class="appbar-nav"[\s\S]*?<\/nav>/).replace(/ aria-current="[^"]*"/g, '');
  const expected = nav('index.html');
  assert.ok(expected);
  for (const p of pages) assert.equal(nav(p), expected, p);
});

test('every page has the same footer', () => {
  const footer = (p) => block(read(p), /<footer class="site-footer"[\s\S]*?<\/footer>/).replace(/\s*<p class="footer-page-note">[\s\S]*?<\/p>/, '');
  const expected = footer('index.html');
  assert.ok(expected);
  for (const p of pages) assert.equal(footer(p), expected, p);
});

test('every tip button has its tip, and pages with a menu load its script', () => {
  for (const p of [...pages, 'auth/approve.html', 'auth/pi-callback.html', 'invite/index.html']) {
    const html = read(p);
    for (const [, id] of html.matchAll(/aria-controls="(tip-[\w-]+)"/g)) assert.ok(html.includes(`id="${id}"`), `${p}: #${id}`);
    if (html.includes('appbar-menu')) assert.match(html, /anet-ui\.js|identity-portal\.js/, p);
  }
});
