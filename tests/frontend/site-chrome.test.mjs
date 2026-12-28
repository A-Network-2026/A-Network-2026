// Site chrome: every page shares one app bar and one footer, and every (i) button has its tip.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { read, ROOT } from './harness.mjs';

// nft-marketplace.html is a redirect stub, and whitepaper-v<version>.html are the exact bytes of each sealed
// version, so they keep the chrome of their date. whitepaper.html is included, but its bytes are sealed on
// Layer 1: a footer link in this list may be on one side only until the next whitepaper version.
// google<token>.html is Google Search Console's ownership file (Play Console website verification), not a page.
const SKIP = new Set(['nft-marketplace.html', ...JSON.parse(read('whitepaper-seal.json')).versions.map((v) => `whitepaper-v${v.version}.html`)]);
const AFTER_WHITEPAPER_SEAL = ['<a href="https://wallet.a-network.net/">Wallet</a>', '<a href="developers/">Developers</a>', '<a href="post-quantum-roadmap/">Post-quantum roadmap</a>'];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pages = [
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && !SKIP.has(f) && !/^google[0-9a-f]+\.html$/.test(f)),
  'identity/index.html',
  'marketplace/index.html',
  'governance/index.html',
  'fund/index.html',
  'transparency/index.html',
  'node/index.html',
  'wanet/index.html',
  'guide/index.html',
  'tokenomics/index.html',
  'post-quantum-roadmap/index.html',
  'p2p/index.html',
  'p2p/recover/index.html',
  ...fs.readdirSync(path.join(ROOT, 'developers')).filter((f) => f.endsWith('.html')).map((f) => `developers/${f}`),
];
// Root-relative form of local links, so 'dex.html', '../dex.html', '../../dex.html' and '/dex.html' compare equal.
const local = (html) => html.replace(/(href|src)="(?:(?:\.\.\/)+|\/)?(?!https?:|mailto:|#)([^"]*)"/g, '$1="$2"');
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
  const sealed = (html) => AFTER_WHITEPAPER_SEAL.reduce((h, link) => h.replace(new RegExp(`\\s*${escapeRe(link)}`), ''), html);
  for (const p of pages) {
    if (p === 'whitepaper.html') assert.equal(sealed(footer(p)), sealed(expected), p);
    else assert.equal(footer(p), expected, p);
  }
});

test('whitepaper.html is the exact document sealed on Layer 1', () => {
  const seal = JSON.parse(read('whitepaper-seal.json')).versions[0];
  const digest = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'whitepaper.html'))).digest('hex');
  assert.equal(digest, seal.document_sha256, `whitepaper.html no longer matches sealed v${seal.version}`);
});

test('every tip button has its tip, and pages with a menu load its script', () => {
  for (const p of [...pages, 'auth/approve.html', 'auth/pi-callback.html', 'invite/index.html']) {
    const html = read(p);
    for (const [, id] of html.matchAll(/aria-controls="(tip-[\w-]+)"/g)) assert.ok(html.includes(`id="${id}"`), `${p}: #${id}`);
    if (html.includes('appbar-menu')) assert.match(html, /anet-ui\.js|identity-portal\.js/, p);
  }
});
