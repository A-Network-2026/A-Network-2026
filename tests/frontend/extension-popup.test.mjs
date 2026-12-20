// anet-extension popup: Send signs only for the pinned chain id. A node that reports another one blocks it
// (as in the approval window); the popup used to adopt whatever GET /sync/head answered.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));

const WALLET = 'ANET' + 'AB12'.repeat(9);
const PAYEE = 'ANET' + 'CD34'.repeat(9);
const PINNED = 'anet-private-mainnet-1';

// popup.js booted against a fake page, wallet and node. `head` overrides the answer to GET /sync/head.
async function boot({ chainId = PINNED, head } = {}) {
  const els = {};
  const element = (id) => (els[id] ||= {
    id, textContent: '', innerHTML: '', hidden: false, disabled: false, checked: false, value: '', className: '', style: {}, dataset: {}, listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; }, appendChild() {}, append() {}, classList: { toggle() {}, add() {}, remove() {} },
  });
  const calls = { fetch: [], signed: [], confirms: [] };
  let ready = null;
  const json = (body) => ({ ok: true, json: async () => body });
  const node = async (url, init) => {
    const u = String(url);
    calls.fetch.push({ url: u, method: (init && init.method) || 'GET' });
    if (u.endsWith('/sync/head')) return head ? head() : json({ chain_id: chainId });
    if (u.endsWith('/network/fee')) return json({ active: true, fixed_fee_ants: 25000, fee_routes: [] });
    if (u.includes('/activity')) return json({ next_nonce: 42 });
    if (u.endsWith('/transactions')) return json({ transaction_id: 'tx-1' });
    return json({});
  };
  const wallet = {
    hasVault: () => true,
    isUnlocked: () => false,
    vaultAddress: () => WALLET,
    currentAddress: () => WALLET,
    isValidAddress: (a) => /^ANET[0-9A-F]{36}$/.test(String(a || '').trim().toUpperCase()),
    signTransfer: (opts) => { calls.signed.push(plain(opts)); return { tx_hash: 'hash-1', ...opts }; },
  };
  const ctx = vm.createContext({
    document: { getElementById: element, querySelectorAll: () => [], createElement: () => ({}), addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') ready = fn; } },
    fetch: node, console, Promise, setTimeout: () => 0, clearTimeout: () => {}, navigator: {},
    confirm: (text) => { calls.confirms.push(text); return true; },
    chrome: { runtime: { sendMessage: async () => ({}) }, storage: { local: { get: async () => ({}), set: async () => {} } } },
  });
  ctx.window = ctx;
  ctx.AnetWallet = wallet;
  for (const file of ['lib/network-fee.js', 'lib/vesting.js', 'popup.js']) vm.runInContext(read(`anet-extension/${file}`), ctx, { filename: file });
  ready(); // DOMContentLoaded: what the popup does when it opens
  await new Promise((resolve) => setImmediate(resolve));
  const send = async () => {
    element('send-to').value = PAYEE;
    element('send-amount').value = '1';
    await ctx.doSend();
  };
  const posted = () => calls.fetch.filter((c) => c.url.endsWith('/transactions')).length;
  return { els, calls, send, posted, toast: () => els.toast.textContent };
}

test('Send signs for the pinned chain id and says so in the confirmation', async () => {
  const p = await boot();
  await p.send();
  assert.deepEqual(p.calls.signed, [{ to: PAYEE, amountAnts: 100000000, nonce: 42, feeAnts: 25000, chainId: PINNED }]);
  assert.equal(p.posted(), 1);
  assert.match(p.calls.confirms[0], /Network: A Network Layer 1 \(anet-private-mainnet-1\)/);
});

test('a node that reports another chain id blocks Send: nothing is confirmed, signed or broadcast', async () => {
  const p = await boot({ chainId: 'evil-chain-1' });
  await p.send();
  assert.match(p.toast(), /reports chain "evil-chain-1", but this wallet only signs for anet-private-mainnet-1/);
  assert.equal(p.calls.confirms.length, 0, 'the user is not asked to confirm what cannot be signed');
  assert.equal(p.calls.signed.length, 0);
  assert.equal(p.posted(), 0);
});

test('an unreachable /sync/head is not a mismatch: Send still signs for the pinned chain only', async () => {
  const p = await boot({ head: async () => { throw new Error('offline'); } });
  await p.send();
  assert.equal(p.calls.signed.length, 1);
  assert.equal(p.calls.signed[0].chainId, PINNED);
});
