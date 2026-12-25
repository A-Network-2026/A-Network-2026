// anet-extension popup: Send signs only for the pinned chain id (a node that reports another one blocks it, as in the
// approval window), shows what it will sign on its own confirm screen, and follows an accepted ANET transfer with the
// ANET Core Wallet fee (nonce + 1), paid from spendable ANET.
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
const FEE_WALLET = 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52';

// popup.js booted against a fake page, wallet and node. `head` overrides the answer to GET /sync/head, `account` is
// GET /accounts/:address and `refuse(n)` makes the n-th POST /transactions (from 1) fail.
async function boot({ chainId = PINNED, head, account = { ants_balance: 900000000, spendable_ants: 500000000 }, refuse = () => false, wallet = WALLET } = {}) {
  const els = {};
  const element = (id) => (els[id] ||= {
    id, textContent: '', innerHTML: '', hidden: false, disabled: false, checked: false, value: '', className: '', style: {}, dataset: {}, listeners: {}, children: [],
    addEventListener(type, fn) { this.listeners[type] = fn; }, appendChild(c) { this.children.push(c); }, append(...c) { this.children.push(...c); }, classList: { toggle() {}, add() {}, remove() {} },
  });
  const calls = { fetch: [], signed: [], posted: [] };
  let ready = null;
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const node = async (url, init) => {
    const u = String(url);
    calls.fetch.push({ url: u, method: (init && init.method) || 'GET' });
    if (u.endsWith('/sync/head')) return head ? head() : json({ chain_id: chainId });
    if (u.endsWith('/network/fee')) return json({ active: true, fixed_fee_ants: 25000, fee_routes: [] });
    if (u.includes('/activity')) return json({ next_nonce: 42 });
    if (u.endsWith(`/accounts/${wallet}`)) return json(account);
    if (u.endsWith('/transactions')) {
      const tx = JSON.parse(init.body);
      calls.posted.push(tx);
      return refuse(calls.posted.length) ? json({ error: 'insufficient ANTS balance for transaction and fee' }, 400) : json({ transaction_id: tx.tx_hash });
    }
    return json({});
  };
  const signer = {
    hasVault: () => true,
    isUnlocked: () => false,
    vaultAddress: () => wallet,
    currentAddress: () => wallet,
    isValidAddress: (a) => /^ANET[0-9A-F]{36}$/.test(String(a || '').trim().toUpperCase()),
    signTransfer: (opts) => { calls.signed.push(plain(opts)); return { tx_hash: `hash-${calls.signed.length}`, ...opts }; },
  };
  const ctx = vm.createContext({
    document: {
      getElementById: element, querySelectorAll: () => [], createElement: () => element(`new-${Object.keys(els).length}`),
      addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') ready = fn; },
    },
    fetch: node, console, Promise, setTimeout: () => 0, clearTimeout: () => {}, navigator: {},
    chrome: { runtime: { sendMessage: async () => ({}) }, storage: { local: { get: async () => ({}), set: async () => {} } } },
  });
  ctx.window = ctx;
  ctx.AnetWallet = signer;
  for (const file of ['lib/network-fee.js', 'lib/wallet-fee.js', 'lib/vesting.js', 'lib/user-tokens.js', 'popup.js']) vm.runInContext(read(`anet-extension/${file}`), ctx, { filename: file });
  ready(); // DOMContentLoaded: what the popup does when it opens
  await new Promise((resolve) => setImmediate(resolve));
  // Review (the confirm screen), then Confirm & Send.
  const review = async (amount = '1') => {
    element('send-to').value = PAYEE;
    element('send-amount').value = amount;
    await ctx.doSend();
  };
  const send = async (amount = '1') => {
    await review(amount);
    if (els['sc-rows'] && els['sc-rows'].children.length) await ctx.confirmSend();
  };
  const rows = () => {
    const c = (els['sc-rows'] || { children: [] }).children;
    return Object.fromEntries(c.filter((_, i) => i % 2 === 0).map((dt, i) => [dt.textContent, c[2 * i + 1].textContent]));
  };
  const results = () => (els['sc-info'] || { children: [] }).children.map((line) => line.textContent);
  return { els, calls, review, confirm: () => ctx.confirmSend(), send, rows, results, error: () => els['send-info'].textContent };
}

test('Send shows the transfer, both network fees, the wallet fee and the total, then signs for the pinned chain id', async () => {
  const p = await boot();
  await p.send('1.5');
  assert.deepEqual(p.rows(), {
    Network: 'A Network Layer 1',
    To: PAYEE,
    Amount: '1.5 ANET',
    'Network fee': '0.0005 ANET\n2 transfers',
    'ANET Core Wallet fee': '0.00025 ANET',
    Total: '1.50075 ANET',
  });
  assert.deepEqual(p.calls.signed, [
    { to: PAYEE, amountAnts: 150000000, nonce: 42, feeAnts: 25000, chainId: PINNED },
    { to: FEE_WALLET, amountAnts: 25000, nonce: 43, feeAnts: 25000, chainId: PINNED, payload: { memo: 'ANET Core Wallet fee for hash-1' } },
  ]);
  assert.deepEqual(p.calls.posted.map((tx) => tx.to), [PAYEE, FEE_WALLET], 'the transfer first, then its fee');
  assert.match(p.results()[1], /^ANET Core Wallet fee: 0\.00025 ANET\./);
});

test('a refused transfer pays no wallet fee: nothing else is signed or sent', async () => {
  const p = await boot({ refuse: (n) => n === 1 });
  await p.send();
  assert.equal(p.calls.signed.length, 1);
  assert.deepEqual(p.calls.posted.map((tx) => tx.to), [PAYEE]);
  assert.match(p.els['sc-info'].textContent, /insufficient ANTS balance/);
});

test('Send needs the amount and every fee in spendable ANET: one ANTS short stops it before anything is signed', async () => {
  const p = await boot({ account: { ants_balance: 900000000, locked_ants: 800000000, spendable_ants: 100074999 } });
  await p.send('1');
  assert.match(p.error(), /Not enough spendable ANET\. With fees this send needs 1\.00075 ANET; you have 1\.00074999 ANET\./);
  assert.deepEqual([p.calls.signed, p.calls.posted], [[], []]);
});

test('Confirm reads spendable ANET again: if it dropped since Review, nothing is signed or sent', async () => {
  const account = { ants_balance: 900000000, spendable_ants: 500000000 };
  const p = await boot({ account });
  await p.review('1');
  account.spendable_ants = 100074999; // another transfer was queued meanwhile
  await p.confirm();
  assert.match(p.els['sc-info'].textContent, /no longer covers this send with its fees/);
  assert.deepEqual([p.calls.signed, p.calls.posted], [[], []]);
  assert.equal(p.els['sc-ok'].disabled, false, 'the user can cancel or try again');
});

test('the fee wallet itself pays no wallet fee', async () => {
  const p = await boot({ wallet: FEE_WALLET });
  await p.send('1');
  assert.equal(p.rows().Total, '1.00025 ANET');
  assert.deepEqual(p.calls.posted.map((tx) => tx.to), [PAYEE]);
});

test('a node that reports another chain id blocks Send: nothing is confirmed, signed or broadcast', async () => {
  const p = await boot({ chainId: 'evil-chain-1' });
  await p.send();
  assert.match(p.error(), /reports chain "evil-chain-1", but this wallet only signs for anet-private-mainnet-1/);
  assert.deepEqual(p.rows(), {}, 'the user is not asked to confirm what cannot be signed');
  assert.deepEqual([p.calls.signed, p.calls.posted], [[], []]);
});

test('an unreachable /sync/head is not a mismatch: Send still signs for the pinned chain only', async () => {
  const p = await boot({ head: async () => { throw new Error('offline'); } });
  await p.send();
  assert.equal(p.calls.signed.length, 2);
  assert.ok(p.calls.signed.every((tx) => tx.chainId === PINNED));
});
