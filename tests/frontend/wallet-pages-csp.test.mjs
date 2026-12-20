// dex.html and domains.html hold the web wallet keystore (assets/js/anet-wallet.js). Their CSP must allow
// no inline script and only the hosts their scripts call, and no inline event handler may remain
// (a handler left in the markup would be blocked by the browser and silently break the page).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadModules } from './harness.mjs';

const PAGES = ['dex.html', 'domains.html'];
const cspOf = (html) => /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
const policy = (html) => Object.fromEntries(cspOf(html).split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...sources]) => [name, sources]));
// The page's own scripts (the vendored libraries make no network calls and carry no markup).
const scriptsOf = (html) => [...html.matchAll(/<script src="(assets\/js\/[^"?]+)/g)].map((m) => m[1]).filter((s) => !s.includes('/vendor/'));

test('the wallet pages allow no inline script and name every connect host', () => {
  for (const page of PAGES) {
    const csp = policy(read(page));
    assert.deepEqual(csp['script-src'], ["'self'"], `${page}: script-src`);
    assert.ok(csp['connect-src'].length >= 2, `${page}: connect-src is not empty`);
    for (const source of csp['connect-src']) {
      assert.ok(source === "'self'" || /^https:\/\/[a-z0-9][a-z0-9.-]*$/.test(source), `${page}: connect-src "${source}" must be 'self' or an explicit https host`);
    }
  }
});

test('the wallet pages and the markup their scripts render carry no inline script or event handler attribute', () => {
  for (const page of PAGES) {
    const html = read(page);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/i, `${page}: inline <script>`);
    assert.doesNotMatch(html, /<[a-z][^>]*\son[a-z]+\s*=/i, `${page}: on* attribute`);
    assert.doesNotMatch(html, /javascript:/i, `${page}: javascript: URL`);
    const scripts = scriptsOf(html);
    assert.ok(scripts.length >= 4, `${page}: scripts found`);
    for (const script of scripts) {
      const source = read(script);
      assert.doesNotMatch(source, /\son[a-z]+=["']/, `${script}: renders an on* attribute`);
      assert.doesNotMatch(source, /javascript:/i, `${script}: javascript: URL`);
    }
  }
});

test('connect-src lists every host the page scripts call', () => {
  const rpc = loadModules({ solana: false, dex: false }).AnetRpc;
  const relayAndFallbacks = [rpc.PROXY, ...Object.values(rpc.ENDPOINTS).flat(), ...Object.values(rpc.LOG_ENDPOINTS).flat()];
  for (const page of PAGES) {
    const html = read(page);
    const allowed = new Set(policy(html)['connect-src']);
    const called = new Set(page === 'dex.html' ? relayAndFallbacks.map((url) => new URL(url).origin) : []);
    // domains.js reads the node only (AnetAuth.networkFee); it never uses AnetAuth.api() on api.a-network.net.
    for (const script of scriptsOf(html).filter((s) => !(page === 'domains.html' && s.endsWith('anet-auth.js')))) {
      const source = read(script);
      for (const m of source.matchAll(/fetch\(\s*[`'"](https:\/\/[^/`'"$?#]+)/g)) called.add(m[1]);
      for (const m of source.matchAll(/\b(?:const|let|var)\s+[A-Za-z0-9_]*(?:API|NODE|L1|JUP|PROXY|RPC)[A-Za-z0-9_]*\s*=\s*['"`](https:\/\/[^/'"`]+)/g)) called.add(m[1]);
      for (const list of source.matchAll(/\b[A-Z_]*RPCS\s*=\s*\[([^\]]*)\]/g)) for (const m of list[1].matchAll(/['"](https:\/\/[^/'"]+)/g)) called.add(m[1]);
    }
    assert.ok(called.size >= (page === 'dex.html' ? 15 : 1), `${page}: hosts found (${called.size})`);
    for (const host of called) assert.ok(allowed.has(host), `${page} calls ${host}, which connect-src does not list`);
  }
});

// dex.js with the page's real CSP in place and the click listener captured.
function bootDex({ csp = cspOf(read('dex.html')), stored } = {}) {
  const listeners = [];
  const ctx = loadModules({ solana: false, rpc: false, dex: false, wallet: true });
  ctx.sessionStorage = ctx.localStorage;
  ctx.document.addEventListener = (type, fn, capture) => listeners.push({ type, fn, capture });
  ctx.document.querySelector = (selector) => (selector.includes('Content-Security-Policy') ? { content: csp } : null);
  if (stored) ctx.localStorage.setItem('anet:dexRpcNode', stored);
  vm.runInContext(read('assets/js/anet-auth.js'), ctx, { filename: 'anet-auth.js' });
  vm.runInContext(read('assets/js/dex.js'), ctx, { filename: 'dex.js' });
  return { ctx, listeners };
}

test('every data-click in dex.html and in the markup dex.js renders names a CLICK_ACTIONS entry', () => {
  const { ctx } = bootDex();
  const actions = new Set(vm.runInContext('Object.keys(CLICK_ACTIONS)', ctx));
  const used = new Set([...read('dex.html').matchAll(/data-click="([A-Za-z]+)"/g), ...read('assets/js/dex.js').matchAll(/data-click="([A-Za-z]+)"/g)].map((m) => m[1]));
  assert.ok(used.size >= 40, `data-click names found (${used.size})`);
  for (const name of used) assert.ok(actions.has(name), `data-click="${name}" has no CLICK_ACTIONS entry`);
});

test('the delegated click listener runs only registered, enabled actions with their typed arguments', () => {
  const { ctx, listeners } = bootDex();
  const capture = listeners.filter((l) => l.type === 'click' && l.capture === true);
  assert.equal(capture.length, 1, 'one capture-phase click listener, so it runs before listeners bound to the same element');
  const calls = [];
  for (const name of ['setTab', 'selectPool', 'setSlippage', 'selectBridgeChain', 'selectToken', 'refreshPools', 'refreshMarketActivity']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  const click = (data, extra) => {
    const el = { dataset: data, tagName: 'BUTTON', disabled: false, ...extra };
    const event = { target: { closest: (selector) => (selector === '[data-click]' ? el : null) }, preventDefault() { this.prevented = true; } };
    capture[0].fn(event);
    return event;
  };
  click({ click: 'setTab', arg: 'bridge' });
  click({ click: 'setSlippage', arg: '0.5' });
  click({ click: 'selectToken', side: 'from', sym: 'USDT' });
  click({ click: 'openBridgeChain', arg: '56' });
  click({ click: 'tradePool', arg: 'ABC' });
  click({ click: 'refreshMarkets' });
  assert.deepEqual(calls, [
    ['setTab', 'bridge'], ['setSlippage', 0.5], ['selectToken', 'from', 'USDT'], ['setTab', 'bridge'], ['selectBridgeChain', 56],
    ['setTab', 'swap'], ['selectPool', 'ABC'], ['refreshPools'], ['refreshMarketActivity'],
  ]);

  calls.length = 0;
  click({ click: 'setTab', arg: 'swap' }, { disabled: true });
  click({ click: 'constructor' });
  click({ click: 'toString' });
  click({ click: 'noSuchAction' });
  assert.deepEqual(calls, [], 'disabled controls and unregistered names do nothing');
  assert.equal(click({ click: 'setTab', arg: 'bridge' }, { tagName: 'A' }).prevented, true, 'an anchor does not follow its href="#"');
  assert.equal(calls.length, 1);
});

test('a stored custom node is used only when the page CSP lists its origin', () => {
  const official = 'https://explorer.a-network.net';
  const fresh = bootDex().ctx;
  fresh.setCustomRpc('https://evil.example');
  assert.equal(fresh.localStorage.getItem('anet:dexRpcNode'), null, 'an unlisted node typed into the Advanced box is refused, nothing is stored');
  const unlisted = bootDex({ stored: 'https://evil.example' }).ctx;
  assert.equal(vm.runInContext('CHAIN_API', unlisted), official, 'a planted or stale override is ignored');
  assert.equal(vm.runInContext('USING_CUSTOM_NODE', unlisted), false);

  const csp = cspOf(read('dex.html')).replace('connect-src', 'connect-src https://node.example');
  const listed = bootDex({ csp, stored: 'https://node.example/' }).ctx;
  assert.equal(vm.runInContext('CHAIN_API', listed), 'https://node.example', 'a listed node still works');
  const refused = bootDex({ stored: 'https://node.example' }).ctx;
  assert.equal(vm.runInContext('CHAIN_API', refused), official, 'the same node is refused when the CSP does not list it');
});
