// Developer hub (developers/): the Copy button of assets/js/developers.js, links and anchors that resolve, and the
// two sentences that will change (the CORS rule, the SDK install command) written in one place each.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { read, ROOT } from './harness.mjs';

const PAGES = fs.readdirSync(path.join(ROOT, 'developers')).filter((f) => f.endsWith('.html')).sort();
const html = Object.fromEntries(PAGES.map((f) => [f, read(`developers/${f}`).replace(/<!--[\s\S]*?-->/g, '')]));

function element(tag) {
  const el = {
    tag, className: '', textContent: '', children: [], attrs: {}, handlers: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(type, fn) { this.handlers[type] = fn; },
    appendChild(child) { this.children.push(child); return child; },
    querySelector(sel) { return sel === '.copy-btn' ? this.children.find((c) => c.className === 'copy-btn') || null : null; },
    select() {}, remove() {},
  };
  return el;
}

function load({ clipboard = true, execCommand = () => true } = {}) {
  const copied = [];
  const head = element('div');
  const pre = element('pre');
  pre.textContent = 'curl -s https://explorer.a-network.net/health';
  const block = { querySelector: (sel) => (sel === '.code-head' ? head : sel === 'pre' ? pre : null) };
  const body = element('body');
  const ctx = {
    setTimeout: () => 0, clearTimeout: () => {}, Promise,
    isSecureContext: clipboard,
    navigator: clipboard ? { clipboard: { writeText: async (text) => { copied.push(text); } } } : {},
    document: { body, createElement: element, execCommand, querySelectorAll: (sel) => (sel === '.code' ? [block] : []) },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('assets/js/developers.js'), ctx, { filename: 'developers.js' });
  return { ctx, head, pre, block, body, copied };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('every code block gets one Copy button, which copies the code and says so', async () => {
  const { ctx, head, block, body, copied } = load();
  assert.equal(head.children.length, 1);
  const button = head.children[0];
  assert.equal(button.className, 'copy-btn');
  assert.equal(button.textContent, 'Copy');
  assert.equal(ctx.AnetDevelopers.addCopyButton(block), null, 'no second button');
  button.handlers.click();
  await settle();
  assert.deepEqual(copied, ['curl -s https://explorer.a-network.net/health']);
  assert.equal(button.textContent, 'Copied');
  assert.equal(body.children.find((c) => c.attrs.role === 'status').textContent, 'Copied');
});

test('without the Clipboard API it copies through a text area, and says when copying failed', async () => {
  let { head, body } = load({ clipboard: false, execCommand: () => true });
  head.children[0].handlers.click();
  await settle();
  assert.equal(head.children[0].textContent, 'Copied');
  assert.equal(body.children.find((c) => c.tag === 'textarea').value, 'curl -s https://explorer.a-network.net/health');
  ({ head } = load({ clipboard: false, execCommand: () => false }));
  head.children[0].handlers.click();
  await settle();
  assert.equal(head.children[0].textContent, 'Select the text to copy');
});

test('every code block has a head for its button, and every link and anchor of the hub resolves', () => {
  assert.ok(PAGES.length >= 6, PAGES.join());
  for (const [file, page] of Object.entries(html)) {
    const blocks = page.match(/<div class="code"[^>]*>/g) || [];
    assert.equal(blocks.length, (page.match(/<div class="code"[^>]*><div class="code-head">[^<]*<\/div><pre tabindex="0"><code>/g) || []).length, `${file}: code block markup`);
    for (const [, href] of page.matchAll(/<a [^>]*href="([^"]+)"/g)) {
      if (/^(https?:|mailto:)/.test(href)) continue;
      const [target, hash] = href.split('#');
      let rel = target ? path.posix.normalize(path.posix.join('developers', target)) : `developers/${file}`;
      if (rel.endsWith('/')) rel += 'index.html';
      assert.ok(fs.existsSync(path.join(ROOT, rel)), `${file}: ${href} -> ${rel}`);
      if (hash && rel.endsWith('.html')) assert.ok(read(rel).includes(`id="${hash}"`), `${file}: ${href} has no #${hash}`);
    }
  }
});

test('the CORS rule and the SDK install command are each written once, so each is one edit', () => {
  const all = Object.values(html).join('\n');
  assert.equal(all.match(/id="cors-rule"/g).length, 1);
  assert.match(html['api.html'], /<p id="cors-rule">Any website can call the public GET routes from the browser; signed POST routes stay as they are\. </);
  assert.equal(all.match(/can call the public GET routes/g).length, 1);
  assert.equal(all.match(/id="sdk-install"/g).length, 1);
  assert.match(html['sdk.html'], /id="sdk-install"/);
  assert.equal(all.match(/npm (i|install) /g).length, 1, 'install instructions only in #sdk-install');
});
