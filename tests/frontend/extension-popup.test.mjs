// anet-extension popup: Send signs only for the pinned chain id (a node that reports another one blocks it, as in the
// approval window), shows what it will sign on its own confirm screen, and follows an accepted ANET transfer with the
// ANET Core Wallet fee (nonce + 1), paid from spendable ANET.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadEthers } from './harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));

const WALLET = 'ANET' + 'AB12'.repeat(9);
const PAYEE = 'ANET' + 'CD34'.repeat(9);
const PINNED = 'anet-private-mainnet-1';
const FEE_WALLET = 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52';

// popup.js booted against a fake page, wallet and node. `head` overrides the answer to GET /sync/head, `account` is
// GET /accounts/:address and `refuse(n)` makes the n-th POST /transactions (from 1) fail. `storage` is
// chrome.storage.local; `tokens`, `pools` and `quote` answer the ANRC-20 and native DEX routes; `faucet(init)` answers
// api.a-network.net's faucet as [status, body]; `rpc(chainId, method, params)` answers A Network's RPC relay (a throw is
// an RPC error); `locks` is GET /htlc's open hash-locks.
async function boot({ chainId = PINNED, head, account = { ants_balance: 900000000, spendable_ants: 500000000 }, refuse = () => false, wallet = WALLET,
  storage = {}, tokens = [], tokensStatus = 200, tokenInfo = null, pools = [], quote = {}, faucet = () => [404, { error: 'not_available' }], app = null, keyring = null,
  rpc = null, locks = [] } = {}) {
  const els = {};
  const element = (id) => (els[id] ||= {
    id, text: '', innerHTML: '', hidden: false, disabled: false, checked: false, value: '', className: '', style: {}, dataset: {}, listeners: {}, children: [],
    get textContent() { return this.text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); },
    set textContent(v) { this.text = String(v); this.children = []; },
    addEventListener(type, fn) { this.listeners[type] = fn; }, classList: { toggle() {}, add() {}, remove() {} },
    appendChild(c) { c.parentNode = this; this.children.push(c); }, append(...c) { c.forEach((x) => { if (typeof x === 'object') x.parentNode = this; }); this.children.push(...c); },
    setAttribute() {}, getAttribute() { return null; },
  });
  const calls = { fetch: [], signed: [], posted: [], actions: [], actionPosts: [], quotes: [], faucet: [], rpc: [] };
  let ready = null;
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const node = async (url, init) => {
    const u = String(url);
    calls.fetch.push({ url: u, method: (init && init.method) || 'GET' });
    const relay = /^https:\/\/rpc\.a-network\.net\/rpc\/(\d+)$/.exec(u);
    if (relay && rpc) {
      const { id, method, params } = JSON.parse(init.body);
      calls.rpc.push({ chain: Number(relay[1]), method, data: params && params[0] && params[0].data });
      try { return json({ jsonrpc: '2.0', id, result: rpc(Number(relay[1]), method, params) }); } catch (e) { return json({ jsonrpc: '2.0', id, error: { code: -32000, message: e.message } }); }
    }
    if (u.includes('/htlc?')) return json({ locks });
    if (u.endsWith('/sync/head')) return head ? head() : json({ chain_id: chainId });
    if (u.endsWith('/network/fee')) return json({ active: true, fixed_fee_ants: 25000, fee_routes: ['anrc20_transfer', 'dex_swap'] });
    if (u.includes('/activity')) return json({ next_nonce: 42 });
    if (u.endsWith(`/accounts/${wallet}`)) return json(account);
    if (u.endsWith('/transactions')) {
      const tx = JSON.parse(init.body);
      calls.posted.push(tx);
      return refuse(calls.posted.length) ? json({ error: 'insufficient ANTS balance for transaction and fee' }, 400) : json({ transaction_id: tx.tx_hash });
    }
    if (u.endsWith('/tokens/anrc20')) return tokensStatus === 200 ? json(tokens) : json({ error: 'busy' }, tokensStatus);
    if (/\/tokens\/anrc20\/[A-Z0-9_-]+$/.test(u)) return tokenInfo ? json(tokenInfo) : json({ error: 'token not found' }, 404);
    if (u.endsWith('/tokens/anrc20/transfer') || u.endsWith('/dex/swap/execute')) {
      const body = JSON.parse(init.body);
      calls.actionPosts.push({ path: new URL(u).pathname, body });
      return json({ action_hash: body.auth.action_hash });
    }
    if (u.endsWith('/dex/pools')) return json(pools);
    if (u.endsWith('/dex/swap/quote')) { calls.quotes.push(JSON.parse(init.body)); return json(quote); }
    if (u === 'https://api.a-network.net/market/prices') {
      return json({ assets: { BNB: { usd: 460.16, at: new Date().toISOString(), source: 'coingecko' }, ETH: { usd: 3000, at: new Date().toISOString(), source: 'coingecko' }, USDT: { usd: 1, at: new Date().toISOString(), source: 'coingecko' }, WANET: { usd: 13.88, change_24h_pct: -1.2, at: new Date().toISOString(), source: 'dexscreener', liquidity_usd: 29391 }, ANET: { usd: null, note: 'No verified market price available' } } });
    }
    if (u.startsWith('https://api.a-network.net/market/history/')) {
      calls.fetch.at(-1).history = true;
      return u.endsWith('/WANET?period=24h') ? json({ points: [[1, 13.7], [2, 13.9]], source: 'geckoterminal' }) : json({ error: 'history_unavailable' }, 503);
    }
    if (u === 'https://api.a-network.net/faucet/testnet') {
      if (init && init.method === 'POST') { calls.faucet.push(JSON.parse(init.body)); return json(...[...faucet(init)].reverse()); }
      return json({ enabled: true, amount_anet: '1', per_address_days: 365 });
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
    signAction: (type, payload, chain, nonce) => {
      calls.actions.push(plain({ type, payload, chainId: chain }));
      return { wallet, nonce, chain_id: chain, payload, signature: 'sig', action_hash: `act-${calls.actions.length}` };
    },
  };
  const pick = (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in storage).map((k) => [k, storage[k]]));
  const ctx = vm.createContext({
    document: {
      getElementById: element, querySelectorAll: () => [], createElement: () => element(`new-${Object.keys(els).length}`), createElementNS: (_ns, tag) => element(`${tag}-${Object.keys(els).length}`),
      addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') ready = fn; },
    },
    fetch: node, console, Promise, setTimeout: () => 0, clearTimeout: () => {}, navigator: {}, URL, confirm: () => true,
    chrome: { runtime: { sendMessage: async () => ({}) }, storage: { local: { get: async (keys) => pick(keys), set: async (o) => { Object.assign(storage, o); } } } },
  });
  ctx.window = ctx;
  ctx.AnetWallet = signer;
  if (app) ctx.AnetApp = app; // the Android/iOS app's bridge (anet-wallet-app/web/bridge.js)
  if (keyring) ctx.AnetKeyring = keyring;
  for (const file of ['lib/network-fee.js', 'lib/wallet-fee.js', 'lib/vesting.js', 'lib/evm-core.js', 'lib/registry.js', 'lib/user-tokens.js', 'lib/anet-l1.js', 'lib/evm-history.js', 'lib/prices.js', 'lib/assets.js', 'popup.js']) vm.runInContext(read(`anet-extension/${file}`), ctx, { filename: file });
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
  return { ctx, els, el: element, storage, calls, review, confirm: () => ctx.confirmSend(), send, rows, results, error: () => els['send-info'].textContent };
}

test('Send shows the transfer, both network fees, the wallet fee and the total, then signs for the pinned chain id', async () => {
  const p = await boot();
  await p.send('1.5');
  assert.deepEqual(p.rows(), {
    Network: 'A Network Layer 1',
    To: PAYEE,
    Amount: '1.5 ANET',
    'Recipient gets': '1.5 ANET',
    'Network fee': '0.0005 ANET\n2 transfers',
    'ANET Core Wallet fee': '0.00025 ANET',
    Total: '1.50075 ANET',
    'Spendable ANET': '5 ANET',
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

const TUSD = { symbol: 'TUSD', name: 'Test USD', decimals: 6 };
const withTokens = (units) => ({ ants_balance: 900000000, spendable_ants: 500000000, asset_balances: { TUSD: units } });

test('an ANRC-20 Send signs anrc20_transfer with its network fee, then pays the wallet fee in ANET', async () => {
  const p = await boot({ account: withTokens('5000000'), tokens: [TUSD] });
  p.els['send-asset'].value = 'TUSD';
  await p.send('1.5');
  assert.deepEqual(p.rows(), {
    Network: 'A Network Layer 1',
    To: PAYEE,
    Amount: '1.5 TUSD',
    'Recipient gets': '1.5 TUSD',
    'Network fee': '0.0005 ANET\ntoken transfer + fee transfer',
    'ANET Core Wallet fee': '0.00025 ANET',
    'Fees total': '0.00075 ANET',
    'Spendable ANET': '5 ANET\npays the fees',
  });
  assert.deepEqual(p.calls.actions, [{
    type: 'anrc20_transfer',
    payload: { route: 'anrc20_transfer', to: PAYEE, symbol: 'TUSD', amount: '1500000', network_fee_ants: 25000 },
    chainId: PINNED,
  }]);
  assert.deepEqual(p.calls.actionPosts.map(({ path: route, body }) => [route, body.to, body.symbol, body.amount, body.auth.action_hash]),
    [['/tokens/anrc20/transfer', PAYEE, 'TUSD', '1500000', 'act-1']]);
  assert.deepEqual(p.calls.signed, [
    { to: FEE_WALLET, amountAnts: 25000, nonce: 42, feeAnts: 25000, chainId: PINNED, payload: { memo: 'ANET Core Wallet fee for TUSD act-1' } },
  ]);
});

test('an ANRC-20 Send above the balance stops before anything is signed', async () => {
  const p = await boot({ account: withTokens('1000000'), tokens: [TUSD] });
  p.els['send-asset'].value = 'TUSD';
  await p.send('1.5');
  assert.match(p.error(), /Not enough TUSD: you have 1\./);
  assert.deepEqual([p.calls.actions, p.calls.signed, p.calls.posted], [[], [], []]);
});

test('a failed token list never changes what a token Send signs: the token\'s own decimals, else nothing', async () => {
  const p = await boot({ account: withTokens('5000000'), tokensStatus: 502, tokenInfo: TUSD });
  p.els['send-asset'].value = 'TUSD';
  await p.send('1.5');
  assert.equal(p.calls.actions[0].payload.amount, '1500000', '6 decimals from GET /tokens/anrc20/TUSD, not the default 8');
  const blind = await boot({ account: withTokens('5000000'), tokensStatus: 502 });
  blind.els['send-asset'].value = 'TUSD';
  await blind.send('1.5');
  assert.match(blind.error(), /decimals of TUSD could not be read/);
  assert.deepEqual([blind.calls.actions, blind.calls.signed], [[], []]);
});

test('a network switch after Review signs nothing: Confirm asks for a new review', async () => {
  const p = await boot({ chainId: 'anet-testnet-1', storage: { popupNet: 'anet-test', 'acw:testnets': true } });
  await p.review('1');
  assert.equal(p.rows().Network, 'A Network Testnet');
  await p.ctx.switchNetwork('anet');
  await p.confirm();
  assert.match(p.els['sc-info'].textContent, /network changed after you reviewed this/);
  assert.deepEqual([p.calls.signed, p.calls.posted], [[], []]);
});

test('with test networks shown, the testnet reads and signs only at testnet.a-network.net for anet-testnet-1', async () => {
  const p = await boot({ chainId: 'anet-testnet-1', storage: { popupNet: 'anet-test', 'acw:testnets': true } });
  await p.send('1');
  assert.deepEqual(p.calls.signed.map((tx) => tx.chainId), ['anet-testnet-1', 'anet-testnet-1']);
  assert.ok(p.calls.fetch.every((c) => c.url.startsWith('https://testnet.a-network.net/')), 'no mainnet request');
  const hidden = await boot({ storage: { popupNet: 'anet-test' } }); // test networks switched off: mainnet
  await hidden.send('1');
  assert.ok(hidden.calls.signed.every((tx) => tx.chainId === PINNED));
});

test('a Layer 1 swap signs dex_swap with the quoted minimum, then pays the wallet fee', async () => {
  const quote = { amount_out: '990000', min_out_1pct_slippage: '980100', fee_paid: '150000', price_impact_bps: 12 };
  const p = await boot({ tokens: [TUSD], pools: [{ token_symbol: 'TUSD', fee_bps: 30 }], quote });
  await p.ctx.openSwap();
  p.els['swap-amount'].value = '0.5';
  await p.ctx.reviewSwap();
  await p.ctx.confirmSwap();
  assert.deepEqual(p.calls.quotes.at(-1), { token_symbol: 'TUSD', amount_in: '50000000', anet_to_token: true });
  assert.deepEqual(p.calls.actions, [{
    type: 'dex_swap',
    payload: { route: 'dex_swap', trader: WALLET, token_symbol: 'TUSD', amount_in: '50000000', anet_to_token: true, min_amount_out: '980100', deadline_block: null, network_fee_ants: 25000 },
    chainId: PINNED,
  }]);
  assert.equal(p.calls.actionPosts[0].path, '/dex/swap/execute');
  assert.deepEqual(p.calls.signed.map((tx) => [tx.to, tx.amountAnts, tx.payload.memo]), [[FEE_WALLET, 25000, 'ANET Core Wallet fee for swap act-1']]);
});

test('before block 60,000 a wallet without 1,000 sessions cannot swap on Layer 1: nothing is signed', async () => {
  const p = await boot({
    head: async () => ({ ok: true, status: 200, json: async () => ({ chain_id: PINNED, tip_height: 55000 }) }),
    account: { ants_balance: 900000000, spendable_ants: 500000000, sessions: 12 },
    tokens: [TUSD], pools: [{ token_symbol: 'TUSD' }], quote: { amount_out: '1', min_out_1pct_slippage: '1', fee_paid: '0' },
  });
  await p.ctx.openSwap();
  p.els['swap-amount'].value = '0.5';
  await p.ctx.reviewSwap();
  assert.match(p.els['swap-info'].textContent, /opens to every wallet at block 60,000.*Layer 1 is at block 55,000/);
  assert.deepEqual([p.calls.actions, p.calls.signed], [[], []]);
});

const TESTNET = { chainId: 'anet-testnet-1', storage: { popupNet: 'anet-test', 'acw:testnets': true, 'acw:view': 'net' } }; // ANET Testnet shown alone
const HASH = 'ab'.repeat(32);

test('on ANET Testnet, Get test ANET claims for any valid address and links the transfer on the testnet AnetScan', async () => {
  const p = await boot({ ...TESTNET, faucet: () => [202, { tx_hash: HASH, amount_anet: '1' }] });
  p.ctx.openDashboard();
  assert.equal(p.el('nav-faucet').hidden, false);
  await p.ctx.openFaucet();
  assert.equal(p.el('faucet-addr').value, WALLET, 'prefilled with the wallet\'s address');
  assert.equal(p.el('faucet-note').textContent, '1 test ANET per address, once a year.');
  p.el('faucet-addr').value = 'not an address';
  await p.ctx.claimFaucet();
  assert.equal(p.el('faucet-info').textContent, 'Enter a valid ANET address.');
  assert.deepEqual(p.calls.faucet, [], 'nothing is asked of the faucet');
  p.el('faucet-addr').value = ` ${PAYEE.toLowerCase()} `;
  await p.ctx.claimFaucet();
  assert.deepEqual(p.calls.faucet, [{ address: PAYEE }]);
  assert.match(p.el('faucet-info').textContent, /^1 test ANET sent\./);
  assert.equal(p.el('faucet-info').children.at(-1).href, `https://a-network.net/scan.html?net=testnet#/tx/${HASH}`);
  const main = await boot();
  main.ctx.openDashboard();
  assert.equal(main.el('nav-faucet').hidden, true, 'not on mainnet');
});

test('the faucet says when an address may claim again, and why it cannot give now', async () => {
  const day = 86400;
  const answers = [[429, { error: 'address_limit', retry_after_seconds: 40 * day }], [429, { error: 'daily_cap', retry_after_seconds: 3600 }],
    [404, { error: 'not_available' }], [429, { error: 'rate_limited', retry_after_seconds: 600 }]];
  const p = await boot({ ...TESTNET, faucet: () => answers.shift() });
  await p.ctx.openFaucet();
  const next = new Date(Date.now() + 40 * day * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const said = [];
  for (let i = 0; i < 4; i++) { await p.ctx.claimFaucet(); said.push(p.el('faucet-info').textContent); }
  assert.deepEqual(said, [
    `This address already got its test ANET this year. Next claim: ${next}.`,
    "Today's test ANET is all given out. Try again tomorrow (00:00 UTC).",
    'The faucet is not available right now.',
    'Too many requests. Try again in 10 min.',
  ]);
});

test('the selector: All Networks first, the networks, test networks in their own group only when shown, Manage networks last; tokens without balance can be hidden', async () => {
  const p = await boot({ account: withTokens('0'), tokens: [TUSD], storage: { 'acw:view': 'net', 'acw:hide-zero': false, 'acw:tokens': { [PINNED]: [{ symbol: 'TUSD', decimals: 6 }] } } });
  const options = () => p.el('net-select').children.flatMap((o) => (o.children.length ? o.children : [o])).map((o) => o.value);
  p.ctx.renderNetworks();
  assert.deepEqual(options().slice(0, 4), ['all', 'anet', '56', '1']);
  assert.ok(!options().includes('anet-test') && !options().includes('11155111'));
  assert.deepEqual(options().slice(-2), ['sol', 'manage']);
  await p.ctx.setShowTestnets(true, p.el('testnets-toggle'));
  const group = p.el('net-select').children.find((o) => o.label === 'Test networks');
  assert.deepEqual(group.children.slice(0, 2).map((o) => o.value), ['anet-test', '11155111'], 'ANET Testnet first in the test group');
  assert.ok(options().indexOf('11155111') > options().indexOf('1329'), 'test networks after the networks');
  assert.equal(p.storage['acw:testnets'], true);

  const names = () => p.el('asset-list').children.map((row) => row.children[1].children[0].textContent);
  await p.ctx.renderAssets({}, 0);
  assert.deepEqual(names(), ['ANET', 'TUSD'], 'an imported token at 0 is listed');
  p.el('hidezero-toggle').checked = true;
  await p.el('hidezero-toggle').listeners.change({ target: p.el('hidezero-toggle') });
  await p.ctx.renderAssets({}, 0);
  assert.deepEqual(names(), ['ANET'], 'hidden once Hide zero balances is on; ANET stays');
  assert.equal(p.storage['acw:hide-zero'], true);
});

test('Reset activity clears this wallet\'s EVM history on this device, only once confirmed', async () => {
  const history = { 56: [{ hash: '0x' + 'a'.repeat(64), title: 'Sent', at: 1 }] };
  const p = await boot({ storage: { 'acw:evm-history': history } });
  p.ctx.confirm = () => false;
  await p.ctx.resetActivity();
  assert.equal(p.storage['acw:evm-history'], history);
  p.ctx.confirm = () => true;
  await p.ctx.resetActivity();
  assert.deepEqual(plain(p.storage['acw:evm-history']), {});
});

test('S10: a recipient that starts and ends like an address used before, but is different, needs an explicit check', async () => {
  const lookalike = 'ANETCD34' + 'AB12'.repeat(7) + 'CD34'; // a scammer's vanity address shaped like PAYEE
  const p = await boot({ storage: { 'acw:recipients': [lookalike] } });
  await p.review('1');
  assert.equal(p.els['sc-poison'].hidden, false);
  assert.match(p.els['sc-poison-text'].textContent, new RegExp(`starts and ends like ${lookalike}`));
  assert.equal(p.els['sc-ok'].disabled, true, 'Confirm waits for the check');
  p.els['sc-poison-ack'].checked = true;
  p.els['sc-poison-ack'].listeners.change();
  assert.equal(p.els['sc-ok'].disabled, false);

  const same = await boot({ storage: { 'acw:recipients': [PAYEE] } });
  await same.review('1');
  assert.equal(same.els['sc-poison'].hidden, true, 'the very address used before is fine');
  assert.equal(same.els['sc-ok'].disabled, false);
});

// The app's biometric bridge answering `answers[action]`, and a keyring whose unlock accepts only `password`.
function bioApp(answers) {
  const calls = [];
  return { calls, answers, bio: async (action, password) => { calls.push(password == null ? [action] : [action, password]); return answers[action]; } };
}
function fakeKeyring(password) {
  const unlocked = [];
  return {
    unlocked, resume: async () => false, touch: () => {}, autoLockMin: async () => 15, evmAddress: () => '', evmSource: () => '',
    activeAccount: () => ({ id: 'main', kind: 'main', index: 0, name: 'Account 1', address: WALLET, evm: '', phrase: true, active: true }),
    activeAddress: () => WALLET, accounts: () => [], canAddAccount: () => true,
    unlock: async (pw) => { unlocked.push(pw); if (pw !== password) throw new Error('Incorrect password'); return WALLET; },
  };
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
const idle = async () => { for (let i = 0; i < 400; i++) await new Promise((resolve) => setImmediate(resolve)); }; // every network read

test('app: biometric unlock opens the wallet with the password the phone hands back, and turns itself off if it no longer opens it', async () => {
  const on = bioApp({ status: { enabled: true }, unlock: 'correct horse 1' });
  const k = fakeKeyring('correct horse 1');
  const p = await boot({ app: on, keyring: k });
  await settle();
  assert.deepEqual(k.unlocked, ['correct horse 1'], 'asked once on opening, then unlocked');
  assert.deepEqual(on.calls.slice(0, 2), [['status'], ['unlock']]);

  const stale = bioApp({ status: { enabled: true }, unlock: 'old password 1', disable: true });
  const q = await boot({ app: stale, keyring: fakeKeyring('new password 2') });
  await settle();
  assert.ok(stale.calls.some(([a]) => a === 'disable'), 'a password that no longer opens the wallet is not kept');
  assert.equal(q.els['unlock-bio'].hidden, true);

  const off = bioApp({ status: { enabled: false } });
  const r = await boot({ app: off, keyring: fakeKeyring('x') });
  await settle();
  assert.deepEqual(off.calls, [['status']], 'nothing is asked while it is off');
  assert.equal(r.els['unlock-bio'].hidden, true);

  const browser = await boot({ keyring: fakeKeyring('x') });
  await settle();
  assert.equal(browser.els['unlock-bio'].hidden, true, 'the browser extension has no biometric unlock');
});

test('app: with "Confirm sends with biometrics" on, nothing is signed until the phone confirms', async () => {
  const app = bioApp({ status: { enabled: true }, unlock: null });
  const p = await boot({ app, keyring: fakeKeyring('correct horse 1'), storage: { bioSign: true } });
  await settle();
  await p.send('1');
  assert.equal(p.calls.signed.length, 0, 'not confirmed: nothing signed');
  app.answers.unlock = 'correct horse 1';
  await p.confirm();
  assert.equal(p.calls.signed.length, 2, 'confirmed: the transfer and the wallet fee are signed');
});

test('app: turning on biometric unlock says what the phone needs when it refuses (screen lock, Android version)', async () => {
  const refusals = {
    'PlatformException(Exception encountered, BIOMETRIC_UNAVAILABLE: Device has no PIN, pattern, password, or biometric enrolled. Please secure your device in Settings., null)': 'Set a screen lock (PIN, pattern or password) on this phone first',
    'PlatformException(Exception encountered, BIOMETRIC_UNAVAILABLE: Biometric authentication requires Android 9 (API 28) or higher, null)': 'Not available on this Android version: unlock with your password',
    'PlatformException(Exception encountered, java.lang.IllegalStateException: At least one biometric must be enrolled to create keys requiring user authentication for every use, null)': 'On this Android version, add a fingerprint or face first',
    'PlatformException(Exception encountered, Authentication canceled by user., null)': 'Biometric unlock was not turned on',
  };
  const turnOn = async (refusal, typed = 'correct horse 1') => {
    const enabled = [];
    const app = { bio: async (action, pw) => { if (action === 'enable') { if (refusal) throw new Error(refusal); enabled.push(pw); } return action === 'status' ? { enabled: false } : null; } };
    const p = await boot({ app, keyring: fakeKeyring('correct horse 1') });
    await settle();
    p.ctx.prompt = () => typed;
    const box = p.els['bio-toggle'];
    box.checked = true;
    await box.listeners.change({ target: box });
    return { toast: p.els.toast.textContent, checked: box.checked, enabled };
  };
  for (const [refusal, advice] of Object.entries(refusals)) assert.deepEqual(await turnOn(refusal), { toast: advice, checked: false, enabled: [] });
  assert.deepEqual(await turnOn(null, 'wrong password 9'), { toast: 'Biometric unlock was not turned on', checked: false, enabled: [] }, 'a wrong wallet password never reaches the phone');
  assert.deepEqual(await turnOn(null), { toast: 'Biometric unlock is on', checked: true, enabled: ['correct horse 1'] });
});

test('prices: ANET (Layer 1) shows "No verified market price available", never a number; All Networks shows its ANET apart from the total', async () => {
  const app = () => bioApp({ status: { enabled: true }, unlock: 'correct horse 1' });
  const alone = await boot({ keyring: fakeKeyring('correct horse 1'), app: app(), storage: { 'acw:view': 'net' } });
  await settle();
  assert.equal(alone.els['bal-usd'].textContent, 'No verified market price available');
  assert.equal(alone.els['bal-usd'].hidden, false);

  const all = await boot({ keyring: fakeKeyring('correct horse 1'), app: app() });
  await idle();
  assert.equal(all.els['bal-anet'].textContent, '$0.00', 'nothing with a verified price');
  assert.equal(all.els['bal-ants'].textContent, '+ 9 ANET (no verified market price)');
  const [anet] = all.els['asset-list'].children;
  assert.deepEqual([anet.children[1].children[0].textContent, anet.children[2].children[0].textContent, anet.children[2].children[1].textContent], ['ANET', '5', '—'],
    'spendable ANET, and no value: never a number');
});

test('asset details: a priced token shows its price, value, pool liquidity and a chart of real points; ANET (L1) shows none', async () => {
  const p = await boot();
  await p.ctx.openAsset({ symbol: 'wANET', name: 'wANET', chainId: 56, address: '0x791055A7d52AA392eaE8De04250497f33807E46A', amount: '2' });
  await settle();
  assert.equal(p.els['asset-price'].textContent, '$13.88');
  assert.equal(p.els['asset-change'].textContent, '-1.20% (24h)');
  assert.match(p.els['asset-price-note'].textContent, /Pool liquidity \$29,391\.00/);
  const rows = Object.fromEntries(p.els['asset-rows'].children.reduce((o, c, i, a) => (i % 2 ? o : [...o, [c.textContent, a[i + 1].textContent]]), []));
  assert.deepEqual([rows.Value, rows.Contract], ['$27.76', '0x791055A7d52AA392eaE8De04250497f33807E46A']);
  assert.equal(p.els['asset-chart'].children.length, 1, 'the chart of the 24h history');

  await p.ctx.openAsset({ symbol: 'ANET', name: 'ANET', l1: true, amount: '5' });
  await settle();
  assert.equal(p.els['asset-price'].textContent, '');
  assert.match(p.els['asset-price-note'].textContent, /^No verified market price available: no completed native ANET trades yet/);
  assert.equal(p.els['asset-chart'].hidden, true);
  assert.ok(!p.calls.fetch.some((c) => c.url.includes('/market/history/ANET')), 'no history is even asked for ANET');
});

/* ── All Networks (1.12.0): every enabled network's assets in one list, the default when the wallet opens ── */

const ME = '0x' + '12'.repeat(20);
const WANET_BSC = '0x791055a7d52aa392eae8de04250497f33807e46a';
const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const MULTICALL3 = '0xca11bde05977b3631167028862be2a173976ca11';
const { Interface } = await loadEthers();
const MC = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)']);
const word = (v) => '0x' + BigInt(v).toString(16).padStart(64, '0');
const E18 = 10n ** 18n;
const HELD = { 56: { native: E18, [WANET_BSC]: 2n * E18 }, 1: { native: E18 / 2n }, 8453: { [USDC_BASE]: 12n * 10n ** 6n }, 97: { native: 3n * E18 }, 11155111: { native: 4n * E18 } };

// Account 1 with its EVM address; the wallet is open (popup.js reads it through AnetKeyring).
function evmWallet() {
  const account = { id: 'main', kind: 'main', index: 0, name: 'Account 1', address: WALLET, evm: ME, phrase: true, active: true };
  return { resume: async () => false, touch: () => {}, autoLockMin: async () => 15, evmAddress: () => ME, evmSource: () => 'phrase',
    activeAccount: () => account, activeAddress: () => WALLET, accounts: () => [account], canAddAccount: () => true };
}
// A Network's relay for the EVM networks: Multicall3 where `multicall(chainId)`, the balances of `held`, and what a send needs.
function relay({ held = HELD, multicall = () => true } = {}) {
  const of = (chainId, key) => BigInt((held[chainId] || {})[key] || 0);
  return (chainId, method, params) => {
    if (method === 'eth_getCode') return multicall(chainId) ? '0x6080604052' : '0x';
    if (method === 'eth_getBalance') return word(of(chainId, 'native'));
    if (method === 'eth_call' && params[0].to.toLowerCase() === MULTICALL3) {
      const [list] = MC.decodeFunctionData('aggregate3', params[0].data);
      return MC.encodeFunctionResult('aggregate3', [list.map(([target, , data]) => [true, word(data.startsWith('0x4d2301cc') ? of(chainId, 'native') : of(chainId, target.toLowerCase()))])]);
    }
    if (method === 'eth_call') return word(of(chainId, params[0].to.toLowerCase()));
    const sends = { eth_getTransactionCount: '0x1', eth_estimateGas: '0x5208', eth_gasPrice: '0x3b9aca00' };
    if (method in sends) return sends[method];
    throw new Error(`unexpected ${method}`);
  };
}
// The rows of a list as [name, network line, amount, value].
const rowsOf = (p, id = 'asset-list') => p.el(id).children.filter((r) => r.children.length === 3)
  .map((r) => [r.children[1].children[0].textContent, r.children[1].children[1].textContent, r.children[2].children[0].textContent, r.children[2].children[1].textContent]);
async function allNetworks(opts = {}) {
  // These tests read every row, zero balances too (Hide zero balances is on by default): set on the test's own storage.
  opts.storage = opts.storage || {};
  if (!('acw:hide-zero' in opts.storage)) opts.storage['acw:hide-zero'] = false;
  const p = await boot({ keyring: evmWallet(), rpc: relay(opts), ...opts });
  p.ctx.openDashboard();
  await idle();
  return p;
}

test('All Networks, the default: every mainnet asset in one list with its network and value, under the total of verified prices', async () => {
  const p = await allNetworks();
  assert.equal(p.el('net-select').value, 'all');
  assert.equal(p.el('copy-addr-btn').hidden, true, 'Receive asks which network');
  const rows = rowsOf(p);
  assert.deepEqual(rows.slice(0, 5), [
    ['ETH', 'Ethereum', '0.5', '$1,500.00'],
    ['BNB', 'BNB Smart Chain', '1', '$460.16'],
    ['wANET', 'BNB Smart Chain · BEP-20', '2', '$27.76'],
    ['ANET', 'ANET Mainnet · spendable', '5', '—'],
    ['USDC', 'Base', '12', '—'],
  ], 'priced by value, then ANET (no verified price) and the rest held, each with its network');
  assert.equal(rows.length, 29, 'ANET, 11 coins and 17 tokens: zero balances stay unless hidden');
  assert.equal(p.el('bal-anet').textContent, '$1,987.92', 'ETH, BNB and wANET: never ANET');
  assert.equal(p.el('bal-ants').textContent, '+ 9 ANET (no verified market price)');
  assert.equal(p.el('bal-head').hidden, false);
  assert.equal(p.el('test-head').hidden, true, 'no test networks unless shown');
  const methods = p.calls.rpc.reduce((n, c) => ({ ...n, [c.method]: (n[c.method] || 0) + 1 }), {});
  assert.deepEqual(methods, { eth_getCode: 11, eth_call: 11 }, 'one eth_call per network through Multicall3, after one eth_getCode each');
  assert.equal(Object.values(p.storage['acw:multicall3']).filter((on) => on === true).length, 11);
});

test('balances are kept: the wallet opens with them at once, reads nothing for 90 seconds, and Refresh reads each network in one eth_call', async () => {
  const storage = {};
  await allNetworks({ storage });
  const again = await allNetworks({ storage }); // the popup opened again
  assert.equal(again.calls.rpc.length, 0, 'nothing read again');
  assert.equal(rowsOf(again)[0][0], 'ETH');
  assert.equal(again.el('bal-anet').textContent, '$1,987.92');
  again.ctx.openDashboard(true); // Refresh
  await idle();
  assert.deepEqual(again.calls.rpc.map((c) => c.method), Array(11).fill('eth_call'), 'no eth_getCode again');
  assert.ok(again.calls.rpc.every((c) => c.data.startsWith('0x82ad56cb')), 'aggregate3');
  const slow = await allNetworks({ multicall: (id) => id !== 324 });
  const zk = slow.calls.rpc.filter((c) => c.chain === 324).map((c) => c.method);
  assert.deepEqual(zk, ['eth_getCode', 'eth_getBalance', 'eth_call'], 'without Multicall3: the coin, then USDC, one by one');
});

test('Show test networks: test assets are listed apart, marked, and never counted', async () => {
  const p = await allNetworks({ storage: { 'acw:testnets': true } });
  assert.equal(p.el('bal-anet').textContent, '$1,987.92', 'Sepolia ETH has the ETH price, but a test network never counts');
  assert.equal(p.el('test-head').hidden, false);
  assert.deepEqual(rowsOf(p, 'test-list').slice(0, 3), [
    ['Test ANET', 'ANET Testnet · spendable', '5', 'No value'],
    ['ETH', 'Sepolia · Testnet', '4', 'No value'],
    ['tBNB', 'BNB Smart Chain Testnet', '3', 'No value'],
  ]);
  assert.ok(!rowsOf(p).some(([, where]) => /Testnet|Sepolia|Amoy|Fuji/.test(where)), 'no test asset among the mainnets');
});

test('a new wallet hides zero balances by default: All Networks lists what it holds, and ANET always', async () => {
  const p = await boot({ keyring: evmWallet(), rpc: relay({}), storage: {} });
  p.ctx.openDashboard();
  await idle();
  const rows = rowsOf(p);
  assert.ok(rows.some(([name]) => name === 'ANET'), 'ANET stays');
  assert.ok(rows.length > 1 && rows.every(([name, , amount]) => name === 'ANET' || amount !== '0'), 'no zero balance listed');
});

test('picking a network shows it alone with its own total; All Networks brings every network back', async () => {
  const p = await allNetworks();
  const read = p.calls.rpc.length;
  await p.ctx.switchNetwork('56');
  await idle();
  assert.deepEqual([p.storage['acw:view'], p.storage.popupNet, p.storage.evmChainId], ['net', '56', 56]);
  assert.deepEqual(rowsOf(p).map(([name]) => name), ['BNB', 'wANET', 'USDC', 'USDT']);
  assert.equal(p.el('bal-anet').textContent, '1');
  assert.equal(p.el('bal-usd').textContent, '≈ $487.92 on BNB Smart Chain');
  assert.equal(p.calls.rpc.length, read, 'read a moment ago: nothing asked again');
  await p.ctx.switchNetwork('all');
  await idle();
  assert.equal(p.storage['acw:view'], 'all');
  assert.equal(p.el('net-select').value, 'all');
  assert.equal(rowsOf(p).length, 29);
  assert.equal(p.el('bal-anet').textContent, '$1,987.92');
});

test('a network turned off is neither shown nor read, nor counted; ANET Mainnet cannot be turned off', async () => {
  const p = await allNetworks({ storage: { 'acw:asset-prefs': { disabledNets: ['1', '8453', 'anet'] } } });
  assert.ok(!p.calls.rpc.some((c) => c.chain === 1 || c.chain === 8453), 'Ethereum and Base are not read');
  assert.equal(new Set(p.calls.rpc.map((c) => c.chain)).size, 9);
  const rows = rowsOf(p);
  assert.ok(!rows.some(([, where]) => where === 'Ethereum' || where.startsWith('Base')));
  assert.ok(rows.some(([name]) => name === 'ANET'), 'ANET Mainnet stays on');
  assert.equal(p.el('bal-anet').textContent, '$487.92');
  assert.ok(!p.el('net-select').children.some((o) => o.value === '1' || o.value === '8453'), 'nor in the selector');
  await p.ctx.setNetworkOn('1', true);
  assert.deepEqual([...p.storage['acw:asset-prefs'].disabledNets], ['8453']);
});

test('Manage assets: hidden, pinned, the sort and Hide zero balances are kept and checked when read; Restore defaults brings the list back', async () => {
  const storage = { 'acw:asset-prefs': { hidden: ['56:native', 'bogus', 7], pinned: [`8453:${USDC_BASE}`], pinnedNets: ['8453', 'x'], sort: 'weird' } };
  const p = await allNetworks({ storage });
  assert.deepEqual(plain(vm.runInContext('prefs', p.ctx)), { hidden: ['56:native'], pinned: [`8453:${USDC_BASE}`], pinnedNets: ['8453'], disabledNets: [], sort: 'value' });
  const rows = rowsOf(p);
  assert.deepEqual(rows[0].slice(0, 2), ['USDC', 'Base'], 'pinned first');
  assert.ok(!rows.some(([name, where]) => name === 'BNB' && where === 'BNB Smart Chain'), 'hidden');
  assert.equal(p.el('bal-anet').textContent, '$1,527.76', 'a hidden asset is not counted');
  assert.deepEqual(p.el('net-select').children.slice(0, 3).map((o) => o.value), ['all', '8453', 'anet'], 'a pinned network first in the selector');
  p.ctx.openManage();
  assert.ok(p.el('manage-list').children.length >= 29, 'every asset, hidden ones too');
  await p.ctx.setSort('name');
  await p.ctx.pinAsset('1:native', true);
  await p.ctx.showAsset('56:native', true);
  await p.ctx.setHideZero(true);
  assert.deepEqual(plain(storage['acw:asset-prefs']), { hidden: [], pinned: [`8453:${USDC_BASE}`, '1:native'], pinnedNets: ['8453'], disabledNets: [], sort: 'name' });
  assert.equal(storage['acw:hide-zero'], true);
  const reopened = await allNetworks({ storage });
  assert.deepEqual(rowsOf(reopened).map(([name]) => name), ['ETH', 'USDC', 'ANET', 'BNB', 'wANET'], 'pinned first, then by name; zero balances hidden but ANET');
  await reopened.ctx.restoreDefaults();
  assert.deepEqual(plain(storage['acw:asset-prefs']), { hidden: [], pinned: [], pinnedNets: [], disabledNets: [], sort: 'value' });
  assert.equal(storage['acw:hide-zero'], true, 'the default: zero balances hidden');
  assert.ok(storage['acw:balances'] && storage['acw:tokens'] === undefined, 'nothing else touched');
});

test('gas assistant: a token Send without the network\'s coin for its fee names what is missing and how to get it, and cannot be confirmed', async () => {
  const USDT = '0x55d398326f99059fF775485246999027B3197955';
  const sendUsdt = async (native) => {
    const p = await allNetworks({ held: { 56: { native, [USDT.toLowerCase()]: 5n * E18 } }, storage: { popupNet: '56', evmChainId: 56 } });
    await p.ctx.openSend();
    p.el('send-asset').value = USDT;
    p.el('send-to').value = '0x' + '34'.repeat(20);
    p.el('send-amount').value = '1';
    await p.ctx.doSend();
    return p;
  };
  const empty = await sendUsdt(0n);
  assert.equal(empty.rows()['Recipient gets'], '1 USDT');
  assert.equal(empty.rows()['BNB for fees'], '0 BNB available');
  assert.equal(empty.el('sc-gas').hidden, false);
  assert.match(empty.el('sc-gas').textContent, /^Not enough BNB for the network fee: this needs about 0\.000021 BNB; you have 0\. BNB pays the network fees on BNB Smart Chain, whatever asset you send\./);
  assert.equal(empty.el('sc-ok').disabled, true, 'nothing can be signed');
  const funded = await sendUsdt(E18);
  assert.equal(funded.el('sc-gas').hidden, true);
  assert.equal(funded.el('sc-ok').disabled, false);
  assert.equal(funded.rows()['BNB for fees'], '1 BNB available');
});

test('from All Networks an action takes the network of what is picked, never the one left open; a test network\'s confirm says so', async () => {
  const p = await allNetworks({ storage: { popupNet: '1', evmChainId: 1, 'acw:testnets': true } }); // Ethereum, open before
  p.ctx.startAction('send');
  assert.equal(vm.runInContext('currentView', p.ctx), 'view-pick');
  const picks = [...p.el('pick-list').children, ...p.el('pick-test').children];
  const names = picks.map((r) => `${r.children[1].children[0].textContent} · ${r.children[1].children[1].textContent}`);
  assert.ok(names.includes('BNB · BNB Smart Chain') && names.includes('tBNB · BNB Smart Chain Testnet'));
  assert.ok(!names.some((n) => n.startsWith('USDT')), 'only what holds something');
  assert.equal(p.el('pick-test').hidden, false, 'test networks apart');
  await picks[names.indexOf('tBNB · BNB Smart Chain Testnet')].listeners.click();
  assert.equal(vm.runInContext('net', p.ctx), '97', 'the asset\'s network');
  assert.equal(p.el('send-title').textContent, 'Send on BNB Smart Chain Testnet');
  p.el('send-to').value = '0x' + '34'.repeat(20);
  p.el('send-amount').value = '0.5';
  await p.ctx.doSend();
  assert.deepEqual([p.rows().Network, p.rows().Asset, p.rows()['Network fee']], ['BNB Smart Chain Testnet', 'tBNB · native coin', '≈ 0.000021 tBNB\nat most']);
  assert.equal(p.el('sc-test').hidden, false, 'Testnet: test assets have no value');
  assert.equal(p.storage.evmChainId, 1, 'the chain connected sites use is unchanged');

  p.ctx.openDashboard();
  p.ctx.startAction('receive');
  const anet = p.el('pick-list').children.find((r) => r.children[0].children[1].children[0].textContent === 'ANET Mainnet');
  await anet.children[0].listeners.click();
  assert.deepEqual([p.el('receive-title').textContent, p.el('receive-addr').textContent], ['Receive ANET', WALLET]);
});
