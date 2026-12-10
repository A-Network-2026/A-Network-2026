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
  const worker = vm.createContext({ chrome, console, URL, fetch });
  worker.importScripts = (...files) => files.forEach((f) => vm.runInContext(read('anet-extension/' + f), worker));
  vm.runInContext(read('anet-extension/background.js'), worker);
  return on;
}

test('a signature approved after a worker restart is delivered to the requesting tab', async () => {
  const session = {}, sent = [];
  const local = { walletAddress: 'ANET' + 'A'.repeat(36), connectedSites: { 'https://a-network.net': true } };
  const before = bootWorker(session, local, sent);

  let onPageMessage = null;
  const port = {
    name: 'anet-page',
    sender: { tab: { id: 7 }, frameId: 0 },
    onMessage: { addListener: (f) => { onPageMessage = f; } },
    onDisconnect: { addListener: () => {} },
    postMessage: () => { throw new Error('Attempting to use a disconnected port object'); },
  };
  before.connect[0](port);
  onPageMessage({ id: 'page-1', method: 'signAction', params: { actionType: 'cnft_buy', payload: {} }, origin: 'https://a-network.net' });
  for (let i = 0; i < 100 && !Object.keys(session).length; i++) await new Promise((r) => setTimeout(r, 2));
  const reqId = Object.keys(session)[0].replace(/^pending_/, '');

  const after = bootWorker(session, local, sent); // restarted worker: no ports, empty `pending`
  await new Promise((resolve) => after.message[0]({ type: 'APPROVE', reqId, result: { signature: 'sig' } }, {}, resolve));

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
    let send = null;
    on.connect[0]({
      name: 'anet-page',
      onMessage: { addListener: (f) => { send = f; } },
      onDisconnect: { addListener: () => {} },
      postMessage: (m) => resolve(JSON.parse(JSON.stringify(m.result))),
    });
    send({ id: 'page-2', method: 'getBalance', origin: 'https://a-network.net' });
  });

  assert.deepEqual(await getBalance(), { address, ants: 50 * ANTS, anet: 50, assets: {} }, 'unchanged before AIP-2');
  Object.assign(account, { locked_ants: 30 * ANTS, unlocked_ants: 20 * ANTS, spendable_ants: 19 * ANTS, unlocks: [{ unlock_ms: Date.UTC(2027, 5, 19), ants: 30 * ANTS }] });
  assert.deepEqual(await getBalance(), { address, ants: 19 * ANTS, anet: 19, assets: {}, locked_ants: 30 * ANTS });
});
