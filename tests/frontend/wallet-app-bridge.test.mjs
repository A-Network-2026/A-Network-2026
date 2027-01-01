// ANET Core Wallet app (anet-wallet-app/web/bridge.js): the extension's wallet page gets the app's stored data
// before any wallet script runs, every change is saved back in the app (the session only in memory), an expired
// session locks when the app returns, and only Layer 1 POSTs go through the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BRIDGE = fs.readFileSync(path.join(ROOT, 'anet-wallet-app/web/bridge.js'), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));
const tick = () => new Promise((resolve) => setImmediate(resolve));
const L1 = 'https://explorer.a-network.net';

async function boot({ local = {}, ls = {} } = {}) {
  const native = [];
  const loaded = [];
  const events = [];
  const web = [];
  const confirms = [];
  const forget = { textContent: 'Remove wallet from this browser' };
  const privacy = { href: 'https://a-network.net/privacy.html' };
  const body = { textContent: '', appendChild: (s) => { loaded.push(s.src); setImmediate(() => s.onload()); } };
  const answers = { init: { version: '1.5.0', local, ls }, save: true, post: { status: 200, body: '{"transaction_id":"tx-1"}' } };
  const ctx = vm.createContext({ console, setTimeout, setImmediate, Response, Event });
  ctx.window = ctx;
  ctx.AnetNative = {
    postMessage: (raw) => {
      const m = JSON.parse(raw);
      native.push(m);
      setImmediate(() => ctx.__anetBridge.resolve(m.id, true, answers[m.op]));
    },
  };
  ctx.document = {
    hidden: false,
    body,
    getElementById: (id) => (id === 'forget-btn' ? forget : null),
    querySelector: (sel) => (sel === 'a[href="https://a-network.net/privacy.html"]' ? privacy : null),
    createElement: () => ({}),
    addEventListener: () => {},
    dispatchEvent: (e) => { events.push(e.type); },
  };
  ctx.navigator = { clipboard: { writeText: async () => {} } };
  ctx.fetch = async (url, init) => { web.push({ url: String(url), method: (init && init.method) || 'GET' }); return new Response('{}'); };
  ctx.confirm = (message) => { confirms.push(message); return true; };
  ctx.__ANET_SCRIPTS = ['lib/theme.js', 'lib/anet-wallet.js', 'popup.js'];
  vm.runInContext(BRIDGE, ctx, { filename: 'bridge.js' });
  for (let i = 0; i < 100 && !events.includes('DOMContentLoaded'); i++) await tick();
  assert.equal(body.textContent, '', 'the wallet started');
  const saves = () => native.filter((m) => m.op === 'save').map((m) => m.args);
  return { ctx, native, loaded, events, web, confirms, forget, privacy, saves };
}

test('the wallet scripts run in order only after the app has handed over the stored data', async () => {
  const app = await boot({ local: { 'acw:net': 'bsc' }, ls: { 'acw:vault': 'encrypted' } });
  assert.equal(app.native[0].op, 'init');
  assert.deepEqual(app.loaded, ['lib/theme.js', 'lib/anet-wallet.js', 'popup.js']);
  assert.deepEqual(app.events, ['DOMContentLoaded']);
  assert.equal(app.ctx.localStorage.getItem('acw:vault'), 'encrypted');
  assert.equal(app.ctx.localStorage.getItem('missing'), null);
  assert.deepEqual(plain(await app.ctx.chrome.storage.local.get({ 'acw:net': 'anet', 'acw:autolock': 15 })), { 'acw:net': 'bsc', 'acw:autolock': 15 });
  assert.equal(app.ctx.chrome.runtime.getManifest().version, '1.5.0');
});

test('every change is saved in the app, and the unlocked session stays in memory', async () => {
  const app = await boot({ ls: { 'acw:vault': 'encrypted' } });
  const changes = [];
  app.ctx.chrome.storage.onChanged.addListener((c, area) => changes.push(plain({ c, area })));

  app.ctx.localStorage.setItem('acw:theme', 'dark');
  await app.ctx.chrome.storage.local.set({ 'acw:net': 'eth' });
  await app.ctx.chrome.storage.session.set({ 'acw:session': { until: Date.now() + 60000 } });
  await tick();

  assert.deepEqual(app.saves(), [
    { key: 'ls', value: { 'acw:vault': 'encrypted', 'acw:theme': 'dark' } },
    { key: 'local', value: { 'acw:net': 'eth' } },
  ]);
  assert.deepEqual(changes.map((x) => x.area), ['local', 'session']);
  assert.deepEqual(changes[0].c, { 'acw:net': { newValue: 'eth' } });
});

test('an expired session is locked when the app comes back, a live one is kept', async () => {
  const app = await boot();
  const { session } = app.ctx.chrome.storage;
  await session.set({ 'acw:session': { until: Date.now() + 60000 } });
  app.ctx.__anetBridge.resumed();
  assert.ok((await session.get('acw:session'))['acw:session']);

  await session.set({ 'acw:session': { until: Date.now() - 1 } });
  app.ctx.__anetBridge.resumed();
  await tick();
  assert.deepEqual(plain(await session.get('acw:session')), {});
});

test('Layer 1 POSTs go through the app; reads and other chains stay in the WebView', async () => {
  const app = await boot();
  const res = await app.ctx.fetch(`${L1}/transactions`, { method: 'POST', body: '{"tx_hash":"h"}' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).transaction_id, 'tx-1');
  assert.deepEqual(app.native.at(-1), { id: app.native.at(-1).id, op: 'post', args: { url: `${L1}/transactions`, body: '{"tx_hash":"h"}' } });

  await app.ctx.fetch(`${L1}/sync/head`);
  await app.ctx.fetch('https://bsc-dataseed.bnbchain.org/', { method: 'POST', body: '{}' });
  assert.deepEqual(app.web, [{ url: `${L1}/sync/head`, method: 'GET' }, { url: 'https://bsc-dataseed.bnbchain.org/', method: 'POST' }]);

  // The testnet's node too (test networks shown); a look-alike host stays in the WebView.
  await app.ctx.fetch('https://testnet.a-network.net/dex/swap/execute', { method: 'POST', body: '{}' });
  assert.equal(app.native.at(-1).args.url, 'https://testnet.a-network.net/dex/swap/execute');
  await app.ctx.fetch('https://testnet.a-network.net.evil.example/transactions', { method: 'POST', body: '{}' });
  assert.equal(app.web.at(-1).url, 'https://testnet.a-network.net.evil.example/transactions');

  // The RPC relay (other networks, history) and the testnet faucet answer only A Network origins: through the app.
  await app.ctx.fetch('https://rpc.a-network.net/rpc/8453', { method: 'POST', body: '{}' });
  assert.equal(app.native.at(-1).args.url, 'https://rpc.a-network.net/rpc/8453');
  await app.ctx.fetch('https://api.a-network.net/faucet/testnet', { method: 'POST', body: '{"address":"ANET"}' });
  assert.equal(app.native.at(-1).args.url, 'https://api.a-network.net/faucet/testnet');
  await app.ctx.fetch('https://api.a-network.net/auth/login', { method: 'POST', body: '{}' });
  assert.equal(app.web.at(-1).url, 'https://api.a-network.net/auth/login');
});

test('P2P market writes go through the app with the P2P wallet session; its reads stay in the WebView', async () => {
  const app = await boot();
  const token = 'Bearer p2pw_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
  await app.ctx.fetch('https://api.a-network.net/p2p/offers', { method: 'POST', headers: { Authorization: token, 'content-type': 'application/json' }, body: '{"amount_ants":"100000000"}' });
  assert.deepEqual(app.native.at(-1).args, { url: 'https://api.a-network.net/p2p/offers', body: '{"amount_ants":"100000000"}', authorization: token });
  await app.ctx.fetch('https://api.a-network.net/p2p/wallet/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"auth":{}}' });
  assert.deepEqual(app.native.at(-1).args, { url: 'https://api.a-network.net/p2p/wallet/session', body: '{"auth":{}}' }, 'no token before sign-in');
  // The token never goes to another address through the app (the app refuses one too: bridge_policy.dart).
  await app.ctx.fetch(`${L1}/htlc/claim`, { method: 'POST', headers: new Headers({ authorization: token }), body: '{}' });
  assert.deepEqual(app.native.at(-1).args, { url: `${L1}/htlc/claim`, body: '{}' });
  // The Testnet's API too (test tokens, its own sessions); a look-alike path gets nothing.
  await app.ctx.fetch('https://api.a-network.net/p2p-testnet/offers', { method: 'POST', headers: { authorization: token }, body: '{}' });
  assert.deepEqual(app.native.at(-1).args, { url: 'https://api.a-network.net/p2p-testnet/offers', body: '{}', authorization: token });
  await app.ctx.fetch('https://api.a-network.net/p2p-testnet/faucet', { method: 'POST', body: '{"evm_address":"0x1"}' });
  assert.deepEqual(app.native.at(-1).args, { url: 'https://api.a-network.net/p2p-testnet/faucet', body: '{"evm_address":"0x1"}' });
  await app.ctx.fetch('https://api.a-network.net/p2p-testnetx/offers', { method: 'POST', headers: { authorization: token }, body: '{}' });
  assert.equal(app.web.at(-1).url, 'https://api.a-network.net/p2p-testnetx/offers');
  const posts = app.native.filter((m) => m.op === 'post').length;
  await app.ctx.fetch('https://api.a-network.net/p2p/trades/mine', { headers: { authorization: token } });
  assert.deepEqual(app.web.at(-1), { url: 'https://api.a-network.net/p2p/trades/mine', method: 'GET' });
  assert.equal(app.native.filter((m) => m.op === 'post').length, posts);
});

test('the page speaks of this device, not a browser, and links the app privacy policy', async () => {
  const app = await boot();
  assert.equal(app.forget.textContent, 'Remove wallet from this device');
  assert.equal(app.privacy.href, 'https://a-network.net/wallet-extension-privacy.html#app');
  app.ctx.confirm('Remove this wallet from this browser? Make sure you have your recovery phrase or key backed up.');
  assert.match(app.confirms[0], /^Remove this wallet from this device\?/);
});
