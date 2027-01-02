// ANET Core Wallet P2P (the Android and iOS app): lib/p2p.js keeps every check of the DEX page's dex-p2p.js (run side
// by side here), adds the seller's payout rule and the trade records of Recover, and p2p.js signs nothing before its
// confirm screen: a lock only for a payment to the wallet's own BNB Chain address, a secret only for a Layer 1 lock an
// independent node shows the same, a refund from the chains alone when the P2P API is down.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { read, loadEthers } from './harness.mjs';

const load = (files) => {
  const ctx = { console, crypto: globalThis.crypto };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return ctx.AnetP2P;
};
const SITE = load(['assets/js/dex-p2p.js']); // the DEX page (no page here: its rules only)
const P = load(['anet-extension/lib/p2p.js']); // the wallet's
const { Interface } = await loadEthers();
const swap = new Interface([
  'function getLock(bytes32 id) view returns (address sender, address recipient, address token, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref, uint8 state)',
  'event Locked(bytes32 indexed id, address indexed sender, address indexed recipient, address token, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref)',
]);
const plain = (v) => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? `${x}n` : x)));
const sha256 = (hex) => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

const ANET = 100000000n;
const WALLET = 'ANETE53B24FD164529753D5B2CEA1251D616C923'; // the buyer
const SELLER = 'ANET0F4BD255A4B665F4E702DA3508AB2C0FCA44';
const SELLER_EVM = '0x56f4609c00000000000000000000000000002ed0';
const BUYER_EVM = '0x2222222222222222222222222222222222222222';
const NOW = 1_800_000_000;
const SECRET = '11'.repeat(32);
const HASH = sha256(SECRET);
const LOCK_ID = 'ef'.repeat(32);

/** Runs `fn` on both ports: the same result, or the same refusal (the wallet says "wallet" where the page says "browser"). */
async function same(fn, ...args) {
  const run = async (impl) => { try { return { ok: plain(await impl[fn](...args)) }; } catch (e) { return { error: e.message.replace('this browser', 'this wallet') }; } };
  const [site, wallet] = [await run(SITE), await run(P)];
  assert.deepEqual(wallet, site, `${fn}(${JSON.stringify(plain(args)).slice(0, 160)})`);
  return wallet;
}

test('the wallet pins the DEX page\'s contract, tokens and fee rules', async () => {
  assert.equal(P.SWAP_CONTRACT, SITE.SWAP_CONTRACT);
  assert.deepEqual({ ...P.TOKENS }, { ...SITE.TOKENS });
  assert.equal(P.WALLET_FEE_ADDRESS, SITE.WALLET_FEE_ADDRESS);
  for (const [offer, asset, ants] of [[{ price_usd: '10.18' }, 'USDT', ANET], [{ price_wanet: '1.05' }, 'WANET', ANET / 2n], [{ price_usd: null }, 'USDC', ANET], [{ price_usd: '0.000001' }, 'USDT', 1n]]) {
    await same('payment', offer, asset, ants);
  }
  for (const units of [0n, 399n, 400n, 10_180_000_000_000_000_000n]) await same('withFee', units);
  for (const spendable of [0, 100_074_999, 100_075_000, '500000000', -5, 'x']) await same('walletFeeDue', spendable, '100000000');
  for (const text of ['1.5', '0.00000001', '1.123456789', '', ' 2 ', '-1', '1e3']) await same('toUnits', text, 8);
  await same('fromUnits', 123456789012n, 8, 4);
  await same('swapRef', WALLET, '7');
  await same('lockCall', { token: P.TOKENS.USDT, recipient: SELLER_EVM, amount: '20360000000000000000', ref: `0x${'ab'.repeat(32)}` }, 'cd'.repeat(32), NOW);
  await same('htlcPayload', SELLER, { id: '7', buyer_wallet: WALLET, ants: '100000000', hashlock: HASH, bsc_timelock: NOW, bsc_lock_id: LOCK_ID }, 60_000, P.SWAP_CONTRACT);
  const result = swap.encodeFunctionResult('getLock', [BUYER_EVM, SELLER_EVM, P.TOKENS.USDT, 5n, `0x${HASH}`, NOW, `0x${'ab'.repeat(32)}`, 1]);
  await same('decodeLock', result);
  const log = swap.encodeEventLog('Locked', [`0x${LOCK_ID}`, BUYER_EVM, SELLER_EVM, P.TOKENS.USDT, 5n, `0x${HASH}`, NOW, `0x${'ab'.repeat(32)}`]);
  await same('lockIdOf', { logs: [{ address: P.SWAP_CONTRACT, topics: log.topics }] }, P.SWAP_CONTRACT);
});

test('quote checks: used only if it matches the public offer, the pinned contract and tokens, and locks 73 hours at most', async () => {
  const offer = { id: '7', payout_address: SELLER_EVM, price_usd: '10.18', price_wanet: '1.05' };
  const quote = {
    offer_id: '7', ants: '100000000', asset: 'USDT', swap_contract: P.SWAP_CONTRACT, token: P.TOKENS.USDT, amount: '10180000000000000000',
    recipient: SELLER_EVM, buyer_wallet: WALLET, ref: `0x${P.swapRef(WALLET, '7')}`, min_timelock: NOW + 60 * 3600,
  };
  assert.deepEqual(await same('quoteTimelock', quote, offer, 'USDT', ANET, WALLET, NOW), { ok: NOW + 72 * 3600 });
  const wrong = {
    swap_contract: '0x00000000000000000000000000000000000a70c5', token: P.TOKENS.USDC, recipient: BUYER_EVM, amount: '10180000000000000001',
    buyer_wallet: SELLER, ref: `0x${'ab'.repeat(32)}`, offer_id: '8', ants: '1', asset: 'USDC',
  };
  for (const [field, value] of Object.entries(wrong)) {
    assert.match((await same('quoteTimelock', { ...quote, [field]: value }, offer, 'USDT', ANET, WALLET, NOW)).error, /does not match the offer\. Nothing was sent/, field);
  }
  assert.match((await same('quoteTimelock', quote, { ...offer, payout_address: BUYER_EVM }, 'USDT', ANET, WALLET, NOW)).error, /recipient does not match/);
  assert.deepEqual(await same('quoteTimelock', { ...quote, min_timelock: NOW + 72 * 3600 }, offer, 'USDT', ANET, WALLET, NOW), { ok: NOW + 72 * 3600 + 600 });
  for (const min of [NOW + 29 * 86400, undefined]) assert.match((await same('quoteTimelock', { ...quote, min_timelock: min }, offer, 'USDT', ANET, WALLET, NOW)).error, /longer than 73 hours/);
});

test('lock matching before the secret is revealed: the saved payment\'s lock, sealed, open, and the same on a follower', async () => {
  const record = { hashlock: HASH, wallet: WALLET, ants: '100000000', bsc_lock_id: LOCK_ID, recipient: SELLER_EVM };
  const trade = { hashlock: HASH, bsc_lock_id: LOCK_ID, payout_address: SELLER_EVM, buyer_wallet: WALLET, ants: '100000000' };
  const htlc = { id: 'ab'.repeat(32), sender: SELLER, status: 'open', pending: false, recipient: WALLET, amount_ants: 100000000, hashlock: HASH, expiry_height: 60_100, deadline: '2027-01-14T20:00:00Z' };
  const at = Date.parse('2027-01-14T10:00:00Z');
  assert.deepEqual(await same('claimable', record, trade, htlc, 60_000, at), { ok: true });
  assert.deepEqual(await same('claimable', record, trade, { ...htlc, pending: true }, 60_000, at), { ok: false });
  for (const [r, t, h] of [
    [record, { ...trade, buyer_wallet: SELLER, ants: '1' }, { ...htlc, recipient: SELLER, amount_ants: 1 }], // the API names another wallet
    [record, trade, { ...htlc, amount_ants: 99_999_999 }], [record, trade, { ...htlc, hashlock: '12'.repeat(32) }],
    [record, { ...trade, bsc_lock_id: '12'.repeat(32) }, htlc], [record, { ...trade, payout_address: BUYER_EVM }, htlc], [{ ...record, wallet: undefined }, trade, htlc],
  ]) assert.match((await same('claimable', r, t, h, 60_000, at)).error, /does not match the trade this wallet paid for/);
  assert.match((await same('claimable', record, trade, htlc, 60_099, at)).error, /expired/);
  assert.match((await same('claimable', record, trade, htlc, 60_000, Date.parse('2027-01-14T19:51:00Z'))).error, /deadline/);
  // One follower that shows it the same suffices; behind waits; different stops everything.
  assert.deepEqual(await same('followersAgree', htlc, [null, { ...htlc }]), { ok: true });
  assert.deepEqual(await same('followersAgree', { ...htlc, status: 'claimed' }, [{ ...htlc }, null]), { ok: false });
  assert.match((await same('followersAgree', htlc, [{ ...htlc }, { ...htlc, amount_ants: 1 }])).error, /disagree/);
  assert.match((await same('sameLock', htlc, { ...htlc, recipient: SELLER })).error, /disagree/);
  // The seller's Collect takes a secret only if it opens the hash.
  assert.deepEqual(await same('revealedSecret', { status: 'claimed', preimage: SECRET.toUpperCase() }, HASH), { ok: SECRET });
  assert.deepEqual(await same('revealedSecret', { status: 'claimed', preimage: '22'.repeat(32) }, HASH), { ok: null });
});

test('payout rule: the seller locks only for a payment to the wallet\'s own BNB Chain address, on the trade and on chain', async () => {
  const trade = { id: '7', role: 'seller', status: 'paid', asset: 'USDT', payout_address: SELLER_EVM, hashlock: HASH, token_amount: '10180000000000000000', bsc_timelock: NOW + 72 * 3600 };
  const lock = { state: 'open', recipient: SELLER_EVM, token: P.TOKENS.USDT, amount: 10_180_000_000_000_000_000n, hashlock: HASH, timelock: NOW + 50 * 3600 };
  assert.equal(P.acceptCheck(trade, lock, SELLER_EVM.toUpperCase().replace('0X', '0x'), NOW), NOW + 50 * 3600, 'the chain\'s timelock');
  assert.deepEqual(await same('acceptTimelock', trade, lock, NOW), { ok: NOW + 50 * 3600 });
  for (const [t, l, own] of [
    [{ ...trade, payout_address: BUYER_EVM }, { ...lock, recipient: BUYER_EVM }, SELLER_EVM], // an offer published by someone else with this wallet's session
    [trade, { ...lock, recipient: BUYER_EVM }, SELLER_EVM], // the API's copy is right, the chain's lock pays another address
    [trade, lock, ''], [trade, lock, BUYER_EVM],
  ]) assert.throws(() => P.acceptCheck(t, l, own, NOW), (e) => e.message === P.OTHER_PAYOUT);
  assert.throws(() => P.acceptCheck(trade, { ...lock, token: P.TOKENS.USDC }, SELLER_EVM, NOW), /does not match/);
  assert.throws(() => P.acceptCheck(trade, { ...lock, timelock: NOW + 36 * 3600 - 1 }, SELLER_EVM, NOW), /Too little time/);
  // My trades: the warning instead of Accept, Accept only inside the window, the buyer's steps.
  const step = (t, ctx = {}) => plain(P.nextStep(t, { own: SELLER_EVM, now: NOW, ...ctx }));
  assert.deepEqual(step({ ...trade, payout_address: BUYER_EVM }), { text: 'This trade pays another address. Do not approve it.', warn: true });
  assert.deepEqual(step(trade), { text: 'Lock the ANET for the buyer', action: 'accept', button: 'Accept' });
  assert.deepEqual(step({ ...trade, bsc_timelock: NOW + 36 * 3600 - 1 }), { text: 'Too late to accept' });
  assert.equal(step({ ...trade, status: 'locked' }, { l1Secret: SECRET }).action, 'collect');
  const buyer = { role: 'buyer', status: 'paid', bsc_timelock: NOW + 3600 };
  assert.equal(step(buyer, { hasSecret: true }).action, 'backup');
  assert.equal(step({ ...buyer, status: 'locked' }, { hasSecret: true }).action, 'claim');
  assert.deepEqual(step({ ...buyer, status: 'locked' }), { text: 'Import your secret in Recover' });
  assert.deepEqual(step({ ...buyer, status: 'cancelled' }), { text: 'Refund from', at: NOW + 3600 });
  assert.equal(step({ ...buyer, status: 'cancelled', bsc_timelock: NOW }).action, 'refund');
});

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('trade records: what the wallet saved when it paid is never replaced by the API; the secret file is the DEX page\'s', async () => {
  const store = memoryStorage();
  const sealed = { iv: 'aa'.repeat(12), ciphertext: 'bb'.repeat(48) };
  P.saveRecord(store, HASH, { role: 'buyer', wallet: WALLET, secret: sealed, ants: '100000000', recipient: SELLER_EVM, timelock: NOW, offer_id: '7', created_at: 5 });
  P.saveRecord(store, HASH, { bsc_lock_id: LOCK_ID, trade_id: '9', secret: null, ants: undefined });
  // The API lists the trade with other values: only what it adds is kept.
  P.saveRecord(store, HASH, { role: 'seller', wallet: SELLER, recipient: BUYER_EVM, ants: '1', bsc_lock_id: '12'.repeat(32), l1_lock_id: 'ab'.repeat(32), status: 'locked' });
  const rec = P.loadRecords(store).trades[HASH];
  assert.deepEqual(plain(rec), {
    role: 'buyer', wallet: WALLET, secret: sealed, ants: '100000000', recipient: SELLER_EVM, timelock: NOW, offer_id: '7', created_at: 5,
    bsc_lock_id: LOCK_ID, trade_id: '9', l1_lock_id: 'ab'.repeat(32), status: 'locked', hashlock: HASH,
  });
  assert.throws(() => P.saveRecord(store, 'not-a-hash', {}), /no valid hash/);
  P.saveRecord(store, '12'.repeat(32), { role: 'seller', wallet: SELLER, created_at: 9 });
  P.saveRecord(store, '34'.repeat(32), { role: 'buyer', wallet: WALLET, created_at: 7 });
  assert.deepEqual(plain(P.recordsOf(store, WALLET.toLowerCase()).map((r) => r.hashlock)), ['34'.repeat(32), HASH], 'this wallet\'s, newest first');
  store.setItem(P.RECORDS_KEY, '{broken');
  assert.deepEqual(plain(P.loadRecords(store)), { v: 1, trades: {} });

  // Save secret writes the DEX page's file (its Import secret reads `secret` and `hashlock`); Import checks the hash.
  const file = P.secretFile(rec, SECRET);
  assert.equal(file.kind, 'anet-p2p-secret');
  assert.equal(file.secret, SECRET);
  assert.ok(!('role' in file) && !('status' in file), 'the file keeps the trade, not the wallet\'s bookkeeping');
  const back = await P.readSecretFile(JSON.stringify(file));
  assert.deepEqual([back.secret, back.hashlock, back.bsc_lock_id, back.wallet], [SECRET, HASH, LOCK_ID, WALLET]);
  const site = { kind: 'anet-p2p-secret', secret: SECRET.toUpperCase(), hashlock: HASH, wallet: WALLET, ants: '100000000', recipient: SELLER_EVM, bsc_lock_id: LOCK_ID };
  assert.equal((await P.readSecretFile(JSON.stringify(site))).secret, SECRET, 'a DEX page download imports');
  await assert.rejects(P.readSecretFile(JSON.stringify({ ...site, hashlock: '12'.repeat(32) })), /damaged/);
  await assert.rejects(P.readSecretFile('hello'), /not a P2P secret file/);
});

test('Recover: claim, collect and both refunds from the chains alone, each only when the chain allows it', () => {
  const nowMs = NOW * 1000;
  const buyer = { role: 'buyer', hashlock: HASH, wallet: WALLET, ants: '100000000', recipient: SELLER_EVM, bsc_lock_id: LOCK_ID, timelock: NOW + 40 * 3600 };
  const l1 = { id: 'ab'.repeat(32), sender: SELLER, recipient: WALLET, amount_ants: 100000000, hashlock: HASH, expiry_height: 60_100, deadline: new Date((NOW + 28 * 3600) * 1000).toISOString(), status: 'open' };
  const bsc = { state: 'open', timelock: NOW + 40 * 3600, recipient: SELLER_EVM };
  const step = (rec, view) => plain(P.recoveryStep(rec, { height: 60_000, nowMs, ...view }));
  assert.equal(step(buyer, { l1, bsc, hasSecret: true }).action, 'claim');
  assert.deepEqual(step(buyer, { l1, bsc }), { text: 'Import your secret' });
  assert.deepEqual(step(buyer, { l1: { ...l1, amount_ants: 1 }, bsc, hasSecret: true }), { text: 'The Layer 1 lock does not match the trade this wallet paid for.', warn: true });
  assert.deepEqual(step(buyer, { l1: null, bsc, hasSecret: true }), { text: 'Refund from', at: NOW + 40 * 3600, action: 'backup', button: 'Save secret' });
  assert.equal(step(buyer, { l1: null, bsc: { ...bsc, timelock: NOW } }).action, 'refund', 'the seller never locked: the payment comes back');
  assert.equal(step(buyer, { l1: { ...l1, deadline: new Date(nowMs).toISOString() }, bsc: { ...bsc, timelock: NOW }, hasSecret: true }).action, 'refund', 'too late to claim');
  assert.deepEqual(step(buyer, { l1: { ...l1, status: 'claimed' }, bsc }), { text: 'Received' });
  assert.deepEqual(step(buyer, { bsc: { ...bsc, state: 'refunded' } }), { text: 'Refunded' });
  assert.deepEqual(step({ ...buyer, bsc_lock_id: undefined }, {}), { text: 'Not paid' });

  const seller = { ...buyer, role: 'seller', wallet: SELLER, l1_lock_id: l1.id };
  assert.equal(step(seller, { l1: { ...l1, status: 'claimed' }, bsc, l1Secret: SECRET }).action, 'collect');
  assert.equal(step(seller, { l1: { ...l1, status: 'claimed' }, bsc: { ...bsc, timelock: NOW }, l1Secret: SECRET }).warn, true, 'too late to collect');
  assert.deepEqual(step(seller, { l1, bsc }), { text: 'Refund from block 60,100' });
  assert.equal(step(seller, { l1, bsc, height: 60_099 }).action, 'refund-l1', 'nobody claimed before the expiry block');
  assert.deepEqual(step(seller, { l1: { ...l1, status: 'claimed', pending: true }, bsc }), { text: 'Buyer claimed: waiting for the secret' });
  assert.deepEqual(step(seller, { l1: { ...l1, status: 'claimed' }, bsc: { ...bsc, state: 'claimed' } }), { text: 'Completed' });
});

/* ── p2p.js in the app, against a fake page, wallet, P2P API, Layer 1 and BNB Chain ── */

const L1 = 'https://explorer.a-network.net';
const FOLLOWER = 'https://follower.a-network.net';
const P2P = 'https://api.a-network.net/p2p';
const L1_TEST = 'https://testnet.a-network.net';
const P2P_TEST = 'https://api.a-network.net/p2p-testnet';
const USDT_AMOUNT = 10_180_000_000_000_000_000n;
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const tick = () => new Promise((resolve) => setImmediate(resolve));
const P2P_VIEWS = ['view-p2p', 'view-p2p-confirm', 'view-p2p-secret', 'view-p2p-recover']; // popup.html's .view.p2p

// `i18n`: popup.html's lib/p2p-i18n.js with the language files `langs`, the phone's languages and a choice saved before.
// The testnet's P2P API, Layer 1 node and Layer 1 faucet answer `apiTest`, `l1Test` and `faucet`.
async function bootApp({ wallet = SELLER, evm = SELLER_EVM, api = {}, l1 = {}, follower = {}, lock = null, apiDown = false, app = true, storage = memoryStorage(), allowance = 10n ** 24n, receipt = { status: '0x1', logs: [] }, i18n = null, apiTest = {}, l1Test = {}, faucet = {} } = {}) {
  const els = {};
  let n = 0;
  const element = (id) => (els[id] ||= {
    id, tagName: 'DIV', text: '', hidden: false, disabled: false, checked: false, value: '', className: '', title: '', style: {}, dataset: {}, listeners: {}, children: [],
    get textContent() { return this.text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); },
    set textContent(v) { this.text = String(v); this.children = []; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    appendChild(c) { this.children.push(c); }, append(...c) { this.children.push(...c); },
    attrs: {}, setAttribute(name, value) { this.attrs[name] = String(value); }, getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
    classList: { toggle() {}, add() {}, remove() {} },
  });
  const calls = { fetch: [], actions: [], transfers: [], signedTx: [], savedAtBroadcast: [], chains: [] };
  const ready = [];
  const rpc = (method, [call]) => {
    if (method === 'eth_call') {
      const data = call.data;
      if (data.startsWith(P.calls.getLock(LOCK_ID).slice(0, 10))) {
        return lock ? swap.encodeFunctionResult('getLock', [lock.sender, lock.recipient, lock.token, lock.amount, `0x${lock.hashlock}`, lock.timelock, `0x${'ab'.repeat(32)}`, lock.state]) : `0x${'0'.repeat(512)}`;
      }
      const word = (v) => `0x${BigInt(v).toString(16).padStart(64, '0')}`;
      if (data.startsWith('0xaf9e3a36')) return word(BigInt(`0x${data.slice(10)}`) * 25n / 10000n); // feeOf: the contract's 0.25 %
      if (data.startsWith('0xdd62ed3e')) return word(allowance);
      return word(10n ** 24n); // balances
    }
    return { eth_getTransactionCount: '0x5', eth_getBalance: `0x${(10n ** 18n).toString(16)}`, eth_estimateGas: '0x30000', eth_gasPrice: '0x3b9aca00', eth_getTransactionReceipt: receipt }[method];
  };
  const fetch = async (url, init = {}) => {
    const u = String(url);
    const method = String(init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.fetch.push({ url: u, method, body, headers: init.headers });
    const bsc = /^https:\/\/rpc\.a-network\.net\/rpc\/(56|97)$/.exec(u);
    if (bsc) { calls.chains.push(Number(bsc[1])); return json({ jsonrpc: '2.0', id: body.id, result: rpc(body.method, body.params) }); }
    const routes = u.startsWith(`${P2P_TEST}/`) ? (apiDown ? null : apiTest) : u.startsWith(`${P2P}/`) ? (apiDown ? null : api)
      : u.startsWith('https://api.a-network.net/faucet/') ? faucet : u.startsWith(L1_TEST) ? l1Test : u.startsWith(L1) ? l1 : u.startsWith(FOLLOWER) ? follower : {};
    if (!routes) throw new TypeError('Failed to fetch');
    const path = u.replace(/^https:\/\/[^/]+(\/p2p(-testnet)?)?/, '');
    const answer = routes[`${method} ${path}`];
    if (answer === undefined) return json({ error: 'not found' }, 404);
    const value = typeof answer === 'function' ? answer(body) : answer;
    return Array.isArray(value) ? json(value[1], value[0]) : json(value);
  };
  let unlocked = false;
  const lockListeners = [];
  const signer = {
    hasVault: () => true, isUnlocked: () => unlocked, vaultAddress: () => wallet, currentAddress: () => wallet,
    isValidAddress: (a) => /^ANET[0-9A-F]{36}$/.test(String(a || '')),
    onLock: (cb) => lockListeners.push(cb), touch: () => {}, lock: () => { unlocked = false; lockListeners.forEach((cb) => cb()); },
    signAction: (type, payload, chainId, nonce) => { calls.actions.push(plain({ type, payload, chainId })); return { wallet, nonce, chain_id: chainId, payload, signature: 'sig', action_hash: `act-${calls.actions.length}` }; },
    signTransfer: (opts) => { calls.transfers.push(plain(opts)); return { tx_hash: `tx-${calls.transfers.length}`, ...opts }; },
  };
  const keyring = {
    evmAddress: () => evm, activeAddress: () => wallet, activeAccount: () => ({ name: 'Account 1', address: wallet }), accounts: () => [], resume: async () => false, touch: async () => {},
    sealText: async (text) => ({ iv: '00'.repeat(12), ciphertext: Buffer.from(String(text)).toString('hex') }),
    openText: async (s) => Buffer.from(s.ciphertext, 'hex').toString(),
    signTransaction: async (request) => { calls.signedTx.push(plain(request)); return 'raw'; },
    broadcast: async () => { calls.savedAtBroadcast.push(storage.getItem(P.RECORDS_KEY)); return `0x${'9'.repeat(64)}`; },
  };
  const local = {};
  const pick = (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in local).map((k) => [k, local[k]]));
  const ctx = vm.createContext({
    document: {
      getElementById: element, querySelectorAll: (sel) => (i18n && sel === '.view.p2p' ? P2P_VIEWS.map(element) : []), createElement: (tag) => Object.assign(element(`new-${n++}`), { tagName: tag.toUpperCase() }),
      createElementNS: (_ns, tag) => element(`${tag}-${n++}`), addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') ready.push(fn); },
    },
    fetch, console, Promise, URL, TextEncoder, TextDecoder, crypto: globalThis.crypto, localStorage: storage,
    navigator: { clipboard: { writeText: async () => {} }, ...(i18n ? { languages: i18n.languages || [], language: (i18n.languages || [])[0] } : {}) },
    setTimeout: (fn, ms) => { const t = setTimeout(fn, Math.min(ms, 2)); t.unref(); return t; }, clearTimeout, confirm: () => true,
    chrome: { runtime: { sendMessage: async () => ({}) }, storage: { local: { get: async (k) => pick(k), set: async (o) => { Object.assign(local, o); } } } },
  });
  ctx.window = ctx;
  ctx.AnetWallet = signer;
  ctx.AnetKeyring = keyring;
  if (app) ctx.AnetApp = { bio: async () => ({ enabled: false }) };
  element('trade-p2p').hidden = true;
  if (i18n && i18n.saved) storage.setItem('anet:p2p:lang', i18n.saved);
  const words = i18n ? ['lib/p2p-i18n.js', ...(i18n.langs || []).map((code) => `lib/p2p-i18n-${code}.js`)] : [];
  for (const file of ['lib/network-fee.js', 'lib/wallet-fee.js', 'lib/vesting.js', 'lib/evm-core.js', 'lib/user-tokens.js', 'lib/anet-l1.js', 'lib/p2p.js', ...words, 'lib/evm-history.js', 'lib/prices.js', 'popup.js', 'p2p.js']) {
    vm.runInContext(read(`anet-extension/${file}`), ctx, { filename: file });
  }
  for (const fn of ready) await fn(); // DOMContentLoaded: popup.js, then p2p.js
  await tick();
  unlocked = true;
  const screen = ctx.AnetP2PScreen;
  const view = () => vm.runInContext('currentView', ctx);
  const until = async (cond, what) => { for (let i = 0; i < 2000 && !cond(); i++) await tick(); assert.ok(cond(), what); };
  const rows = () => {
    const c = els['pc-rows'].children;
    return Object.fromEntries(c.filter((_, i) => i % 2 === 0).map((dt, i) => [dt.textContent, c[2 * i + 1].textContent]));
  };
  const click = async (id) => { for (const fn of els[id].listeners.click || []) await fn({ preventDefault() {}, stopPropagation() {} }); };
  const find = (node, test) => (test(node) ? node : (node.children || []).filter((c) => typeof c === 'object').map((c) => find(c, test)).find(Boolean) || null);
  const posted = (path) => calls.fetch.filter((f) => f.method === 'POST' && f.url.endsWith(path));
  return { ctx, els, el: element, calls, screen, view, until, rows, click, find, posted, storage, signer, session: (token = 'p2pw_test') => { screen.state.session = { wallet, token, expires: Date.now() + 3600e3 }; } };
}

const nowS = () => Math.floor(Date.now() / 1000);
const sellerTrade = (extra = {}) => ({
  id: '7', offer_id: '3', role: 'seller', status: 'paid', seller_wallet: SELLER, buyer_wallet: WALLET, payout_address: SELLER_EVM, asset: 'USDT',
  token_amount: String(USDT_AMOUNT), ants: '100000000', hashlock: HASH, bsc_lock_id: LOCK_ID, bsc_timelock: nowS() + 72 * 3600, ...extra,
});
const buyerLock = (extra = {}) => ({ sender: BUYER_EVM, recipient: SELLER_EVM, token: P.TOKENS.USDT, amount: USDT_AMOUNT, hashlock: HASH, timelock: nowS() + 71 * 3600, state: 1, ...extra });
const l1Node = (extra = {}) => ({
  'GET /sync/head': { chain_id: 'anet-private-mainnet-1' }, 'GET /health': { latest_block_height: 60_000 },
  'GET /network/fee': { active: true, fixed_fee_ants: 25000, fee_routes: ['htlc_lock', 'anrc20_transfer'] },
  [`GET /accounts/${SELLER}`]: { ants_balance: 900000000, spendable_ants: 500000000 }, [`GET /accounts/${SELLER}/activity?limit=1`]: { next_nonce: 42 },
  'POST /htlc/lock': { id: 'ab'.repeat(32) }, 'POST /transactions': (tx) => ({ transaction_id: tx.tx_hash }), ...extra,
});

test('app: the seller is never asked to sign a lock whose BNB Chain payment pays another address', async () => {
  for (const [trade, lock] of [[sellerTrade(), buyerLock({ recipient: BUYER_EVM })], [sellerTrade({ payout_address: BUYER_EVM }), buyerLock({ recipient: BUYER_EVM })]]) {
    const a = await bootApp({ lock, l1: l1Node(), api: { 'GET /trades/mine': { trades: [trade] } } });
    a.session();
    a.screen.act('accept', trade, 'p2p');
    await a.until(() => a.els['p2p-trades-info'].textContent, 'an answer');
    assert.equal(a.els['p2p-trades-info'].textContent, 'This trade pays another address. Do not approve it.');
    assert.notEqual(a.view(), 'view-p2p-confirm', 'nothing to confirm');
    assert.deepEqual([a.calls.actions, a.calls.transfers, a.posted('/htlc/lock')], [[], [], []]);
  }
});

test('app: Accept shows the lock, signs it only after Confirm, then pays the ANET Core Wallet fee and registers the lock', async () => {
  const trade = sellerTrade();
  const lock = buyerLock();
  const a = await bootApp({
    lock, l1: l1Node(),
    api: { 'GET /trades/mine': { trades: [trade] }, 'POST /trades/7/l1-lock': { trade: { ...trade, status: 'locked' } } },
  });
  a.session();
  a.screen.act('accept', trade, 'p2p');
  await a.until(() => a.view() === 'view-p2p-confirm', 'the confirm screen');
  assert.deepEqual(a.rows(), {
    'You lock': '1 ANET (L1)', Buyer: 'ANETE53B…16C923', 'You get': '10.18 USDT', 'Paid to': '0x56f460…002ed0\nyours',
    'Claim by': 'block 60,073', Refund: 'from block 60,073', 'Network fee': '0.0005 ANET\n2 transfers', 'Wallet fee': '0.00025 ANET', Total: '1.00075 ANET',
  });
  assert.deepEqual([a.calls.actions, a.posted('/htlc/lock')], [[], []], 'nothing signed or sent before Confirm');
  await a.click('pc-ok');
  await a.until(() => !a.els['pc-done'].hidden, 'done');
  assert.equal(a.els['pc-info'].className, 'info ok', a.els['pc-info'].textContent);
  const deadline = new Date((lock.timelock - 12 * 3600) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  assert.deepEqual(a.calls.actions, [{
    type: 'htlc_lock', chainId: 'anet-private-mainnet-1',
    payload: {
      route: 'htlc_lock', wallet: SELLER, recipient: WALLET, amount_ants: '100000000', hashlock: HASH, expiry_height: 60_073, deadline,
      counter: { chain: 'bnb-56', contract: P.SWAP_CONTRACT, lock: `0x${LOCK_ID}`, trade: '7' }, network_fee_ants: 25000,
    },
  }]);
  const [post] = a.posted('/htlc/lock');
  assert.equal(post.body.route, undefined);
  assert.equal(post.body.auth.action_hash, 'act-1');
  assert.deepEqual(a.calls.transfers, [{
    to: P.WALLET_FEE_ADDRESS, amountAnts: 25000, feeAnts: 25000, nonce: 42, chainId: 'anet-private-mainnet-1', payload: { memo: 'ANET Core Wallet fee for P2P trade 7' },
  }]);
  const order = a.calls.fetch.filter((f) => f.method === 'POST' && !f.url.startsWith('https://rpc.')).map((f) => f.url.replace(/^https:\/\/[^/]+/, ''));
  assert.deepEqual(order, ['/htlc/lock', '/transactions', '/p2p/trades/7/l1-lock'], 'the fee only after Layer 1 accepted the lock');
  assert.equal(a.posted('/l1-lock')[0].headers.authorization, 'Bearer p2pw_test');
  const rec = P.loadRecords(a.storage).trades[HASH];
  assert.deepEqual([rec.role, rec.wallet, rec.l1_lock_id, rec.recipient, rec.bsc_lock_id], ['seller', SELLER, 'ab'.repeat(32), SELLER_EVM, LOCK_ID], 'saved for Recover');
});

test('app: Claim reveals the secret only after Confirm, for the saved payment\'s lock that a follower shows the same', async () => {
  const timelock = nowS() + 60 * 3600;
  const htlc = { id: 'ab'.repeat(32), sender: SELLER, recipient: WALLET, amount_ants: 100000000, hashlock: HASH, expiry_height: 60_100, deadline: new Date((timelock - 12 * 3600) * 1000).toISOString(), status: 'open' };
  const trade = { ...sellerTrade({ role: 'buyer', status: 'locked', bsc_timelock: timelock }), l1_lock_id: htlc.id };
  for (const [theirs, claims] of [[{ ...htlc, amount_ants: 1 }, 0], [htlc, 1]]) {
    const a = await bootApp({ wallet: WALLET, evm: BUYER_EVM, l1: { 'GET /health': { latest_block_height: 60_000 }, [`GET /htlc/${htlc.id}`]: htlc, 'POST /htlc/claim': { status: 'claimed' } }, follower: { [`GET /htlc/${htlc.id}`]: theirs } });
    P.saveRecord(a.storage, HASH, { role: 'buyer', wallet: WALLET, secret: { iv: '00'.repeat(12), ciphertext: Buffer.from(SECRET).toString('hex') }, ants: '100000000', recipient: SELLER_EVM, bsc_lock_id: LOCK_ID, timelock });
    a.screen.act('claim', trade, 'p2p');
    if (!claims) {
      await a.until(() => a.els['p2p-trades-info'].textContent, 'an answer');
      assert.match(a.els['p2p-trades-info'].textContent, /disagree/);
      assert.deepEqual(a.posted('/htlc/claim'), []);
      continue;
    }
    await a.until(() => a.view() === 'view-p2p-confirm', 'the confirm screen');
    assert.deepEqual(a.rows(), { 'You get': '1 ANET (L1)', From: 'ANET0F4B…0FCA44', To: 'ANETE53B…16C923\nyours', 'Network fee': 'None' });
    assert.deepEqual(a.posted('/htlc/claim'), [], 'the secret stays here until Confirm');
    await a.click('pc-ok');
    await a.until(() => !a.els['pc-done'].hidden, 'done');
    assert.deepEqual(a.posted('/htlc/claim').map((f) => f.body), [{ id: htlc.id, preimage: SECRET }]);
  }
});

test('app: with the P2P API down, Recover refunds an expired payment from BNB Chain, after Confirm', async () => {
  const a = await bootApp({
    wallet: WALLET, evm: BUYER_EVM, apiDown: true, lock: buyerLock({ timelock: nowS() - 60 }),
    l1: { 'GET /health': { latest_block_height: 60_100 }, [`GET /htlc?wallet=${WALLET}`]: { locks: [] } },
  });
  P.saveRecord(a.storage, HASH, { role: 'buyer', wallet: WALLET, ants: '100000000', asset: 'USDT', amount: String(USDT_AMOUNT), recipient: SELLER_EVM, bsc_lock_id: LOCK_ID, timelock: nowS() - 60, counterparty: SELLER });
  await a.screen.openRecover();
  assert.equal(a.calls.fetch.filter((f) => f.url.startsWith(P2P)).length, 0, 'Recover reads no P2P API');
  const button = a.find(a.els['p2p-recover-list'], (node) => node.tagName === 'BUTTON' && node.textContent === 'Refund');
  assert.ok(button, 'Refund is offered');
  await button.listeners.click[0]();
  await a.until(() => a.view() === 'view-p2p-confirm', 'the confirm screen');
  assert.deepEqual(a.rows(), { 'You get back': '10.20545 USDT', To: '0x222222…222222', Contract: 'AnetAtomicSwap\n0x674b…63a5', 'Network fee': '≈ 0.00023592 BNB (max)' }, 'the payment with its fee; gas 196,608 × 1.2 at 1 gwei');
  assert.deepEqual(a.calls.signedTx, []);
  await a.click('pc-ok');
  await a.until(() => !a.els['pc-done'].hidden, 'done');
  assert.equal(a.calls.signedTx.length, 1);
  assert.equal(a.calls.signedTx[0].to.toLowerCase(), P.SWAP_CONTRACT);
  assert.equal(a.calls.signedTx[0].data, P.calls.refund(LOCK_ID));
  assert.equal(a.calls.signedTx[0].chainId, 56);
});

test('app: sign-in asks first, and signs the wallet proof for the P2P market only, whatever the server sends', async () => {
  const challenge = 'A'.repeat(43);
  for (const clientId of ['a-network-p2p', 'a-network-web']) {
    const a = await bootApp({
      wallet: WALLET, evm: BUYER_EVM,
      api: {
        'GET /wallet/challenge': { challenge, action_type: 'anet_auth_wallet_proof', payload: { route: 'anet_auth_wallet_proof', challenge, client_id: clientId } },
        'POST /wallet/session': { token: 'p2pw_new', wallet: WALLET, expires_at: new Date(Date.now() + 12 * 3600e3).toISOString() },
        'GET /me': { wallet: WALLET, can_sell: true, offer: null }, 'GET /trades/mine': { trades: [] }, 'GET /offers': { offers: [], trading: null },
      },
    });
    a.screen.signIn();
    await a.until(() => a.view() === 'view-p2p-confirm', 'the confirm screen');
    assert.equal(a.els['pc-title'].textContent, 'Sign in to the P2P market');
    assert.deepEqual(a.rows(), { Account: 'ANETE53B…16C923\nyours', 'BNB Chain': '0x222222…222222\nyours', 'Moves funds': 'No', Session: '12 hours' });
    assert.deepEqual(a.calls.actions, []);
    await a.click('pc-ok');
    await a.until(() => a.screen.state.session, 'signed in');
    assert.deepEqual(a.calls.actions, [{ type: 'anet_auth_wallet_proof', chainId: 'anet-private-mainnet-1', payload: { route: 'anet_auth_wallet_proof', challenge, client_id: 'a-network-p2p' } }]);
    assert.equal(a.screen.state.session.token, 'p2pw_new');
    a.signer.lock();
    assert.equal(a.screen.state.session, null, 'locking the wallet ends the P2P sign-in');
  }
});

test('the Chrome extension keeps its link to the DEX page: no P2P screen, nothing wired', async () => {
  const a = await bootApp({ app: false });
  assert.equal(a.els['trade-p2p'].hidden, true);
  assert.equal(a.els['trade-p2p-web'] && a.els['trade-p2p-web'].hidden, undefined);
  assert.equal((a.els['pc-ok'] || { listeners: {} }).listeners.click, undefined);
});

test('app: Buy pays only a quote that matches the public offer, and seals the secret in the wallet before the payment is sent', async () => {
  const offer = { id: '3', seller_wallet: SELLER, payout_address: SELLER_EVM, amount_ants: '500000000', min_ants: '100000000', price_usd: '10.18', price_wanet: null, assets: ['USDT'] };
  const quote = (extra = {}) => ({
    offer_id: '3', ants: '100000000', asset: 'USDT', swap_contract: P.SWAP_CONTRACT, token: P.TOKENS.USDT, amount: String(USDT_AMOUNT), recipient: SELLER_EVM,
    buyer_wallet: WALLET, ref: `0x${P.swapRef(WALLET, '3')}`, vesting: false, min_timelock: nowS() + 60 * 3600, ...extra,
  });
  const log = swap.encodeEventLog('Locked', [`0x${LOCK_ID}`, BUYER_EVM, SELLER_EVM, P.TOKENS.USDT, USDT_AMOUNT, `0x${HASH}`, nowS(), `0x${'ab'.repeat(32)}`]);
  for (const [q, pays] of [[quote({ recipient: BUYER_EVM }), false], [quote(), true]]) {
    const a = await bootApp({
      wallet: WALLET, evm: BUYER_EVM, l1: { 'GET /health': { latest_block_height: 60_000 } }, receipt: { status: '0x1', logs: [{ address: P.SWAP_CONTRACT, topics: log.topics, data: log.data }] },
      api: {
        'GET /offers': { offers: [offer], trading: { open: true, suspended: false, swap_contract: P.SWAP_CONTRACT } }, 'GET /me': { wallet: WALLET, can_sell: false, offer: null },
        'GET /trades/mine': { trades: [] }, 'POST /quote': { quote: q }, 'POST /trades': (body) => ({ trade: { id: '9', status: 'paid', ...body } }),
      },
    });
    a.session();
    await a.screen.open('buy');
    await a.find(a.els['p2p-offers'], (node) => node.tagName === 'BUTTON' && node.textContent === 'Buy').listeners.click[0]();
    a.els['p2p-buy-amount'].value = '1';
    a.els['p2p-buy-asset'].value = 'USDT';
    await a.click('p2p-buy-btn');
    if (!pays) {
      await a.until(() => a.els['p2p-buy-info'].className === 'info err', 'an answer');
      assert.equal(a.els['p2p-buy-info'].textContent, 'The quote\'s recipient does not match the offer. Nothing was sent.');
      assert.deepEqual([a.calls.signedTx, P.recordsOf(a.storage, WALLET).length], [[], 0]);
      continue;
    }
    await a.until(() => a.view() === 'view-p2p-confirm', 'the confirm screen');
    const rows = a.rows();
    assert.deepEqual([rows['You get'], rows['You pay'], rows['P2P fee'], rows.Seller, rows['Paid to']], ['1 ANET (L1)', '10.20545 USDT', '0.02545 USDT\n0.25 %', 'ANET0F4B…0FCA44', '0x56f460…002ed0']);
    assert.deepEqual(a.calls.signedTx, [], 'nothing signed before Confirm');
    await a.click('pc-ok');
    await a.until(() => !a.els['pc-done'].hidden, 'done');
    const [rec] = P.recordsOf(a.storage, WALLET);
    const secret = Buffer.from(rec.secret.ciphertext, 'hex').toString();
    assert.equal(sha256(secret), rec.hashlock, 'the sealed secret opens the hash');
    assert.ok(a.calls.savedAtBroadcast[0].includes(rec.hashlock), 'saved before the payment was sent');
    assert.equal(a.calls.signedTx[0].data.slice(0, 10), '0x56764e14');
    assert.ok(a.calls.signedTx[0].data.includes(rec.hashlock), 'the lock is under that hash');
    assert.deepEqual([rec.bsc_lock_id, rec.trade_id, rec.recipient, rec.ants], [LOCK_ID, '9', SELLER_EVM, '100000000']);
    assert.deepEqual(a.posted('/p2p/trades').map((f) => f.body), [{ offer_id: '3', ants: '100000000', asset: 'USDT', bsc_lock_id: LOCK_ID }]);
  }
});

test('app: Sell publishes spendable ANET only, paid to the wallet\'s own BNB Chain address (shown, never typed)', async () => {
  const account = { ants_balance: 900000000, spendable_ants: 100024999 };
  const a = await bootApp({
    l1: { [`GET /accounts/${SELLER}`]: account, 'GET /health': { latest_block_height: 60_000 } },
    api: { 'GET /me': { wallet: SELLER, can_sell: true, offer: null }, 'GET /trades/mine': { trades: [] }, 'GET /offers': { offers: [], trading: null }, 'POST /offers': (body) => ({ offer: { id: '4', ...body } }) },
  });
  a.session();
  await a.screen.open('sell');
  assert.equal(a.els['p2p-sell-to'].textContent, '0x56f460…002ed0');
  a.el('p2p-sell-amount').value = '1';
  a.el('p2p-sell-asset').value = 'USDT';
  a.el('p2p-sell-price').value = '10.18';
  await a.click('p2p-sell-btn');
  await a.until(() => a.els['p2p-sell-info'].className === 'info err', 'an answer');
  assert.match(a.els['p2p-sell-info'].textContent, /spendable; the lock also pays 0\.00025 ANET/, 'one ANTS short of the amount and its network fee');
  account.spendable_ants = 100025000;
  await a.click('p2p-sell-btn');
  await a.until(() => a.view() === 'view-p2p-confirm', 'the confirm screen');
  assert.equal(a.rows()['Paid to'], '0x56f460…002ed0\nyours');
  assert.deepEqual(a.posted('/p2p/offers'), []);
  await a.click('pc-ok');
  await a.until(() => !a.els['pc-done'].hidden, 'done');
  assert.deepEqual(a.posted('/p2p/offers').map((f) => f.body), [{ amount_ants: '100000000', min_ants: '100000000', price_usd: '10.18', price_wanet: null, assets: ['USDT'], payout_address: SELLER_EVM }]);
});

/* ── The P2P screens in the user's language (lib/p2p-i18n.js and its language files, as popup.html loads them) ── */

test('app: the P2P screens speak the phone\'s language, right to left in Arabic; the picker\'s choice is kept in the wallet\'s storage', async () => {
  const views = (a) => P2P_VIEWS.map((id) => [a.els[id].attrs.lang, a.els[id].attrs.dir]);
  const a = await bootApp({ i18n: { langs: ['ar', 'ru'], languages: ['ar-EG', 'en-US'] } });
  assert.deepEqual(views(a), P2P_VIEWS.map(() => ['ar', 'rtl']));
  assert.equal(a.els['p2p-lang'].value, 'ar');
  assert.equal(a.el('p2p-lang-box').hidden, false);
  assert.equal(a.storage.getItem('anet:p2p:lang'), null, 'the phone\'s language is not saved as a choice');

  a.els['p2p-lang'].value = 'ru';
  for (const fn of a.els['p2p-lang'].listeners.change) await fn({});
  assert.equal(a.storage.getItem('anet:p2p:lang'), 'ru');
  assert.deepEqual(views(a), P2P_VIEWS.map(() => ['ru', 'ltr']));

  // The saved choice wins over the phone's language; a language not offered is English.
  const saved = await bootApp({ i18n: { langs: ['ar', 'ru'], languages: ['ar'], saved: 'ru' } });
  assert.deepEqual(views(saved), P2P_VIEWS.map(() => ['ru', 'ltr']));
  const de = await bootApp({ i18n: { langs: ['ru'], languages: ['de-DE'] } });
  assert.deepEqual(views(de), P2P_VIEWS.map(() => ['en', 'ltr']));
  // Without the dictionary: English, and no picker.
  const none = await bootApp();
  assert.equal(none.els['p2p-lang-box'].hidden, true);
});

test('app: in Arabic the payout check is unchanged: the warning translated with its English original under it, nothing signed', async () => {
  const trade = sellerTrade();
  const a = await bootApp({ lock: buyerLock({ recipient: BUYER_EVM }), l1: l1Node(), api: { 'GET /trades/mine': { trades: [trade] } }, i18n: { langs: ['ar'], languages: ['ar'] } });
  a.session();
  a.screen.act('accept', trade, 'p2p');
  await a.until(() => a.els['p2p-trades-info'].textContent, 'an answer');
  const info = a.els['p2p-trades-info'];
  assert.equal(info.text, 'هذه الصفقة تدفع إلى عنوان آخر. لا توافق عليها.');
  const [en] = info.children;
  assert.deepEqual([en.className, en.attrs.lang, en.attrs.dir, en.textContent], ['p2p-en', 'en', 'ltr', 'This trade pays another address. Do not approve it.']);
  assert.notEqual(a.view(), 'view-p2p-confirm', 'nothing to confirm');
  assert.deepEqual([a.calls.actions, a.calls.transfers, a.posted('/htlc/lock')], [[], [], []]);
});

test('app: in Russian the confirm screen says what is signed, with its English original, and signs only after Confirm', async () => {
  const trade = sellerTrade();
  const a = await bootApp({
    lock: buyerLock(), l1: l1Node(), i18n: { langs: ['ru'], languages: ['ru-RU'] },
    api: { 'GET /trades/mine': { trades: [trade] }, 'POST /trades/7/l1-lock': { trade: { ...trade, status: 'locked' } } },
  });
  const w = a.ctx.AnetP2PI18n.words('ru');
  a.session();
  a.screen.act('accept', trade, 'p2p');
  await a.until(() => a.view() === 'view-p2p-confirm', 'the confirm screen');
  assert.equal(a.els['pc-title'].textContent, w.cLockAnetTitle);
  assert.equal(a.els['pc-note'].text, w.cLockAnetNote);
  assert.equal(a.els['pc-note'].children[0].textContent, 'The buyer claims it with the swap secret, which then pays you on BNB Chain. If not claimed, it comes back to you.');
  const rows = a.rows();
  assert.equal(rows[w.rYouLock], '1 ANET (L1)');
  assert.equal(rows[w.paidTo], `0x56f460…002ed0\n${w.vYours}`);
  assert.equal(rows[w.rClaimBy], w.vBlock.replace('{block}', '60,073'));
  assert.deepEqual([a.calls.actions, a.posted('/htlc/lock')], [[], []], 'nothing signed or sent before Confirm');
  await a.click('pc-ok');
  await a.until(() => !a.els['pc-done'].hidden, 'done');
  assert.equal(a.els['pc-info'].className, 'info ok', a.els['pc-info'].textContent);
  assert.deepEqual(a.calls.actions.map((x) => [x.type, x.payload.amount_ants, x.payload.recipient]), [['htlc_lock', '100000000', WALLET]]);
  const order = a.calls.fetch.filter((f) => f.method === 'POST' && !f.url.startsWith('https://rpc.')).map((f) => f.url.replace(/^https:\/\/[^/]+/, ''));
  assert.deepEqual(order, ['/htlc/lock', '/transactions', '/p2p/trades/7/l1-lock'], 'the same steps as in English');
});

/* ── Testnet (2 Jan 2027): the same market on test tokens, with its own API, sign-in, records and Recover ── */

const T = P.testnet;
const TESTNET_LIVE = { open: true, network: 'testnet', swap_contract: T.SWAP_CONTRACT };
const onTestnet = () => { const storage = memoryStorage(); storage.setItem('anet:p2p:net', 'testnet'); return storage; };

test('the wallet pins the DEX page\'s testnet contract and tUSDT with the same rules; its records and secret files stay apart from mainnet\'s', async () => {
  const S = SITE.NETWORKS.testnet;
  assert.deepEqual(plain([T.SWAP_CONTRACT, T.TOKENS, T.ASSETS, T.P2P_API, T.L1, T.CHAIN_ID, T.BSC, T.AIP5_HEIGHT, T.WALLET_FEE_ADDRESS]),
    plain([S.swap, S.tokens, S.assets, S.api, S.l1, S.chainId, S.bsc, S.aip5, SITE.WALLET_FEE_ADDRESS]));
  assert.deepEqual([T.NETWORK, T.LABEL.USDT, P.NETWORK, P.SWAP_CONTRACT, P.CHAIN_ID, P.P2P_API, P.BSC], ['testnet', 'tUSDT', 'mainnet', SITE.SWAP_CONTRACT, 'anet-private-mainnet-1', P2P, 56]);
  assert.ok(P.of('testnet') === T && P.of('mainnet') === P && P.of('anything') === P);
  const offer = { id: '3', payout_address: SELLER_EVM, price_usd: '1' };
  const quote = {
    swap_contract: T.SWAP_CONTRACT, offer_id: '3', asset: 'USDT', ants: String(ANET), token: T.TOKENS.USDT, recipient: SELLER_EVM,
    amount: String(T.payment(offer, 'USDT', ANET)), buyer_wallet: WALLET, ref: `0x${T.swapRef(WALLET, '3')}`, min_timelock: NOW,
  };
  for (const q of [quote, { ...quote, swap_contract: P.SWAP_CONTRACT }, { ...quote, token: P.TOKENS.USDT }]) {
    const run = (impl) => { try { return { ok: impl.quoteTimelock(q, offer, 'USDT', ANET, WALLET, NOW) }; } catch (e) { return { error: e.message }; } };
    assert.deepEqual(run(T), run(SITE.testnet));
  }
  const trade = { id: '7', buyer_wallet: WALLET, ants: '100000000', hashlock: HASH, bsc_timelock: NOW, bsc_lock_id: LOCK_ID };
  assert.deepEqual(plain(T.htlcPayload(SELLER, trade, 12, T.SWAP_CONTRACT)), plain(SITE.testnet.htlcPayload(SELLER, trade, 12, T.SWAP_CONTRACT)));
  assert.equal(T.htlcPayload(SELLER, trade, 12, T.SWAP_CONTRACT).counter.chain, 'bnb-97');

  const store = memoryStorage();
  T.saveRecord(store, HASH, { role: 'buyer', wallet: WALLET, contract: T.SWAP_CONTRACT });
  assert.deepEqual([T.recordsOf(store, WALLET).length, P.recordsOf(store, WALLET).length], [1, 0], 'Recover shows each network\'s own');
  assert.deepEqual([T.RECORDS_KEY, P.RECORDS_KEY], ['anet:p2p:testnet:trades:v1', 'anet:p2p:trades:v1']);
  assert.equal(T.secretFile({ hashlock: HASH, wallet: WALLET }, SECRET).network, 'testnet');
  assert.equal('network' in P.secretFile({ hashlock: HASH, wallet: WALLET }, SECRET), false, 'mainnet\'s secret files are unchanged');
});

test('app: Mainnet unless Testnet is chosen; the testnet has its banner on every P2P screen, its own API, sign-in and session', async () => {
  const storage = memoryStorage();
  const challenge = 'A'.repeat(43);
  const testnetApi = {
    'GET /offers': { offers: [], trading: TESTNET_LIVE },
    'GET /wallet/challenge': { challenge, action_type: 'anet_auth_wallet_proof', payload: { route: 'anet_auth_wallet_proof', challenge, client_id: 'a-network-p2p' } },
    'POST /wallet/session': { token: 'p2pw_testnet', wallet: WALLET, expires_at: new Date(Date.now() + 12 * 3600e3).toISOString() },
    'GET /me': { wallet: WALLET, can_sell: true, offer: null }, 'GET /trades/mine': { trades: [] },
  };
  const a = await bootApp({ wallet: WALLET, evm: BUYER_EVM, storage, api: { 'GET /offers': { offers: [], trading: null } }, apiTest: testnetApi, l1Test: { 'GET /health': { latest_block_height: 12 } } });
  await a.screen.open('buy');
  const banners = () => ['p2p-testnet', 'pc-testnet', 'p2p-recover-testnet'].map((id) => a.els[id].hidden);
  assert.deepEqual([a.els['p2p-net-mainnet'].attrs['aria-pressed'], a.els['p2p-net-testnet'].attrs['aria-pressed'], ...banners()], ['true', 'false', true, true, true]);
  assert.ok(a.calls.fetch.some((f) => f.url === `${P2P}/offers`) && !a.calls.fetch.some((f) => /testnet/.test(f.url)));

  await a.screen.network('testnet');
  assert.equal(storage.getItem('anet:p2p:net'), 'testnet');
  assert.deepEqual([a.els['p2p-net-testnet'].attrs['aria-pressed'], ...banners()], ['true', false, false, false]);
  assert.equal(a.els['p2p-state'].textContent, 'Live', 'no block 60,000 wait');
  assert.equal(a.els['p2p-state'].className, 'pill green');
  assert.ok(a.calls.fetch.some((f) => f.url === `${P2P_TEST}/offers`) && a.calls.fetch.some((f) => f.url === `${L1_TEST}/health`));
  assert.deepEqual(a.els['p2p-sell-asset'].children.map((o) => [o.value, o.textContent]), [['USDT', 'tUSDT'], ['WANET', 'twANET']]);

  a.screen.signIn();
  await a.until(() => a.view() === 'view-p2p-confirm', 'the confirm screen');
  await a.click('pc-ok');
  await a.until(() => a.screen.state.session, 'signed in');
  assert.deepEqual(a.calls.actions.map((x) => [x.type, x.chainId]), [['anet_auth_wallet_proof', 'anet-testnet-1']]);
  assert.ok(a.calls.fetch.some((f) => f.method === 'POST' && f.url === `${P2P_TEST}/wallet/session`));
  await a.screen.network('mainnet');
  assert.equal(a.screen.state.session, null, 'mainnet has its own sign-in');
  await a.screen.network('testnet');
  assert.equal(a.screen.state.session.token, 'p2pw_testnet', 'the testnet\'s waits in memory');

  const b = await bootApp({ wallet: WALLET, storage, apiTest: testnetApi });
  assert.deepEqual([b.els['p2p-net-testnet'].attrs['aria-pressed'], b.els['p2p-testnet'].hidden], ['true', false], 'the next start is on the testnet');
});

test('app: the testnet is live only while its API names the testnet, its pinned contract and tUSDT', async () => {
  for (const [trading, pill] of [
    [TESTNET_LIVE, 'Live'],
    [{ ...TESTNET_LIVE, tokens: { USDT: '0xd87C0838a0bC87290FA1568687c3c657327d5575' } }, 'Live'],
    [{ ...TESTNET_LIVE, tokens: { USDT: P.TOKENS.USDT } }, 'Not open yet'],
    [{ ...TESTNET_LIVE, swap_contract: P.SWAP_CONTRACT }, 'Not open yet'],
    [{ open: true, swap_contract: T.SWAP_CONTRACT }, 'Not open yet'], // names no network: mainnet's API
  ]) {
    const a = await bootApp({ storage: onTestnet(), apiTest: { 'GET /offers': { offers: [], trading } }, l1Test: { 'GET /health': { latest_block_height: 12 } } });
    await a.screen.open('buy');
    assert.equal(a.els['p2p-state'].textContent, pill, JSON.stringify(trading));
  }
});

test('app: on the testnet Accept signs the lock for anet-testnet-1, names BNB Chain testnet, sends it to the testnet node and keeps the record there', async () => {
  const trade = sellerTrade();
  const lock = buyerLock({ token: T.TOKENS.USDT });
  const storage = onTestnet();
  const a = await bootApp({
    lock, storage, l1Test: l1Node({ 'GET /sync/head': { chain_id: 'anet-testnet-1' }, 'GET /health': { latest_block_height: 12 } }),
    apiTest: { 'GET /trades/mine': { trades: [trade] }, 'POST /trades/7/l1-lock': { trade: { ...trade, status: 'locked' } }, 'GET /offers': { offers: [], trading: TESTNET_LIVE } },
  });
  a.session();
  a.screen.act('accept', trade, 'p2p');
  await a.until(() => a.view() === 'view-p2p-confirm', 'the confirm screen');
  assert.equal(a.els['pc-testnet'].hidden, false, 'the banner on the confirm screen');
  assert.equal(a.rows()['You get'], '10.18 tUSDT');
  await a.click('pc-ok');
  await a.until(() => !a.els['pc-done'].hidden, 'done');
  assert.equal(a.els['pc-info'].className, 'info ok', a.els['pc-info'].textContent);
  assert.deepEqual(a.calls.actions.map((x) => [x.type, x.chainId, x.payload.counter.chain, x.payload.counter.contract, x.payload.expiry_height]), [['htlc_lock', 'anet-testnet-1', 'bnb-97', T.SWAP_CONTRACT, 85]]);
  assert.deepEqual(a.calls.transfers.map((x) => x.chainId), ['anet-testnet-1']);
  const posts = a.calls.fetch.filter((f) => f.method === 'POST' && !f.url.startsWith('https://rpc.')).map((f) => f.url);
  assert.deepEqual(posts, [`${L1_TEST}/htlc/lock`, `${L1_TEST}/transactions`, `${P2P_TEST}/trades/7/l1-lock`]);
  assert.ok(a.calls.chains.length && a.calls.chains.every((chain) => chain === 97), 'BNB Chain testnet reads only');
  assert.equal(T.loadRecords(storage).trades[HASH].l1_lock_id, 'ab'.repeat(32), 'saved for the testnet\'s Recover');
  assert.equal(P.loadRecords(storage).trades[HASH], undefined, 'not in mainnet\'s');
});

test('app: Get test tokens asks both faucets for this wallet\'s addresses, says what happened, and only on the testnet', async () => {
  for (const [l1Answer, bscAnswer, info, said] of [
    [[202, { tx_hash: 'ab'.repeat(32) }], { tx_hashes: ['0x1'], token_amount: '100', bnb_amount: '0.01' }, 'info ok', 'Test tokens sent. They arrive shortly.'],
    [[429, { error: 'address_limit' }], [429, { error: 'limit' }], 'info', 'You already got test tokens. Try again tomorrow.'],
    [[503, { error: 'unavailable' }], [503, {}], 'info err', 'The faucet is not available right now. Try again later.'],
  ]) {
    const a = await bootApp({ wallet: WALLET, evm: BUYER_EVM, storage: onTestnet(), faucet: { 'POST /faucet/testnet': l1Answer }, apiTest: { 'POST /faucet': bscAnswer } });
    await a.screen.testTokens();
    assert.deepEqual(a.posted('/faucet/testnet').map((f) => f.body), [{ address: WALLET }]);
    assert.deepEqual(a.posted('/p2p-testnet/faucet').map((f) => f.body), [{ evm_address: BUYER_EVM }]);
    assert.deepEqual([a.els['p2p-faucet-info'].className, a.els['p2p-faucet-info'].textContent], [info, said]);
  }
  const m = await bootApp({ wallet: WALLET, faucet: { 'POST /faucet/testnet': [202, {}] } });
  await m.screen.testTokens();
  assert.deepEqual(m.posted('/faucet/testnet'), [], 'no faucet on mainnet');
});

test('app: a testnet secret file is imported into the testnet\'s records, and Recover shows the testnet', async () => {
  const a = await bootApp({ wallet: WALLET, l1Test: { 'GET /health': { latest_block_height: 12 } } });
  a.el('p2p-import-text').value = JSON.stringify({ kind: 'anet-p2p-secret', network: 'testnet', hashlock: HASH, secret: SECRET, wallet: WALLET, contract: T.SWAP_CONTRACT, ants: '100000000' });
  await a.click('p2p-import-btn');
  await a.until(() => a.view() === 'view-p2p-recover', 'Recover');
  assert.equal(T.recordsOf(a.storage, WALLET).length, 1);
  assert.equal(P.recordsOf(a.storage, WALLET).length, 0);
  assert.deepEqual([a.els['p2p-net-testnet'].attrs['aria-pressed'], a.els['p2p-recover-testnet'].hidden], ['true', false]);
});
