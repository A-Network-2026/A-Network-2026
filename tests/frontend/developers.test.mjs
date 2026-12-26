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
      let rel = target ? path.posix.normalize(path.posix.join('developers', target.split('?')[0])) : `developers/${file}`;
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

// Testnet page (developers/testnet.html, assets/js/testnet.js): the faucet form and the node status line.
function loadTestnet({ fetchImpl = async () => { throw new Error('offline'); } } = {}) {
  const node = (tag) => ({
    tag, attrs: {}, children: [], className: '', textContent: '', value: '', disabled: false, handlers: {},
    setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(type, fn) { this.handlers[type] = fn; }, appendChild(child) { this.children.push(child); return child; },
  });
  const input = node('input');
  const button = node('button');
  const msg = node('p');
  const form = node('form');
  form.querySelector = (sel) => ({ input, 'button[type="submit"]': button, '.msg': msg })[sel] || null;
  const calls = [];
  const ctx = {
    fetch: async (url, init = {}) => { calls.push({ url, init }); return fetchImpl(url, init); },
    document: { getElementById: () => null, createElement: node, createTextNode: (text) => ({ text }) },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('assets/js/testnet.js'), ctx, { filename: 'testnet.js' });
  const T = ctx.AnetTestnet;
  T.bindFaucet(form, ctx.fetch);
  const submit = async (value) => { input.value = value; await form.handlers.submit({ preventDefault() {} }); };
  return { T, ctx, input, button, msg, calls, submit };
}
const reply = (status, body) => ({ status, ok: status < 400, json: async () => body });
const HASH = 'ab'.repeat(32);

test('testnet page: no inline script, and connect-src allows exactly the faucet and the testnet node it calls', () => {
  const page = html['testnet.html'];
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page)[1];
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /connect-src 'self' https:\/\/api\.a-network\.net https:\/\/testnet\.a-network\.net;/);
  assert.doesNotMatch(page, /<script(?![^>]*\ssrc=)/i);
  assert.match(page, /<script src="\.\.\/assets\/js\/testnet\.js\?v=[^"]+"><\/script>/);
  const { T } = loadTestnet();
  assert.equal(new URL(T.FAUCET_API).origin, 'https://api.a-network.net');
  assert.equal(T.TESTNET_NODE, 'https://testnet.a-network.net');
  for (const file of PAGES) assert.match(html[file], /<a href="testnet\.html"( aria-current="page")?>Testnet<\/a>/, `${file}: hub link`);
});

test('faucet form: a bad address is refused on the page, a good one is sent and its transaction linked', async () => {
  const { input, button, msg, calls, submit } = loadTestnet({ fetchImpl: async () => reply(202, { status: 'queued', amount_anet: '1', tx_hash: HASH }) });
  await submit('hello');
  assert.equal(calls.length, 0);
  assert.equal(input.attrs['aria-invalid'], 'true');
  assert.equal(msg.className, 'msg bad');
  assert.match(msg.textContent, /ANET and 36 characters/);

  await submit(` anet${'0a'.repeat(18)} `);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.a-network.net/faucet/testnet');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { address: `ANET${'0A'.repeat(18)}` });
  assert.equal(input.value, `ANET${'0A'.repeat(18)}`);
  assert.equal(input.attrs['aria-invalid'], undefined);
  assert.equal(button.disabled, false);
  assert.equal(msg.className, 'msg good');
  assert.equal(msg.textContent, '1 test ANET sent.');
  const link = msg.children.find((c) => c.tag === 'a');
  assert.equal(link.href, `https://testnet.a-network.net/transactions/${HASH}`);
  assert.equal(link.rel, 'noopener noreferrer');
});

test('faucet answers: every refusal has a clear message, with the wait when there is one', async () => {
  const { T } = loadTestnet();
  const cases = [
    [400, { error: 'invalid_address' }, /ANET and 36 characters/],
    [429, { error: 'address_limit', retry_after_seconds: 7200 }, /^This address already claimed its test ANET this year\. Try again in about 2 hours\.$/],
    [429, { error: 'address_limit', retry_after_seconds: 200 * 86400 }, /this year\. Try again in about 200 days\.$/],
    [429, { error: 'ip_limit', retry_after_seconds: 90 }, /a few times today\. Try again in about 2 minutes\.$/],
    [429, { error: 'daily_cap', retry_after_seconds: 3600 }, /^Today's test ANET is all given out\. Try again after 00:00 UTC\.$/],
    [429, { statusCode: 429, error: 'Too Many Requests', message: 'Rate limit exceeded' }, /^Too many requests/],
    [503, { error: 'faucet_empty' }, /empty right now/],
    [404, { error: 'not_available' }, /^The faucet is not open yet\.$/],
    [503, { error: 'node_unavailable' }, /testnet node does not answer/],
    [502, { error: 'node_refused' }, /refused the transfer/],
    [500, null, /not working right now/],
    [202, { tx_hash: '<b>not a hash</b>' }, /not working right now/],
  ];
  for (const [status, body, text] of cases) {
    const result = T.explain(status, body);
    assert.equal(result.ok, false, JSON.stringify(body));
    assert.match(result.text, text);
  }
  const offline = await T.claim(async () => { throw new TypeError('Failed to fetch'); }, `ANET${'1'.repeat(36)}`);
  assert.deepEqual({ ...offline }, { ok: false, text: 'The faucet did not answer. Check your connection and try again.' });
});

test('status line: online only when the node is on anet-testnet-1', async () => {
  const { T } = loadTestnet();
  const el = { textContent: '' };
  await T.showStatus(el, async () => reply(200, { chain_id: 'anet-testnet-1', tip_height: 12345 }));
  assert.equal(el.textContent, 'Online, block 12,345');
  await T.showStatus(el, async () => reply(200, { chain_id: 'anet-private-mainnet-1', tip_height: 50000 }));
  assert.equal(el.textContent, 'Not online yet');
  await T.showStatus(el, async () => { throw new Error('offline'); });
  assert.equal(el.textContent, 'Not online yet');
});
