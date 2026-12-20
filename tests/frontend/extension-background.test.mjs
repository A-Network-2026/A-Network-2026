// anet-extension: an approval still reaches the page that asked for it after Chrome
// restarts the service worker (Chrome stops idle workers after ~30 s, losing the
// in-memory ports while the approval window is still open).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function storageArea(store) {
  return {
    get: async (k) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, store[x]])),
    set: async (o) => { Object.assign(store, o); },
    remove: async (k) => { delete store[k]; },
  };
}

function bootWorker(session, local, sent, fetch) {
  const on = { connect: [], message: [] };
  const chrome = {
    runtime: {
      onConnect: { addListener: (f) => on.connect.push(f) },
      onMessage: { addListener: (f) => on.message.push(f) },
      getURL: (p) => 'chrome-extension://anet/' + p,
    },
    storage: { session: storageArea(session), local: storageArea(local) },
    windows: { create: () => {} },
    tabs: { sendMessage: async (tabId, msg, opts) => { sent.push({ tabId, msg, opts }); } },
  };
  const worker = vm.createContext({ chrome, console, URL, fetch, crypto: globalThis.crypto });
  worker.importScripts = (...files) => files.forEach((f) => vm.runInContext(read('anet-extension/' + f), worker));
  vm.runInContext(read('anet-extension/background.js'), worker);
  on.worker = worker;
  return on;
}

const ADDRESS = 'ANET' + 'A'.repeat(36);
const approvalWindow = (reqId) => ({ url: `chrome-extension://anet/approve.html?req=${reqId}` });
const waitFor = async (condition) => { for (let i = 0; i < 100 && !condition(); i++) await new Promise((r) => setTimeout(r, 2)); };
// A content-script port from `sender`; resolves with the first message the worker posts back, or hands over the request id.
function openPort(on, sender, onPost = () => {}) {
  let send = null;
  on.connect[0]({ name: 'anet-page', sender, onMessage: { addListener: (f) => { send = f; } }, onDisconnect: { addListener: () => {} }, postMessage: onPost });
  return (msg) => send(msg);
}

test('a signature approved after a worker restart is delivered to the requesting tab', async () => {
  const session = {}, sent = [];
  const local = { walletAddress: 'ANET' + 'A'.repeat(36), connectedSites: { 'https://a-network.net': true } };
  const before = bootWorker(session, local, sent);

  let onPageMessage = null;
  const port = {
    name: 'anet-page',
    sender: { tab: { id: 7 }, frameId: 0, origin: 'https://a-network.net' },
    onMessage: { addListener: (f) => { onPageMessage = f; } },
    onDisconnect: { addListener: () => {} },
    postMessage: () => { throw new Error('Attempting to use a disconnected port object'); },
  };
  before.connect[0](port);
  onPageMessage({ id: 'page-1', method: 'signAction', params: { actionType: 'cnft_buy', payload: {} } });
  for (let i = 0; i < 100 && !Object.keys(session).length; i++) await new Promise((r) => setTimeout(r, 2));
  const reqId = Object.keys(session)[0].replace(/^pending_/, '');

  const after = bootWorker(session, local, sent); // restarted worker: no ports, empty `pending`
  await new Promise((resolve) => after.message[0]({ type: 'APPROVE', reqId, result: { signature: 'sig' } }, approvalWindow(reqId), resolve));

  assert.equal(sent.length, 1);
  assert.equal(sent[0].tabId, 7);
  assert.equal(sent[0].opts.frameId, 0);
  assert.deepEqual({ ...sent[0].msg, result: { ...sent[0].msg.result } },
    { type: 'response', id: 'page-1', origin: 'https://a-network.net', result: { signature: 'sig' } });
  assert.equal(Object.keys(session).length, 0, 'the request is cleared once answered');
});

test('the content script forwards a tab reply only to the site that made the request', () => {
  const posted = [];
  let onExtensionMessage = null;
  const window = { addEventListener: () => {}, postMessage: (d) => posted.push(d) };
  const chrome = {
    runtime: {
      getURL: (p) => p,
      onMessage: { addListener: (f) => { onExtensionMessage = f; } },
      connect: () => { throw new Error('not used'); },
    },
  };
  vm.runInNewContext(read('anet-extension/content.js'), { window, chrome, location: { origin: 'https://a-network.net' }, document: {} });

  onExtensionMessage({ type: 'response', id: 'page-1', origin: 'https://other.example', result: { signature: 'sig' } });
  assert.equal(posted.length, 0, 'a page that navigated to another site must not receive the signature');
  onExtensionMessage({ type: 'response', id: 'page-1', origin: 'https://a-network.net', result: { signature: 'sig' } });
  assert.equal(posted.length, 1);
  assert.equal(posted[0].id, 'page-1');
});

test('getBalance reports the spendable ANET as ants, and locked_ants once AIP-2 is active', async () => {
  const ANTS = 100_000_000;
  const address = 'ANET' + 'A'.repeat(36);
  const account = { address, ants_balance: 50 * ANTS, asset_balances: {} };
  const fetch = async (url) => ({ ok: true, json: async () => (String(url).endsWith('/tokens/anrc20') ? [] : account) });
  const on = bootWorker({}, { walletAddress: address, connectedSites: { 'https://a-network.net': true } }, [], fetch);
  const getBalance = () => new Promise((resolve) => {
    openPort(on, { origin: 'https://a-network.net' }, (m) => resolve(JSON.parse(JSON.stringify(m.result))))({ id: 'page-2', method: 'getBalance' });
  });

  assert.deepEqual(await getBalance(), { address, ants: 50 * ANTS, anet: 50, assets: {} }, 'unchanged before AIP-2');
  Object.assign(account, { locked_ants: 30 * ANTS, unlocked_ants: 20 * ANTS, spendable_ants: 19 * ANTS, unlocks: [{ unlock_ms: Date.UTC(2027, 5, 19), ants: 30 * ANTS }] });
  assert.deepEqual(await getBalance(), { address, ants: 19 * ANTS, anet: 19, assets: {}, locked_ants: 30 * ANTS });
});

test('the page origin is the port sender\'s, never the one claimed in the message body', async () => {
  const session = {};
  const on = bootWorker(session, { walletAddress: ADDRESS, connectedSites: { 'https://a-network.net': true } }, []);
  const ask = (sender, msg) => new Promise((resolve) => openPort(on, sender, resolve)(msg));

  assert.equal((await ask({ origin: 'https://a-network.net' }, { id: 1, method: 'getAddress' })).result, ADDRESS);
  const forged = { origin: 'https://a-network.net' }; // what a compromised page side of the port could claim
  assert.equal((await ask({ origin: 'https://evil.example' }, { id: 2, method: 'getAddress', ...forged })).result, null, 'not connected: no address');
  assert.match((await ask({ origin: 'https://evil.example' }, { id: 3, method: 'signAction', params: {}, ...forged })).error, /Not connected/);
  assert.equal((await ask({ url: 'https://a-network.net/dex.html?x=1' }, { id: 4, method: 'getAddress' })).result, ADDRESS, 'without sender.origin the sender URL is used');
  assert.match((await ask({}, { id: 5, method: 'getAddress', ...forged })).error, /Unknown page origin/);
  assert.match((await ask({ origin: 'null' }, { id: 6, method: 'getAddress', ...forged })).error, /Unknown page origin/, 'an opaque origin is refused');

  openPort(on, { origin: 'https://evil.example', tab: { id: 9 } })({ id: 7, method: 'connect', ...forged });
  await waitFor(() => Object.keys(session).length);
  assert.equal(Object.values(session)[0].origin, 'https://evil.example', 'the approval window names the real origin');
});

test('GET_PENDING, APPROVE and REJECT are accepted only from the extension\'s own approve.html', async () => {
  const session = {}, sent = [], got = [];
  const on = bootWorker(session, { walletAddress: ADDRESS, connectedSites: { 'https://a-network.net': true } }, sent);
  openPort(on, { origin: 'https://a-network.net', tab: { id: 7 }, frameId: 0 }, (m) => got.push(m))({ id: 'page-1', method: 'signAction', params: { actionType: 'cnft_buy', payload: {} } });
  await waitFor(() => Object.keys(session).length);
  const reqId = Object.keys(session)[0].replace(/^pending_/, '');
  const send = (msg, sender) => new Promise((resolve) => on.message[0](msg, sender, resolve));

  const others = [
    { url: 'https://a-network.net/dex.html', tab: { id: 7 } }, // a content script, as a compromised page side would be
    { url: 'chrome-extension://anet/popup.html' },
    { url: 'https://evil.example/chrome-extension://anet/approve.html' },
    { url: 'chrome-extension://anet/approve.html.evil' },
    { url: 'chrome-extension://anet/approve.html/x' },
    {},
  ];
  for (const sender of others) {
    for (const type of ['GET_PENDING', 'APPROVE', 'REJECT']) {
      assert.equal((await send({ type, reqId, result: { signature: 'forged' } }, sender)).ok, false, `${type} from ${sender.url}`);
    }
  }
  const responses = () => got.filter((m) => m.type === 'response');
  assert.equal(responses().length + sent.length, 0, 'nothing reaches the page');
  assert.equal(Object.keys(session).length, 1, 'the request is still pending');

  assert.equal((await send({ type: 'WALLET_CHANGED' }, { url: 'chrome-extension://anet/popup.html' })).ok, true, 'the popup keeps its own message');
  assert.equal((await send({ type: 'GET_PENDING', reqId }, approvalWindow(reqId))).method, 'signAction');
  await send({ type: 'APPROVE', reqId, result: { signature: 'sig' } }, approvalWindow(reqId));
  assert.equal(responses().length, 1);
  assert.equal(responses()[0].result.signature, 'sig');
  assert.equal(Object.keys(session).length, 0);
});

test('request ids are random UUIDs, not Math.random', async () => {
  const session = {};
  const on = bootWorker(session, { walletAddress: ADDRESS, connectedSites: { 'https://a-network.net': true } }, []);
  vm.runInContext('Math.random = () => { throw new Error("Math.random must not make request ids"); }', on.worker);
  const ask = openPort(on, { origin: 'https://a-network.net', tab: { id: 7 } });
  ask({ id: 'a', method: 'signAction', params: { actionType: 'dex_swap', payload: {} } });
  ask({ id: 'b', method: 'signAction', params: { actionType: 'dex_swap', payload: {} } });
  await waitFor(() => Object.keys(session).length === 2);
  const keys = Object.keys(session);
  assert.equal(keys.length, 2);
  for (const key of keys) assert.match(key, /^pending_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('WALLET_CHANGED tells only the connected sites, never a page that merely made a request', async () => {
  const local = { walletAddress: ADDRESS, connectedSites: { 'https://a-network.net': true } };
  const on = bootWorker({}, local, []);
  const heard = { approved: [], stranger: [] };
  const approved = openPort(on, { origin: 'https://a-network.net' }, (m) => heard.approved.push(m));
  const stranger = openPort(on, { origin: 'https://evil.example' }, (m) => heard.stranger.push(m));
  approved({ id: 1, method: 'getAddress' });
  stranger({ id: 2, method: 'getAddress' });
  await waitFor(() => heard.approved.length && heard.stranger.length); // both made a request
  const walletChanged = () => new Promise((resolve) => on.message[0]({ type: 'WALLET_CHANGED' }, { url: 'chrome-extension://anet/popup.html' }, resolve));
  const accounts = (list) => list.filter((m) => m.type === 'event' && m.event === 'accountsChanged').map((m) => Array.from(m.payload));

  await walletChanged();
  assert.deepEqual(accounts(heard.approved), [[ADDRESS]]);
  assert.deepEqual(accounts(heard.stranger), [], 'a page that was never connected is not told the address');

  local.walletAddress = ''; // the wallet was removed in the popup
  await walletChanged();
  assert.deepEqual(accounts(heard.approved), [[ADDRESS], []], 'a connected site hears that the account is gone');
  assert.deepEqual(accounts(heard.stranger), []);
});

test('an action type that is not lowercase snake_case is refused before any approval window opens', async () => {
  const session = {};
  const on = bootWorker(session, { walletAddress: ADDRESS, connectedSites: { 'https://a-network.net': true } }, []);
  const port = { origin: 'https://a-network.net', tab: { id: 7 } };
  const ask = (message) => new Promise((resolve) => openPort(on, port, resolve)({ id: 'a', method: 'signAction', ...message }));

  // '|' joins the fields of the signed message, so a type carrying one would shift them.
  const bad = ['dex_swap|ANETVICTIM|1|2|anet-private-mainnet-1|{}', 'DEX_SWAP', 'dex-swap', 'dex swap', 'dex_swap\n', '', 'a'.repeat(49), ['dex_swap'], 5, null, undefined];
  for (const actionType of bad) {
    assert.match((await ask({ params: { actionType, payload: {} } })).error, /Invalid action type/, JSON.stringify(actionType));
  }
  assert.match((await ask({})).error, /Invalid action type/, 'no params at all');
  assert.equal(Object.keys(session).length, 0, 'no approval window for any of them');

  for (const actionType of ['dex_swap', 'anet_auth_wallet_proof', 'nft_identity_claim', '0', 'a'.repeat(48)]) {
    const before = Object.keys(session).length;
    openPort(on, port)({ id: 'g', method: 'signAction', params: { actionType, payload: {} } });
    await waitFor(() => Object.keys(session).length > before);
    assert.equal(Object.keys(session).length, before + 1, `${actionType} opens an approval`);
  }
});
