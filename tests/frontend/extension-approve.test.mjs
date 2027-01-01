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
  const element = (id) => (els[id] ||= { id, text: '', hidden: false, disabled: false, value: '', style: {}, listeners: {}, children: [],
    get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); },
    set textContent(v) { this.text = String(v); this.children = []; },
    append(...c) { this.children.push(...c); }, addEventListener(type, fn) { this.listeners[type] = fn; } });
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
    if (u.endsWith('/tokens/anrc20/CJ')) return json({ symbol: 'CJ', decimals: 6 });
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
    document: { getElementById: element, createElement: (tag) => element(`${tag}-${Math.random()}`), addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') ready = fn; } },
    fetch: node, console, URL, URLSearchParams, Promise, setTimeout, clearTimeout,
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
  vm.runInContext(read('anet-extension/lib/action-view.js'), ctx, { filename: 'action-view.js' });
  vm.runInContext(read('anet-extension/lib/phishing.js'), ctx, { filename: 'phishing.js' });
  vm.runInContext(read('anet-extension/approve.js'), ctx, { filename: 'approve.js' });
  await ready();
  const sent = () => calls.fetch.filter((c) => c.url.endsWith('/transactions')).length;
  // The rows of a signAction as { label: value } (dt, dd pairs).
  const rows = () => { const c = els['ap-rows'].children, o = {}; for (let i = 0; i < c.length; i += 2) o[c[i].textContent] = c[i + 1].textContent; return o; };
  return { els, calls, sent, rows, text: (id) => els[id].textContent, approve: () => els['ap-approve'].listeners.click() };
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

  const fine = await open(request({ actionType: 'dex_swap', payload: { a: 1, network_fee_ants: 25000 } }, 'signAction'));
  assert.equal(fine.rows().Chain, 'anet-private-mainnet-1');
  await fine.approve();
  assert.equal(fine.calls.signed[0].chainId, PINNED);
});

test('a site may name the public testnet (the P2P tab\'s Testnet): signed for anet-testnet-1 against its node, shown so; other chains are refused', async () => {
  const TESTNET = 'anet-testnet-1';
  const onTestnetNode = (w) => w.calls.fetch.length && w.calls.fetch.every((c) => c.url.startsWith('https://testnet.a-network.net/'));
  const w = await open(request({ actionType: 'htlc_lock', payload: LOCK, chainId: TESTNET }, 'signAction'), { chainId: TESTNET });
  assert.equal(w.rows().Chain, 'anet-testnet-1 (testnet: test ANET, no value)');
  assert.equal(w.text('ap-desc'), 'https://shop.example asks you to sign this Layer 1 testnet action.');
  assert.ok(onTestnetNode(w), 'the testnet node only');
  await w.approve();
  assert.deepEqual([w.calls.signed[0].chainId, w.calls.signed[0].payload], [TESTNET, LOCK]);

  const t = await open(request({ to: PAYEE, amountAnts: 25000, broadcast: false, chainId: TESTNET }), { chainId: TESTNET, activity: () => 7 });
  assert.match(t.text('ap-details'), /Chain: {2}anet-testnet-1 \(testnet: test ANET, no value\)/);
  await t.approve();
  assert.deepEqual([t.calls.signed[0].chainId, t.calls.signed[0].nonce, t.sent()], [TESTNET, 7, 0]);
  assert.ok(onTestnetNode(t), 'its nonce from the testnet node');

  // The node must report the testnet; a request that names any other chain signs nothing.
  const lying = await open(request({ actionType: 'dex_swap', payload: {}, chainId: TESTNET }, 'signAction'));
  assert.match(lying.text('ap-warning'), /reports chain "anet-private-mainnet-1", but this wallet only signs for anet-testnet-1/);
  assert.equal(lying.els['ap-approve'].disabled, true);
  for (const chainId of ['anet-private-mainnet-2', 'evil-chain-1', '', 97]) {
    const bad = await open(request({ actionType: 'dex_swap', payload: {}, chainId }, 'signAction'));
    assert.match(bad.text('ap-warning'), /signs only for anet-private-mainnet-1 or anet-testnet-1\. Nothing will be signed/, String(chainId));
    assert.equal(bad.els['ap-approve'].disabled, true);
    await bad.approve();
    assert.equal(bad.calls.signed.length, 0);
  }
  // Naming mainnet, or nothing, is mainnet as before.
  const main = await open(request({ actionType: 'dex_swap', payload: { a: 1, network_fee_ants: 25000 }, chainId: PINNED }, 'signAction'));
  assert.equal(main.rows().Chain, PINNED);
  assert.ok(main.calls.fetch.every((c) => c.url.startsWith('https://explorer.a-network.net/')));
  await main.approve();
  assert.equal(main.calls.signed[0].chainId, PINNED);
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
  const fine = await open(request({ actionType: 'dex_swap', payload: { network_fee_ants: 25000 } }, 'signAction'));
  assert.equal(fine.els['ap-approve'].disabled, false);
  await fine.approve();
  assert.equal(fine.calls.signed[0].actionType, 'dex_swap');
});

const LOCK = { route: 'htlc_lock', wallet: WALLET, recipient: PAYEE, amount_ants: 150000000, hashlock: 'ab'.repeat(32), expiry_height: 60100, deadline: null, counter: { chain: 'bsc', usdt: '12.5' }, network_fee_ants: 25000 };

test('S8: an HTLC lock reads as a swap lock (amount, recipient, claim and refund blocks, what leaves the wallet), then signs as given', async () => {
  const w = await open(request({ actionType: 'htlc_lock', payload: LOCK }, 'signAction'));
  assert.equal(w.text('ap-title'), 'Lock ANET for a swap');
  assert.deepEqual(w.rows(), {
    Amount: '1.5 ANET',
    Recipient: PAYEE,
    'Recipient can claim before': 'block 60100',
    Refund: 'yours from block 60100 if not claimed',
    'Secret hash': 'ab'.repeat(32),
    'Other side of the swap': '{"chain":"bsc","usdt":"12.5"}',
    'Network fee': '0.00025 ANET (25,000 ANTS)',
    'Leaves your wallet': '1.5 ANET\n+ 0.00025 ANET network fee',
    Account: WALLET,
    Chain: PINNED,
  });
  assert.equal(w.text('ap-raw-data'), JSON.stringify(LOCK, null, 2), 'the exact signed data stays one tap away');
  assert.equal(w.els['ap-raw'].hidden, false);
  assert.match(w.text('ap-warning'), /revealing the swap secret before the block shown/);
  await w.approve();
  assert.deepEqual(w.calls.signed[0].payload, LOCK);
});

test('S8: a DEX swap shows the pair, the amounts in token decimals, and warns when it has no minimum to receive', async () => {
  const swap = { route: 'dex_swap', token_symbol: 'CJ', amount_in: 250000000, anet_to_token: true, network_fee_ants: 25000 };
  const loose = await open(request({ actionType: 'dex_swap', payload: swap }, 'signAction'));
  assert.equal(loose.rows().Pair, 'ANET → CJ');
  assert.equal(loose.rows()['You pay'], '2.5 ANET');
  assert.match(loose.text('ap-warning'), /No minimum amount to receive/);
  assert.equal(loose.els['ap-approve'].disabled, false, 'a warning, not a refusal');

  const safe = await open(request({ actionType: 'dex_swap', payload: { ...swap, min_amount_out: 1234500, deadline_block: 60010 } }, 'signAction'));
  assert.equal(safe.rows()['You receive at least'], '1.2345 CJ', 'CJ has 6 decimals on the node');
  assert.equal(safe.rows()['Valid until'], 'block 60010');
  assert.equal(safe.els['ap-warning'].hidden, true);
});

test('S8: the wallet refuses what the node would refuse: another fee, a missing fee, another route or another wallet', async () => {
  const cases = [
    [{ ...LOCK, network_fee_ants: 2500000 }, /network fee is exactly 0\.00025 ANET, but the request says 0\.025 ANET/],
    [{ ...LOCK, network_fee_ants: undefined }, /must include the network fee/],
    [{ ...LOCK, route: 'dex_swap' }, /says "dex_swap" but asks to sign "htlc_lock"/],
    [{ ...LOCK, wallet: PAYEE }, /for another wallet/],
    [{ ...LOCK, amount_ants: '1.5' }, /"amount_ants" is not a valid amount/],
  ];
  for (const [payload, why] of cases) {
    const w = await open(request({ actionType: 'htlc_lock', payload: plain(payload) }, 'signAction'));
    assert.equal(w.els['ap-approve'].disabled, true, String(why));
    assert.match(w.text('ap-warning'), why);
    await w.approve();
    assert.equal(w.calls.signed.length, 0, String(why));
  }
  const proof = await open(request({ actionType: 'anet_auth_wallet_proof', payload: { route: 'anet_auth_wallet_proof', challenge: 'c-1', client_id: 'dex', network_fee_ants: 25000 } }, 'signAction'));
  assert.match(proof.text('ap-warning'), /takes no network fee/);
  const unknown = await open(request({ actionType: 'mystery_op', payload: { x: 1 } }, 'signAction'));
  assert.match(unknown.text('ap-warning'), /does not recognize "mystery_op"/);
  assert.equal(unknown.rows().x, '1');
});

test('S8: a transfer whose page-chosen fee is not the fixed network fee is refused', async () => {
  const w = await open(request({ to: PAYEE, amountAnts: 1, feeAnts: 5000000 }));
  assert.equal(w.els['ap-approve'].disabled, true);
  assert.match(w.text('ap-warning'), /network fee is exactly 0\.00025 ANET \(25,000 ANTS\), but the page asked for 0\.05 ANET/);
  await w.approve();
  assert.equal(w.calls.signed.length, 0);
});

test('S10: sites that imitate A Network are flagged; official ones and unrelated ones are not', async () => {
  const ctx = vm.createContext({ URL });
  vm.runInContext(read('anet-extension/lib/phishing.js'), ctx);
  const level = (origin) => ctx.AnetPhishing.check(origin).level;
  for (const ok of ['https://a-network.net', 'https://explorer.a-network.net', 'https://shop.example', 'https://network.org', 'http://localhost:8080', 'https://uniswap.org']) {
    assert.equal(level(ok), '', ok);
  }
  for (const fake of ['https://a-netw0rk.net', 'https://anetwork.io', 'https://a-network-wallet.com', 'https://a-network.net.verify-now.io', 'https://anetwrok.com', 'https://evil-a-network.net', 'https://a-networks.app']) {
    assert.equal(level(fake), 'warn', fake);
  }
  ctx.AnetPhishing.BLOCKED.push('claim-anet.example');
  assert.equal(level('https://claim-anet.example'), 'block');

  const fake = await open({ method: 'connect', params: {}, origin: 'https://a-netw0rk.net' });
  assert.match(fake.text('ap-warning'), /a-netw0rk\.net is not an A Network site but looks like one/);
  assert.equal(fake.els['ap-approve'].disabled, false, 'a warning: the user decides');
});
