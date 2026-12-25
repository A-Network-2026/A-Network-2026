// anet-extension approval window (audit B-10): a transfer is signed exactly as shown (nonce, payload,
// sign-only or send), only for the pinned chain, and never with a nonce below the account's next one.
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
const request = (params, method = 'signTransfer') => ({ method, params, origin: 'https://shop.example' });

// approve.js against a fake page, wallet and node. `activity` answers the account's next nonce (or throws).
async function open(pending, { chainId = PINNED, activity = () => 42 } = {}) {
  const els = {};
  const element = (id) => (els[id] ||= { id, textContent: '', hidden: false, disabled: false, value: '', style: {}, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } });
  const calls = { fetch: [], messages: [], signed: [] };
  let ready = null;
  const json = (body) => ({ ok: true, json: async () => body });
  const node = async (url, init) => {
    const u = String(url);
    calls.fetch.push({ url: u, method: (init && init.method) || 'GET' });
    if (u.endsWith('/sync/head')) return json({ chain_id: chainId });
    if (u.endsWith('/network/fee')) return json({ active: true, fixed_fee_ants: 25000, fee_routes: [] });
    if (u.includes('/activity')) return json({ next_nonce: activity() });
    if (u.endsWith('/transactions')) return json({ transaction_id: 'tx-1' });
    throw new Error('unexpected request ' + u);
  };
  const wallet = {
    isUnlocked: () => true,
    currentAddress: () => WALLET,
    vaultAddress: () => WALLET,
    isValidAddress: (a) => /^ANET[0-9A-F]{36}$/.test(String(a || '').trim().toUpperCase()),
    isValidActionType: (t) => typeof t === 'string' && /^[a-z0-9_]{1,48}$/.test(t), // as in lib/anet-wallet.js
    signTransfer: (opts) => { calls.signed.push(plain(opts)); return { tx_type: 'transfer', tx_hash: 'hash-1', ...opts }; },
    signAction: (actionType, payload, chain, nonce) => { calls.signed.push({ actionType, payload: plain(payload), chainId: chain, nonce }); return { signature: 'sig' }; },
  };
  const ctx = vm.createContext({
    document: { getElementById: element, addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') ready = fn; } },
    fetch: node, console, URLSearchParams, Promise, setTimeout, clearTimeout,
    location: { search: '?req=r1' },
    chrome: {
      runtime: { id: 'anet', sendMessage: async (m) => { calls.messages.push(plain(m)); return m.type === 'GET_PENDING' ? pending : { ok: true }; } },
      storage: { local: { get: async () => ({}), set: async () => {} } },
    },
  });
  ctx.window = ctx;
  ctx.AnetWallet = wallet;
  ctx.close = () => {};
  ctx.addEventListener = () => {};
  vm.runInContext(read('anet-extension/lib/network-fee.js'), ctx, { filename: 'network-fee.js' });
  vm.runInContext(read('anet-extension/approve.js'), ctx, { filename: 'approve.js' });
  await ready();
  const sent = () => calls.fetch.filter((c) => c.url.endsWith('/transactions')).length;
  return { els, calls, sent, text: (id) => els[id].textContent, approve: () => els['ap-approve'].listeners.click() };
}

test('a transfer shows what will be signed: amount, nonce, chain, mode and the whole payload', async () => {
  const payload = { memo: 'order 7', items: [1, 2] };
  const w = await open(request({ to: PAYEE.toLowerCase(), amountAnts: 150000000, payload }));
  const details = w.text('ap-details');
  assert.match(details, new RegExp(`From:\\s+${WALLET}`));
  assert.match(details, new RegExp(`To:\\s+${PAYEE}\\n`), 'the recipient as signed (upper case)');
  assert.match(details, /Amount: 1\.5 ANET \(150,000,000 ANTS\)/);
  assert.match(details, /Network fee: 0\.00025 ANET/);
  assert.match(details, /Nonce:  42 \(your account's next nonce\)/);
  assert.match(details, /Chain:  anet-private-mainnet-1/);
  assert.match(details, /SIGN & SEND/);
  assert.ok(details.includes(JSON.stringify(payload, null, 2)), 'the payload is shown in full, pretty-printed');
  assert.equal(w.text('ap-approve'), 'Sign & Send');
  assert.equal(w.els['ap-warning'].hidden, true);

  await w.approve();
  assert.deepEqual(w.calls.signed, [{ to: PAYEE, amountAnts: 150000000, feeAnts: 25000, nonce: 42, chainId: PINNED, payload }]);
  assert.equal(w.sent(), 1, 'send mode broadcasts');
});

test('sign-only is labelled as such and the signed transfer goes to the page without being sent', async () => {
  const w = await open(request({ to: PAYEE, amountAnts: 100000000, nonce: 42, broadcast: false, payload: { note: 'cold' } }));
  assert.equal(w.text('ap-approve'), 'Sign only (not sent)');
  assert.match(w.text('ap-details'), /SIGN ONLY: returned to the page, NOT sent by this wallet/);
  assert.match(w.text('ap-details'), /Nonce:  42 \(chosen by the page; your account's next nonce is 42\)/);
  assert.match(w.text('ap-desc'), /WITHOUT sending it/);

  await w.approve();
  assert.equal(w.sent(), 0, 'nothing is broadcast');
  assert.equal(w.calls.signed[0].nonce, 42);
  assert.equal(w.calls.messages.find((m) => m.type === 'APPROVE').result.tx_hash, 'hash-1');
});

test('a page-chosen nonce below the account\'s next nonce is refused', async () => {
  const w = await open(request({ to: PAYEE, amountAnts: 1, nonce: 7, broadcast: false }));
  assert.equal(w.els['ap-approve'].disabled, true);
  assert.match(w.text('ap-warning'), /nonce 7, below your account's next nonce 42/);
  await w.approve();
  assert.equal(w.calls.signed.length, 0);
  assert.equal(w.calls.messages.some((m) => m.type === 'APPROVE'), false);
});

test('a nonce ahead of the account\'s, or one that cannot be checked, is shown prominently but not refused', async () => {
  const ahead = await open(request({ to: PAYEE, amountAnts: 1, nonce: 50, broadcast: false }));
  assert.match(ahead.text('ap-warning'), /nonce 50, ahead of your account's next nonce 42/);
  assert.equal(ahead.els['ap-approve'].disabled, false);

  const unknown = await open(request({ to: PAYEE, amountAnts: 1, nonce: 5, broadcast: false }), { activity: () => { throw new Error('offline'); } });
  assert.match(unknown.text('ap-warning'), /could not be read, so it is unchecked/);
  await unknown.approve();
  assert.equal(unknown.calls.signed[0].nonce, 5);
});

test('the nonce is read again when approving: one the account used in the meantime is refused', async () => {
  let next = 5;
  const w = await open(request({ to: PAYEE, amountAnts: 1, nonce: 5, broadcast: false }), { activity: () => next });
  assert.equal(w.els['ap-approve'].disabled, false);
  next = 6; // the account sent something else while the window was open
  await w.approve();
  assert.equal(w.calls.signed.length, 0);
  assert.match(w.text('ap-warning'), /below your account's next nonce 6/);
  assert.equal(w.els['ap-approve'].disabled, true);
});

test('only the pinned chain id is signed: a node that reports another one blocks signing', async () => {
  const w = await open(request({ to: PAYEE, amountAnts: 1 }), { chainId: 'evil-chain-1' });
  assert.match(w.text('ap-warning'), /reports chain "evil-chain-1", but this wallet only signs for anet-private-mainnet-1/);
  assert.equal(w.els['ap-approve'].disabled, true);
  await w.approve();
  assert.equal(w.calls.signed.length, 0);

  const action = await open(request({ actionType: 'dex_swap', payload: {} }, 'signAction'), { chainId: 'evil-chain-1' });
  assert.equal(action.els['ap-approve'].disabled, true);
  const connect = await open({ method: 'connect', params: {}, origin: 'https://shop.example' }, { chainId: 'evil-chain-1' });
  assert.equal(connect.els['ap-approve'].disabled, false, 'connecting signs nothing');

  const fine = await open(request({ actionType: 'dex_swap', payload: { a: 1 } }, 'signAction'));
  assert.match(fine.text('ap-details'), /Chain: anet-private-mainnet-1/);
  await fine.approve();
  assert.equal(fine.calls.signed[0].chainId, PINNED);
});

test('malformed transfer values are refused instead of signed', async () => {
  const bad = [
    { to: 'ANETX|1', amountAnts: 1 },
    { to: PAYEE, amountAnts: 0 },
    { to: PAYEE, amountAnts: 1.5e30 },
    { to: PAYEE, amountAnts: 1, nonce: '5|9' },
    { to: PAYEE, amountAnts: 1, feeAnts: -1 },
  ];
  for (const params of bad) {
    const w = await open(request(params));
    assert.equal(w.els['ap-approve'].disabled, true, JSON.stringify(params));
    await w.approve();
    assert.equal(w.calls.signed.length, 0, JSON.stringify(params));
  }
});

test('an action type that would shift the signed message\'s fields is refused instead of signed', async () => {
  // The signed message is action-v1|<type>|<wallet>|<nonce>|<time>|<chain>|<payload>: a '|' in the type moves them.
  for (const actionType of ['dex_swap|' + WALLET + '|1|2|' + PINNED + '|{}', 'DEX_SWAP', 'dex-swap', '']) {
    const w = await open(request({ actionType, payload: {} }, 'signAction'));
    assert.equal(w.els['ap-approve'].disabled, true, actionType);
    assert.match(w.text('ap-warning'), /action type is not valid/);
    await w.approve();
    assert.equal(w.calls.signed.length, 0, actionType);
    assert.equal(w.calls.messages.some((m) => m.type === 'APPROVE'), false, actionType);
  }
  const fine = await open(request({ actionType: 'dex_swap', payload: {} }, 'signAction'));
  assert.equal(fine.els['ap-approve'].disabled, false);
  await fine.approve();
  assert.equal(fine.calls.signed[0].actionType, 'dex_swap');
});
