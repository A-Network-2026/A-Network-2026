// assets/js/dex-p2p.js — payments match the backend to the unit, the lock call and the Locked event decode
// exactly as the AnetAtomicSwap ABI encodes them, and the signed htlc_lock carries every field Layer 1 compares.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { read, loadEthers } from './harness.mjs';

const ctx = { console, crypto: globalThis.crypto };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/dex-p2p.js'), ctx, { filename: 'dex-p2p.js' });
const P = ctx.AnetP2P;
const { Interface } = await loadEthers();
const swap = new Interface([
  'function lock(address token, address recipient, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref) returns (bytes32 id)',
  'function getLock(bytes32 id) view returns (address sender, address recipient, address token, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref, uint8 state)',
  'event Locked(bytes32 indexed id, address indexed sender, address indexed recipient, address token, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref)',
]);
const ANET = 100000000n;
const CONTRACT = '0x00000000000000000000000000000000000a70c5';
const USDT = '0x55d398326f99059ff775485246999027b3197955';
const SELLER_EVM = '0x56f4609c00000000000000000000000000002ed0';
const BUYER_EVM = '0x2222222222222222222222222222222222222222';

test('payment: exact token units at the offer price, the same rule as the backend', () => {
  const offer = { price_usd: '10.18', price_wanet: '1.05' };
  assert.equal(P.payment(offer, 'USDT', ANET), 10_180_000_000_000_000_000n);
  assert.equal(P.payment(offer, 'WANET', ANET / 2n), 525_000_000_000_000_000n);
  assert.equal(P.payment({ price_usd: null }, 'USDC', ANET), null);
  assert.equal(P.toUnits('1.123456789', 8), null, 'more decimals than ANET has');
  assert.equal(P.fromUnits(123456789n, 8), '1.23456789');
});

test('withFee: the buyer locks the amount plus the contract\'s 0.25% fee, floored like feeOf', () => {
  assert.equal(P.withFee(10_180_000_000_000_000_000n), 10_205_450_000_000_000_000n);
  assert.equal(P.withFee(399n), 399n);
  assert.equal(P.withFee(400n), 401n);
});

test('lock call, Locked id and getLock match the AnetAtomicSwap ABI', () => {
  const quote = { token: USDT, recipient: SELLER_EVM, amount: '20360000000000000000', ref: `0x${'ab'.repeat(32)}` };
  const hashlock = 'cd'.repeat(32);
  assert.equal(P.lockCall(quote, hashlock, 1_800_000_000), swap.encodeFunctionData('lock', [USDT, SELLER_EVM, quote.amount, `0x${hashlock}`, 1_800_000_000, quote.ref]));

  const id = `0x${'ef'.repeat(32)}`;
  const log = swap.encodeEventLog('Locked', [id, BUYER_EVM, SELLER_EVM, USDT, quote.amount, `0x${hashlock}`, 1_800_000_000, quote.ref]);
  const receipt = { logs: [{ address: '0x' + '9'.repeat(40), topics: log.topics }, { address: CONTRACT.toUpperCase().replace('0X', '0x'), topics: log.topics, data: log.data }] };
  assert.equal(P.lockIdOf(receipt, CONTRACT), 'ef'.repeat(32));
  assert.equal(P.lockIdOf({ logs: [] }, CONTRACT), null);

  const result = swap.encodeFunctionResult('getLock', [BUYER_EVM, SELLER_EVM, USDT, quote.amount, `0x${hashlock}`, 1_800_000_000, quote.ref, 1]);
  assert.deepEqual(JSON.parse(JSON.stringify(P.decodeLock(result), (k, v) => (typeof v === 'bigint' ? String(v) : v))), {
    sender: BUYER_EVM, recipient: SELLER_EVM, token: USDT, amount: quote.amount, hashlock, timelock: 1_800_000_000, ref: 'ab'.repeat(32), state: 'open',
  });
});

test('htlc_lock: every field Layer 1 compares, expiring 72 blocks out and 12 hours before the BNB Chain timelock', () => {
  const trade = { id: '7', buyer_wallet: 'ANETE53B24FD164529753D5B2CEA1251D616C923', ants: '100000000', hashlock: 'cd'.repeat(32), bsc_timelock: 1_800_000_000, bsc_lock_id: 'ef'.repeat(32) };
  const payload = JSON.parse(JSON.stringify(P.htlcPayload('ANET0F4BD255A4B665F4E702DA3508AB2C0FCA44', trade, 60_000, CONTRACT)));
  assert.deepEqual(payload, {
    route: 'htlc_lock',
    wallet: 'ANET0F4BD255A4B665F4E702DA3508AB2C0FCA44',
    recipient: trade.buyer_wallet,
    amount_ants: '100000000',
    hashlock: 'cd'.repeat(32),
    expiry_height: 60_073,
    deadline: '2027-01-14T20:00:00Z',
    counter: { chain: 'bnb-56', contract: CONTRACT, lock: `0x${'ef'.repeat(32)}`, trade: '7' },
  });
  assert.equal(Date.parse(payload.deadline) / 1000, trade.bsc_timelock - 12 * 3600);
});

const sha256 = (hex) => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');
const WALLET = 'ANETE53B24FD164529753D5B2CEA1251D616C923';
const SELLER = 'ANET0F4BD255A4B665F4E702DA3508AB2C0FCA44';
const NOW = 1_800_000_000;

test('the pinned contract and tokens are the deployed AnetAtomicSwap and its constructor tokens', () => {
  const block = /BSC_TOKENS = Object\.freeze\(\{([\s\S]*?)\}\)/.exec(read('tools/deploy-atomic-swap.html'))[1];
  const deployed = Object.fromEntries([...block.matchAll(/(\w+): '(0x[0-9a-fA-F]{40})'/g)].map(([, k, v]) => [k, v.toLowerCase()]));
  assert.deepEqual({ ...P.TOKENS }, deployed);
  assert.match(read('contracts/ATOMIC_SWAP.md'), new RegExp(`\\[\`${P.SWAP_CONTRACT}\``));
});

test('a quote is used only if it matches the public offer, the pinned contract and tokens, and locks for 73 hours at most', () => {
  const offer = { id: '7', payout_address: SELLER_EVM, price_usd: '10.18', price_wanet: '1.05' };
  const quote = {
    offer_id: '7', ants: '100000000', asset: 'USDT', swap_contract: P.SWAP_CONTRACT, token: P.TOKENS.USDT, amount: '10180000000000000000',
    recipient: SELLER_EVM, buyer_wallet: WALLET, ref: `0x${WALLET.slice(4).toLowerCase()}${'7'.padStart(28, '0')}`, min_timelock: NOW + 60 * 3600,
  };
  assert.equal(P.swapRef(WALLET, '7'), quote.ref.slice(2), 'the backend\'s ref rule');
  assert.equal(P.quoteTimelock(quote, offer, 'USDT', ANET, WALLET, NOW), NOW + 72 * 3600);
  const wrong = {
    swap_contract: CONTRACT, token: P.TOKENS.USDC, recipient: BUYER_EVM, amount: '10180000000000000001', buyer_wallet: SELLER,
    ref: `0x${'ab'.repeat(32)}`, offer_id: '8', ants: '1', asset: 'USDC',
  };
  for (const [field, value] of Object.entries(wrong)) {
    assert.throws(() => P.quoteTimelock({ ...quote, [field]: value }, offer, 'USDT', ANET, WALLET, NOW), /does not match the offer\. Nothing was sent/, field);
  }
  // The server's clock may move the timelock a little past 72 hours, never past 73.
  assert.equal(P.quoteTimelock({ ...quote, min_timelock: NOW + 72 * 3600 }, offer, 'USDT', ANET, WALLET, NOW), NOW + 72 * 3600 + 600);
  assert.throws(() => P.quoteTimelock({ ...quote, min_timelock: NOW + 29 * 86400 }, offer, 'USDT', ANET, WALLET, NOW), /longer than 73 hours/);
  assert.throws(() => P.quoteTimelock({ ...quote, min_timelock: undefined }, offer, 'USDT', ANET, WALLET, NOW), /longer than 73 hours/);
});

test('the buyer reveals the secret only for the Layer 1 lock paying what this browser saved when it paid', () => {
  const secret = '11'.repeat(32);
  const hashlock = sha256(secret);
  const record = { secret, hashlock, wallet: WALLET, ants: '100000000', bsc_lock_id: 'ef'.repeat(32), recipient: SELLER_EVM };
  const trade = { hashlock, bsc_lock_id: 'ef'.repeat(32), payout_address: SELLER_EVM, buyer_wallet: WALLET, ants: '100000000' };
  const htlc = { status: 'open', pending: false, recipient: WALLET, amount_ants: 100000000, hashlock, expiry_height: 60_100, deadline: '2027-01-14T20:00:00Z' };
  const at = Date.parse('2027-01-14T10:00:00Z');
  assert.equal(P.claimable(record, trade, htlc, 60_000, at), true);
  assert.equal(P.claimable(record, trade, { ...htlc, pending: true }, 60_000, at), false, 'not sealed yet');
  // The API names another wallet and amount, with a Layer 1 lock to match: this browser's record wins.
  assert.throws(() => P.claimable(record, { ...trade, buyer_wallet: SELLER, ants: '1' }, { ...htlc, recipient: SELLER, amount_ants: 1 }, 60_000, at), /does not match/);
  assert.throws(() => P.claimable(record, trade, { ...htlc, amount_ants: 99_999_999 }, 60_000, at), /does not match/);
  assert.throws(() => P.claimable(record, { ...trade, bsc_lock_id: '12'.repeat(32) }, htlc, 60_000, at), /does not match/);
  assert.throws(() => P.claimable(record, { ...trade, payout_address: BUYER_EVM }, htlc, 60_000, at), /does not match/);
  assert.throws(() => P.claimable({ ...record, wallet: undefined }, trade, htlc, 60_000, at), /does not match/);
  assert.throws(() => P.claimable(record, trade, htlc, 60_099, at), /expired/);
  assert.throws(() => P.claimable(record, trade, htlc, 60_000, Date.parse('2027-01-14T19:51:00Z')), /deadline/);
});

test('the seller locks against the buyer\'s lock as BNB Chain shows it: its token and its own timelock', () => {
  const trade = { asset: 'USDT', payout_address: SELLER_EVM, hashlock: 'cd'.repeat(32), token_amount: '10180000000000000000', bsc_timelock: NOW + 72 * 3600 };
  const lock = { state: 'open', recipient: SELLER_EVM, token: P.TOKENS.USDT, amount: 10_180_000_000_000_000_000n, hashlock: 'cd'.repeat(32), timelock: NOW + 50 * 3600 };
  assert.equal(P.acceptTimelock(trade, lock, NOW), NOW + 50 * 3600, 'the chain\'s timelock, not the API\'s');
  assert.throws(() => P.acceptTimelock(trade, { ...lock, token: P.TOKENS.USDC }, NOW), /does not match/);
  assert.throws(() => P.acceptTimelock(trade, { ...lock, recipient: BUYER_EVM }, NOW), /does not match/);
  assert.throws(() => P.acceptTimelock(trade, { ...lock, timelock: NOW + 36 * 3600 - 1 }, NOW), /Too little time/);
});

test('a secret read from Layer 1 is used only if it opens the trade\'s hash', async () => {
  const secret = '11'.repeat(32);
  assert.equal(await P.revealedSecret({ status: 'claimed', preimage: secret.toUpperCase() }, sha256(secret)), secret);
  assert.equal(await P.revealedSecret({ status: 'claimed', preimage: '22'.repeat(32) }, sha256(secret)), null);
  assert.equal(await P.revealedSecret({ status: 'open', preimage: secret }, sha256(secret)), null);
  assert.equal(await P.revealedSecret(null, sha256(secret)), null);
});

test('blockEta: the opening block dated from the average block time between two sealed blocks', () => {
  // Mainnet on 21 December 2026: 1,000 blocks in 246,384 s, 9,287 blocks before block 60,000.
  const tip = { height: 50_713, ms: Date.parse('2026-12-21T13:03:08Z') };
  const past = { height: 49_713, ms: Date.parse('2026-12-18T16:36:44Z') };
  const now = tip.ms + 60_000;
  const eta = P.blockEta(60_000, tip, past, now);
  assert.deepEqual({ ...eta }, { blocks: 9_287, msPerBlock: 246_384, at: now + 9_287 * 246_384 });
  assert.equal(new Date(eta.at).toISOString().slice(0, 10), '2027-01-17');
  assert.equal(P.blockEta(60_000, { ...tip, height: 59_999 }, past, now).blocks, 1);
  // No date once the block is reached, nor from a sample that cannot tell.
  assert.equal(P.blockEta(60_000, { ...tip, height: 60_000 }, past, now), null);
  assert.equal(P.blockEta(60_000, tip, tip, now), null, 'one block');
  assert.equal(P.blockEta(60_000, tip, { ...past, ms: tip.ms }, now), null, 'no time passed');
  assert.equal(P.blockEta(60_000, tip, { height: NaN, ms: NaN }, now), null, 'a block that did not load');
  assert.equal(P.blockEta(60_000, { height: 50_713, ms: Date.parse(undefined) }, past, now), null, 'no timestamp');
});

/* ── The page itself, against stubbed APIs: a minimal DOM, Layer 1, BNB Chain, the P2P API and the signer ── */

const P2P = 'https://api.a-network.net/p2p';
const P2P_TEST = 'https://api.a-network.net/p2p-testnet';
const PROOF = { route: 'anet_auth_wallet_proof', challenge: 'c-1', client_id: 'anet-p2p' };
const OTHER_PAYOUT = 'This trade pays another address. Do not approve it.';

/** ANET Core Wallet's window.anet, holding `address`; `proofs` records what it signs. */
function coreWallet(proofs = [], address = SELLER) {
  const core = {
    isAnet: true,
    address,
    connect: async () => ({ address: core.address }),
    getAddress: async () => core.address,
    signAction: async (type, payload) => { proofs.push([type, payload]); return { action_type: type, payload, signature: 'sig' }; },
    // What a site asks by name (the testnet's chain id); `core.chain` plays a wallet that signs another chain.
    request: async ({ method, params }) => {
      proofs.push([method, params]);
      const chain_id = core.chain || params.chainId;
      return method === 'signAction'
        ? { action_type: params.actionType, payload: params.payload, chain_id, signature: 'sig', action_hash: 'cc'.repeat(32) }
        : { tx_hash: 'fe'.repeat(32), chain_id, to: params.to, amount_ants: params.amountAnts, payload: params.payload };
    },
  };
  return core;
}

// `account: false` is a visitor without an A Network session; `core` is window.anet (ANET Core Wallet), if installed.
// `i18n`: dex.html's anet-extension/lib/p2p-i18n.js with the language files already loaded (`langs`), the device's
// languages (`languages`) and a choice saved in this browser (`saved`); without it the page has no dictionary.
// `net`: the network this browser chose before ('testnet'); `faucet(url, body)` answers the faucets as [status, body].
function loadPage({ trades = [], htlcs = {}, apiContract = CONTRACT, offers = [], wallet = SELLER, quote = null, height = 60_010, blocks = {}, trading = null, account = true, core = null, i18n = null, net = null, faucet = null }) {
  const els = new Map();
  const el = (id) => {
    if (!els.has(id)) {
      els.set(id, {
        id, innerHTML: '', textContent: '', value: '', hidden: false, disabled: false, className: '', handlers: {}, attrs: {},
        addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
        focus() {},
      });
    }
    return els.get(id);
  };
  const log = { rpc: [], sent: [], apiFetch: [], api: [], signed: [], feeSigned: [], toasts: [], wallet: [], fetch: [], chains: [], evm: [] };
  let evmChain = '0x38';
  const store = new Map();
  const tab = new Map(); // sessionStorage
  const reply = (status, body) => ({ status, ok: status < 400, json: async () => body });
  // The P2P API's wallet sessions (method, path, Authorization, body in log.wallet); page.p2pError(path) → [status, code].
  const walletApi = async (path, opts) => {
    const bearer = (opts.headers || {}).authorization || null;
    log.wallet.push([opts.method || 'GET', path, bearer, opts.body ? JSON.parse(opts.body) : undefined]);
    const fail = page.p2pError && page.p2pError(path);
    if (fail) return reply(fail[0], { error: fail[1] });
    if (path === '/wallet/challenge') return reply(200, { challenge: 'c-1', action_type: 'anet_auth_wallet_proof', payload: PROOF, expires_at: new Date(Date.now() + 300_000).toISOString() });
    if (path === '/wallet/session') return reply(200, { token: 'wallet-token', wallet, expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    if (bearer !== 'Bearer wallet-token') return reply(401, { error: 'invalid_token' });
    if (path === '/me') return reply(200, { wallet, wallet_mode: true, payout_addresses: [], unlocked_ants: '500000000', can_sell: true, offer: null });
    if (path === '/trades/mine') return reply(200, { trades: trades.map((t) => ({ ...t })) });
    if (path === '/quote') return reply(200, { quote });
    return reply(200, {});
  };
  const page = {
    console, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval: () => 1, URL, Blob,
    location: { hash: '' },
    document: { getElementById: el, querySelectorAll: () => [], hidden: false, createElement: () => ({ click() {} }) },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    sessionStorage: { getItem: (k) => (tab.has(k) ? tab.get(k) : null), setItem: (k, v) => tab.set(k, String(v)), removeItem: (k) => tab.delete(k) },
    fetch: async (url, opts = {}) => {
      log.fetch.push([opts.method || 'GET', url, opts.body ? JSON.parse(opts.body) : undefined]);
      if (url.startsWith('https://api.a-network.net/faucet/') || url === `${P2P_TEST}/faucet`) {
        const [status, body] = faucet ? faucet(url, JSON.parse(opts.body)) : [404, { error: 'not_available' }];
        return reply(status, body);
      }
      const api = url.startsWith(`${P2P_TEST}/`) ? P2P_TEST : url.startsWith(`${P2P}/`) ? P2P : null;
      if (api && (url.startsWith(`${api}/wallet/`) || (opts.headers || {}).authorization)) return walletApi(url.slice(api.length), opts);
      if (api && url === `${api}/offers`) return reply(200, { offers, trading: trading || { open: true, swap_contract: apiContract } });
      const path = url.replace(/^https:\/\/(explorer|testnet)\.a-network\.net/, '');
      if (opts.method === 'POST' && ['/htlc/lock', '/htlc/claim', '/transactions'].includes(path)) return reply(200, { id: 'aa'.repeat(32) });
      if (path === '/health') return reply(200, { latest_block_height: height });
      if (blocks[path]) return reply(200, blocks[path]);
      const htlc = path.startsWith('/htlc/') && htlcs[path.slice(6)];
      return htlc ? reply(200, htlc) : reply(404, {});
    },
    AnetAuth: {
      session: () => (account ? { accessToken: 'token' } : null),
      api: async (path, opts) => {
        log.api.push([path, opts && opts.body]);
        if (path === '/p2p/me') return { wallet, sessions: 0, unlocked_ants: '0', can_sell: true, payout_addresses: [SELLER_EVM], offer: null };
        if (path === '/p2p/trades/mine') return { trades: trades.map((t) => ({ ...t })) };
        if (path === '/p2p/quote') return { quote };
        return { trade: {} };
      },
    },
    AnetRpc: {
      call: async (chain, method, params) => {
        log.rpc.push([method, params[0]]);
        log.chains.push(chain);
        if (method === 'eth_getTransactionReceipt') return { status: '0x1', logs: page.receiptLogs || [] };
        if (method === 'eth_getBalance') return `0x${(10n ** 18n).toString(16)}`; // 1 tBNB for fees
        if (page.rpcAnswer) { const answer = page.rpcAnswer(params[0]); if (answer) return answer; }
        return page.getLockResult && params[0].data.startsWith('0xd6f27b58') ? page.getLockResult : '0x';
      },
    },
    ethereum: {
      request: async ({ method, params }) => {
        if (method === 'eth_requestAccounts') return [SELLER_EVM];
        if (method === 'eth_chainId') return evmChain;
        if (method === 'eth_sendTransaction') { log.sent.push(params[0]); return `0x${'99'.repeat(32)}`; }
        // A browser wallet that knows BNB Chain testnet only once it is added (EIP-3085).
        log.evm.push([method, params[0]]);
        if (method === 'wallet_switchEthereumChain') {
          if (params[0].chainId === '0x61' && !log.evm.some(([m]) => m === 'wallet_addEthereumChain')) throw Object.assign(new Error('Unrecognized chain ID'), { code: 4902 });
          evmChain = params[0].chainId;
          return null;
        }
        if (method === 'wallet_addEthereumChain') { evmChain = params[0].chainId; return null; }
        throw new Error(`unexpected ${method}`);
      },
    },
    ensureAnetSigner: () => true,
    anetSignAction: async (type, payload) => { log.signed.push(payload); if (page.onSign) page.onSign(); return { action_hash: 'bb'.repeat(32) }; },
    anetSignTransfer: async (opts) => { log.feeSigned.push(JSON.parse(JSON.stringify(opts))); return { tx_hash: 'fe'.repeat(32), ...opts }; },
    apiFetch: async (path, opts) => {
      if (page.refuse && page.refuse(path)) throw new Error(`${path} refused`);
      log.apiFetch.push([path, JSON.parse(opts.body)]);
      return { id: 'aa'.repeat(32) };
    },
    AnetUI: { balances: (account) => ({ spendable: account ? account.spendable_ants : 0 }) }, // assets/js/anet-ui.js on the page
    toast: (message, type) => log.toasts.push([type, message]),
  };
  if (core) page.anet = core;
  if (net) store.set('anet:p2p:net', net);
  page.window = page;
  if (i18n) {
    page.navigator = { languages: i18n.languages || [], language: (i18n.languages || [])[0] };
    if (i18n.saved) store.set('anet:p2p:lang', i18n.saved);
  }
  vm.createContext(page);
  if (i18n) {
    vm.runInContext(read('anet-extension/lib/p2p-i18n.js'), page, { filename: 'p2p-i18n.js' });
    for (const code of i18n.langs || []) vm.runInContext(read(`anet-extension/lib/p2p-i18n-${code}.js`), page, { filename: `p2p-i18n-${code}.js` });
  }
  vm.runInContext(read('assets/js/dex-p2p.js'), page, { filename: 'dex-p2p.js' });
  const settle = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };
  const click = async (act, id) => {
    for (const fn of el('p2p-trades').handlers.click) fn({ target: { closest: () => ({ dataset: { act, id }, disabled: false }) } });
    await settle();
  };
  const buy = async (offerId, amount, asset) => {
    for (const fn of el('p2p-offers').handlers.click) fn({ target: { closest: () => ({ dataset: { buy: offerId } }) } });
    Object.assign(el('p2p-buy-amount'), { value: amount });
    Object.assign(el('p2p-buy-asset'), { value: asset });
    for (const fn of el('p2p-buy').handlers.submit) await fn({ preventDefault() {} }); // buy() is async: wait for it, not for a number of ticks
    await settle();
  };
  // A button with data-p2p (connect, disconnect, account, evm), and a form submitted.
  const tap = async (action) => {
    for (const fn of el('p2p-mount').handlers.click) fn({ target: { closest: () => ({ dataset: { p2p: action } }) } });
    await settle();
  };
  const submit = async (id) => {
    for (const fn of el(id).handlers.submit) await fn({ preventDefault() {} });
    await settle();
  };
  const records = () => JSON.parse(store.get('anet:p2p:secrets') || '{}');
  // The 🌐 picker in the tab's header, set to `code`.
  const pickLanguage = async (code) => {
    el('p2p-lang').value = code;
    for (const fn of el('p2p-lang').handlers.change || []) fn({ target: el('p2p-lang') });
    await settle();
  };
  return { page, el, log, click, buy, tap, submit, records, store, tab, pickLanguage, open: async () => { await page.AnetP2P.open(); await settle(); } };
}

test('page: the seller\'s lock uses the pinned contract and the chain\'s timelock, and is not posted once the trade was cancelled meanwhile', async () => {
  const hashlock = 'cd'.repeat(32);
  const onChain = Math.floor(Date.now() / 1000) + 50 * 3600;
  const trade = {
    id: '7', offer_id: '3', role: 'seller', seller_wallet: SELLER, payout_address: SELLER_EVM, buyer_wallet: WALLET, buyer_evm: BUYER_EVM, asset: 'USDT',
    token_amount: '10180000000000000000', ants: '100000000', hashlock, bsc_lock_id: 'ef'.repeat(32), bsc_timelock: onChain + 22 * 3600, l1_lock_id: null, status: 'paid',
  };
  const t = loadPage({ trades: [trade] });
  t.page.getLockResult = swap.encodeFunctionResult('getLock', [BUYER_EVM, SELLER_EVM, USDT, trade.token_amount, `0x${hashlock}`, onChain, `0x${'ab'.repeat(32)}`, 1]);
  await t.open();
  assert.match(t.el('p2p-trades').innerHTML, /data-act="accept"/);

  await t.click('accept', '7');
  assert.deepEqual(t.log.rpc.filter(([, call]) => call.data.startsWith('0xd6f27b58')).map(([, call]) => call.to), [P.SWAP_CONTRACT], 'getLock reads the pinned contract, not the API\'s');
  assert.equal(t.log.signed[0].counter.contract, P.SWAP_CONTRACT);
  assert.equal(Date.parse(t.log.signed[0].deadline) / 1000, onChain - 12 * 3600, 'the deadline follows the on-chain timelock');
  assert.deepEqual(t.log.apiFetch.map(([path]) => path), ['/htlc/lock']);
  assert.ok(t.log.api.some(([path, body]) => path === '/p2p/trades/7/l1-lock' && body.l1_lock_id === 'aa'.repeat(32)));

  // The keeper cancels the trade while the seller approves the lock: nothing is posted to Layer 1.
  t.page.onSign = () => { trade.status = 'cancelled'; };
  await t.click('accept', '7');
  assert.equal(t.log.signed.length, 2);
  assert.deepEqual(t.log.apiFetch.map(([path]) => path), ['/htlc/lock'], 'no second Layer 1 lock');
  assert.match(t.log.toasts.at(-1)[1], /no longer takes your lock[\s\S]*Nothing was locked/);
});

test('walletFeeDue: the ANET Core Wallet fee is due only when spendable ANET covers the lock, its network fee and the fee transfer', () => {
  const ext = { console };
  ext.window = ext;
  vm.createContext(ext);
  vm.runInContext(read('anet-extension/lib/wallet-fee.js'), ext, { filename: 'wallet-fee.js' });
  assert.equal(P.WALLET_FEE_ADDRESS, ext.AnetWalletFee.FEE_WALLET, 'the DEX pays the address the extension uses');
  assert.equal(P.walletFeeDue(100_075_000, '100000000'), true);
  assert.equal(P.walletFeeDue(100_074_999, '100000000'), false, 'one ANTS short');
  assert.equal(P.walletFeeDue(183, '100000000'), false, 'a lock of vesting coins pays only the network fee');
  assert.equal(P.walletFeeDue(undefined, '1'), false);
});

test('page: the ANET Core Wallet fee follows an accepted lock when spendable ANET covers it, and never a refused one', async () => {
  const hashlock = 'cd'.repeat(32);
  const onChain = Math.floor(Date.now() / 1000) + 50 * 3600;
  const trade = {
    id: '9', offer_id: '3', role: 'seller', seller_wallet: SELLER, payout_address: SELLER_EVM, buyer_wallet: WALLET, buyer_evm: BUYER_EVM, asset: 'USDT',
    token_amount: '10180000000000000000', ants: '100000000', hashlock, bsc_lock_id: 'ef'.repeat(32), bsc_timelock: onChain + 22 * 3600, l1_lock_id: null, status: 'paid',
  };
  const lock = swap.encodeFunctionResult('getLock', [BUYER_EVM, SELLER_EVM, USDT, trade.token_amount, `0x${hashlock}`, onChain, `0x${'ab'.repeat(32)}`, 1]);
  const accept = async (account, refuse) => {
    const t = loadPage({ trades: [trade], blocks: { [`/accounts/${SELLER}`]: account } });
    Object.assign(t.page, { getLockResult: lock, refuse });
    await t.open();
    await t.click('accept', '9');
    return t;
  };

  const paid = await accept({ ants_balance: 200_000_000, spendable_ants: 100_075_000 });
  assert.deepEqual(paid.log.feeSigned, [{ to: P.WALLET_FEE_ADDRESS, amountAnts: 25000, feeAnts: 25000, payload: { memo: 'ANET Core Wallet fee for P2P trade 9' } }]);
  assert.deepEqual(paid.log.apiFetch.map(([path]) => path), ['/htlc/lock', '/transactions'], 'the fee is sent after the lock');
  assert.equal(paid.log.apiFetch[1][1].tx_hash, 'fe'.repeat(32));

  const refused = await accept({ ants_balance: 200_000_000, spendable_ants: 100_075_000 }, (path) => path === '/htlc/lock');
  assert.equal(refused.log.feeSigned.length, 1);
  assert.deepEqual(refused.log.apiFetch, [], 'a refused lock sends no fee');

  const vesting = await accept({ ants_balance: 702_683_274, spendable_ants: 183 });
  assert.deepEqual(vesting.log.feeSigned, []);
  assert.deepEqual(vesting.log.apiFetch.map(([path]) => path), ['/htlc/lock']);
});

test('page: the seller collects with the secret read from Layer 1 before the API shows the claim', async () => {
  const secret = '11'.repeat(32);
  const trade = {
    id: '8', offer_id: '3', role: 'seller', seller_wallet: SELLER, payout_address: SELLER_EVM, buyer_wallet: WALLET, buyer_evm: BUYER_EVM, asset: 'USDT',
    token_amount: '10180000000000000000', ants: '100000000', hashlock: sha256(secret), bsc_lock_id: 'ef'.repeat(32),
    bsc_timelock: Math.floor(Date.now() / 1000) + 40 * 3600, l1_lock_id: '56'.repeat(32), status: 'locked', preimage: null,
  };
  const t = loadPage({ trades: [trade], htlcs: { ['56'.repeat(32)]: { id: '56'.repeat(32), status: 'claimed', preimage: secret } } });
  await t.open();
  assert.match(t.el('p2p-trades').innerHTML, /data-act="collect"/);
  t.page.getLockResult = swap.encodeFunctionResult('getLock', [BUYER_EVM, SELLER_EVM, USDT, trade.token_amount, `0x${trade.hashlock}`, trade.bsc_timelock, `0x${'ab'.repeat(32)}`, 1]); // still open
  await t.click('collect', '8');
  assert.deepEqual(t.log.sent.map(({ to, data }) => [to, data]), [[P.SWAP_CONTRACT, `0x84cc9dfb${'ef'.repeat(32)}${secret}`]]);
});

test('page: new trades offer USDT and wANET only (USDC is upgradeable by its issuer)', async () => {
  const offer = { id: '3', seller_wallet: SELLER, payout_address: SELLER_EVM, amount_ants: '1000000000', min_ants: '100000000', price_usd: '10.18', price_wanet: '1', assets: ['USDT', 'USDC', 'WANET'], sessions: 0 };
  const t = loadPage({ offers: [offer], wallet: WALLET });
  await t.open();
  const form = t.el('p2p-mount').innerHTML;
  assert.match(form, /<option value="USDT">USDT<\/option><option value="WANET">wANET \(BNB Chain\)<\/option><\/select>/);
  assert.doesNotMatch(form, /value="USDC"/);
  assert.doesNotMatch(t.el('p2p-offers').innerHTML, /usdc/i, 'nor shown on an older offer');
  for (const fn of t.el('p2p-offers').handlers.click) fn({ target: { closest: () => ({ dataset: { buy: '3' } }) } });
  assert.match(t.el('p2p-buy-asset').innerHTML, /value="USDT"/);
  assert.doesNotMatch(t.el('p2p-buy-asset').innerHTML, /USDC/, 'an older offer listing USDC is bought in USDT or wANET');
});

test('page: the offers list keeps what an amount and a payment token allow, in the chosen order, with each seller\'s record', async () => {
  const OTHER = 'ANET7F77E000F955530033FFE33B2E94D05A9586';
  const offer = (id, fields) => ({ payout_address: SELLER_EVM, price_wanet: null, assets: ['USDT'], sessions: 0, ...fields, id });
  const offers = [ // as the API orders them: the lowest USD price first
    offer('1', { seller_wallet: SELLER, price_usd: '10', amount_ants: '100000000', min_ants: '10000000', trades: 3, sessions: 1200, created_at: '2027-01-01T00:00:00Z' }),
    offer('2', { seller_wallet: OTHER, price_usd: '12', price_wanet: '0.9', assets: ['USDT', 'WANET'], amount_ants: '500000000', min_ants: '200000000', trades: null, created_at: '2027-01-02T00:00:00Z' }),
  ];
  const t = loadPage({ offers, wallet: WALLET });
  await t.open();
  const ids = () => [...t.el('p2p-offers').innerHTML.matchAll(/data-buy="(\d+)"/g)].map((m) => m[1]);
  const set = (id, value) => { for (const fn of t.el(id).handlers[id === 'p2p-f-amount' ? 'input' : 'change']) fn({ target: { value } }); };
  assert.deepEqual(ids(), ['1', '2']);
  const html = t.el('p2p-offers').innerHTML;
  assert.match(html, /Trades done: 3 · Sessions: 1,200/, 'the API\'s record');
  assert.match(html, /Sessions: 0<\/span>/, 'no trade count when the API could not read it, never a guessed 0');
  assert.doesNotMatch(html, /Trades done: 0/);
  set('p2p-f-amount', '3'); // within offer 2's limits only
  assert.deepEqual(ids(), ['2']);
  set('p2p-f-amount', '9');
  assert.match(t.el('p2p-offers').innerHTML, /No offers match\./);
  set('p2p-f-amount', '');
  set('p2p-f-asset', 'WANET');
  assert.deepEqual(ids(), ['2']);
  set('p2p-f-asset', '');
  set('p2p-f-sort', 'amount');
  assert.deepEqual(ids(), ['2', '1']);
  set('p2p-f-sort', 'new');
  assert.deepEqual(ids(), ['2', '1']);
  set('p2p-f-sort', 'price');
  assert.deepEqual(ids(), ['1', '2']);
});

test('page: with the producer down, the seller collects with the secret the follower shows sealed', async () => {
  const secret = '12'.repeat(32);
  const trade = {
    id: '8', offer_id: '3', role: 'seller', seller_wallet: SELLER, payout_address: SELLER_EVM, buyer_wallet: WALLET, buyer_evm: BUYER_EVM, asset: 'USDT',
    token_amount: '10180000000000000000', ants: '100000000', hashlock: sha256(secret), bsc_lock_id: 'ef'.repeat(32),
    bsc_timelock: Math.floor(Date.now() / 1000) + 40 * 3600, l1_lock_id: '57'.repeat(32), status: 'locked', preimage: null,
  };
  const t = loadPage({ trades: [trade] });
  const viaApi = t.page.fetch;
  t.page.fetch = async (url) => {
    if (url.startsWith('https://explorer.a-network.net/htlc/')) throw new TypeError('Failed to fetch');
    if (url === `https://anet-private-mainnet.onrender.com/htlc/${'57'.repeat(32)}`) return { status: 200, ok: true, json: async () => ({ id: '57'.repeat(32), status: 'claimed', preimage: secret }) };
    return viaApi(url);
  };
  await t.open();
  t.page.getLockResult = swap.encodeFunctionResult('getLock', [BUYER_EVM, SELLER_EVM, USDT, trade.token_amount, `0x${trade.hashlock}`, trade.bsc_timelock, `0x${'ab'.repeat(32)}`, 1]); // still open
  await t.click('collect', '8');
  assert.deepEqual(t.log.sent.map(({ to, data }) => [to, data]), [[P.SWAP_CONTRACT, `0x84cc9dfb${'ef'.repeat(32)}${secret}`]]);
});

test('page: once the keeper collected for the seller there is no Collect, and a late Collect sends nothing', async () => {
  const secret = '13'.repeat(32);
  const trade = {
    id: '8', offer_id: '3', role: 'seller', seller_wallet: SELLER, payout_address: SELLER_EVM, buyer_wallet: WALLET, buyer_evm: BUYER_EVM, asset: 'USDT',
    token_amount: '10180000000000000000', ants: '100000000', hashlock: sha256(secret), bsc_lock_id: 'ef'.repeat(32),
    bsc_timelock: Math.floor(Date.now() / 1000) + 40 * 3600, l1_lock_id: '58'.repeat(32), status: 'claimed', preimage: secret, keeper_tx: `0x${'cd'.repeat(32)}`,
  };
  const t = loadPage({ trades: [trade] });
  await t.open();
  assert.doesNotMatch(t.el('p2p-trades').innerHTML, /data-act="collect"/);
  assert.match(t.el('p2p-trades').innerHTML, /Payment collected/);
  // Before the API shows the keeper's claim, Collect reads the lock first: already claimed, so nothing is sent.
  const late = loadPage({ trades: [{ ...trade, keeper_tx: null }] });
  late.page.getLockResult = swap.encodeFunctionResult('getLock', [BUYER_EVM, SELLER_EVM, USDT, trade.token_amount, `0x${trade.hashlock}`, trade.bsc_timelock, `0x${'ab'.repeat(32)}`, 2]);
  await late.open();
  await late.click('collect', '8');
  assert.deepEqual(late.log.sent, []);
});

test('page: the buyer pays only a quote that matches the public offer, and saves its own wallet for the claim', async () => {
  const offer = { id: '3', seller_wallet: SELLER, payout_address: SELLER_EVM, amount_ants: '1000000000', min_ants: '100000000', price_usd: '10.18', price_wanet: null, assets: ['USDT'], sessions: 0 };
  const quote = {
    offer_id: '3', ants: '100000000', asset: 'USDT', swap_contract: P.SWAP_CONTRACT, token: P.TOKENS.USDT, amount: '10180000000000000000', recipient: SELLER_EVM,
    ref: `0x${WALLET.slice(4).toLowerCase()}${'3'.padStart(28, '0')}`, buyer_wallet: WALLET, vesting: false, min_timelock: Math.floor(Date.now() / 1000) + 60 * 3600,
  };
  const lockId = `0x${'ef'.repeat(32)}`;
  const answers = (call) => {
    if (call.data.startsWith('0xaf9e3a36')) return `0x${(BigInt(quote.amount) * 25n / 10000n).toString(16).padStart(64, '0')}`; // feeOf
    if (call.data.startsWith('0x70a08231') || call.data.startsWith('0xdd62ed3e')) return `0x${'ff'.repeat(32)}`; // balanceOf, allowance
    return null;
  };
  const lockedLog = swap.encodeEventLog('Locked', [lockId, SELLER_EVM, SELLER_EVM, USDT, quote.amount, `0x${'cd'.repeat(32)}`, 1, quote.ref]);

  // The API's quote pays another address than the public offer: nothing is sent, nothing is saved.
  const bad = loadPage({ offers: [offer], wallet: WALLET, apiContract: P.SWAP_CONTRACT, quote: { ...quote, recipient: BUYER_EVM } });
  bad.page.rpcAnswer = answers;
  await bad.open();
  await bad.buy('3', '1', 'USDT');
  assert.match(bad.el('p2p-buy-status').textContent, /recipient does not match the offer\. Nothing was sent/);
  assert.deepEqual([bad.log.sent, bad.records()], [[], {}]);

  const t = loadPage({ offers: [offer], wallet: WALLET, apiContract: P.SWAP_CONTRACT, quote });
  t.page.rpcAnswer = answers;
  t.page.receiptLogs = [{ address: P.SWAP_CONTRACT, topics: lockedLog.topics, data: lockedLog.data }];
  await t.open();
  await t.buy('3', '1', 'USDT');
  assert.equal(t.log.sent.length, 1, 'one transaction: the lock');
  assert.equal(t.log.sent[0].to, P.SWAP_CONTRACT);
  const [record] = Object.values(t.records());
  assert.deepEqual([record.wallet, record.ants, record.recipient, record.bsc_lock_id], [WALLET, '100000000', SELLER_EVM, 'ef'.repeat(32)]);
  assert.ok(record.timelock - Math.floor(Date.now() / 1000) <= 72 * 3600);

  // S4: the API registers the payment only from a finalized BNB Chain block; the page waits and tries again.
  const f = loadPage({ offers: [offer], wallet: WALLET, apiContract: P.SWAP_CONTRACT, quote });
  f.page.rpcAnswer = answers;
  f.page.receiptLogs = t.page.receiptLogs;
  f.page.setTimeout = (fn) => setImmediate(fn);
  const api = f.page.AnetAuth.api;
  let early = 2;
  f.page.AnetAuth.api = async (path, opts) => {
    if (path === '/p2p/trades' && early-- > 0) { f.log.api.push([path, opts && opts.body]); throw Object.assign(new Error('not final'), { body: { error: 'lock_not_final' } }); }
    return api(path, opts);
  };
  await f.open();
  await f.buy('3', '1', 'USDT');
  assert.equal(f.log.api.filter(([path]) => path === '/p2p/trades').length, 3, 'tried until final');
  assert.match(f.el('p2p-buy-status').textContent, /Payment locked/);
  assert.equal(f.log.sent.length, 1, 'paid once');
});

test('the secret goes out only for a lock an independent Layer 1 node shows the same; behind waits, different refuses', () => {
  const mine = { id: 'ab'.repeat(32), sender: SELLER, recipient: WALLET, amount_ants: 100000000, hashlock: 'cd'.repeat(32), expiry_height: 60_100, deadline: '2027-01-14T20:00:00Z', status: 'open', pending: false };
  assert.equal(P.sameLock(mine, { ...mine }), true);
  assert.equal(P.sameLock(mine, null), false, 'the follower has not verified that block yet');
  assert.equal(P.sameLock({ ...mine, status: 'claimed' }, { ...mine }), false, 'the follower is behind');
  assert.throws(() => P.sameLock(mine, { ...mine, amount_ants: 1 }), /disagree/);
  assert.throws(() => P.sameLock(mine, { ...mine, recipient: SELLER }), /disagree/);
  assert.throws(() => P.sameLock({ ...mine, status: 'claimed' }, { ...mine, status: 'refunded' }), /disagree/);
  // Two followers (Fly.io, then the standby): one that is down or behind does not block the other; any disagreement stops it.
  assert.equal(P.followersAgree(mine, [null, { ...mine }]), true, 'the first follower is down, the second confirms');
  assert.equal(P.followersAgree(mine, [{ ...mine, status: 'open' }, null]), true);
  assert.equal(P.followersAgree({ ...mine, status: 'claimed' }, [{ ...mine }, null]), false, 'behind everywhere: wait');
  assert.throws(() => P.followersAgree(mine, [{ ...mine }, { ...mine, amount_ants: 1 }]), /disagree/, 'one confirms, one disagrees: nothing is sent');
});

test('page: before block 60,000 an estimated date sits next to the pill, read from two blocks; none from 60,000', async () => {
  const t = loadPage({
    height: 50_713,
    blocks: {
      '/blocks?from=50713&to=50713': [{ block_height: 50_713, epoch_end: '2026-12-21T13:03:08Z' }],
      '/blocks?from=49713&to=49713': [{ block_height: 49_713, epoch_end: '2026-12-18T16:36:44Z' }],
    },
  });
  await t.open();
  assert.equal(t.el('p2p-eta').hidden, false);
  assert.match(t.el('p2p-eta-date').textContent, /^Estimated \S/);
  assert.equal(t.el('p2p-eta-detail').textContent, '9,287 blocks to go × 4.1 minutes, the average block time of the last 1,000 blocks.');

  const open = loadPage({});
  await open.open();
  assert.equal(open.el('p2p-eta').hidden, true);
  assert.equal(open.el('p2p-eta-date').textContent, '');
});

test('page: the market opens by itself at block 60,000 once its readiness review has passed (owner amendment, 28 Dec 2026)', async () => {
  const pill = async (trading, height) => { const t = loadPage({ trading, height, apiContract: P.SWAP_CONTRACT }); await t.open(); return t.el('p2p-state').textContent; };
  const closed = { open: false, swap_contract: P.SWAP_CONTRACT, activation_height: 60000 };
  assert.equal(await pill({ ...closed, ready: true, review: false }, 59_000), 'Opens at block 60,000');
  assert.equal(await pill({ ...closed, ready: false, review: true }, 59_000), 'Opens at block 60,000 after review');
  assert.equal(await pill({ ...closed, ready: true, review: false }, 59_999), 'Opening at block 60,000', 'the API is still verifying the height');
  assert.equal(await pill({ ...closed, ready: false, review: true }, 60_010), 'Opens after its readiness review');
  assert.equal(await pill({ open: true, ready: true, swap_contract: P.SWAP_CONTRACT }, 60_010), 'Live');
  assert.equal(await pill({ open: true, ready: true, swap_contract: P.SWAP_CONTRACT }, 59_000), 'Opens at block 60,000', 'never live before the block, whatever the API says');
  assert.equal(await pill({ open: true, ready: true, suspended: true, swap_contract: P.SWAP_CONTRACT }, 60_010), 'New trades paused', 'a suspension stops Buy only');
});

test('page: with no A Network account, ANET Core Wallet signs in alone; its token stays in this tab and goes as a Bearer to every P2P call', async () => {
  const proofs = [];
  const t = loadPage({ account: false, core: coreWallet(proofs), blocks: { [`/accounts/${SELLER}`]: { spendable_ants: 500_000_000 } } });
  await t.open();
  assert.match(t.el('p2p-account').innerHTML, /data-p2p="connect">Connect ANET Core Wallet</);
  assert.equal(t.el('p2p-trades-card').hidden, true);

  await t.tap('connect');
  assert.deepEqual(proofs, [['anet_auth_wallet_proof', PROOF]], 'the challenge is signed as the API gave it');
  assert.deepEqual(t.log.wallet.find(([, path]) => path === '/wallet/session'), ['POST', '/wallet/session', null, { auth: { action_type: 'anet_auth_wallet_proof', payload: PROOF, signature: 'sig' } }]);
  assert.equal(JSON.parse(t.tab.get('anet:p2p:wallet-session')).token, 'wallet-token');
  assert.ok(![...t.store.values()].some((v) => v.includes('wallet-token')), 'never in localStorage');
  const panel = t.el('p2p-account').innerHTML;
  for (const shown of ['ANET0F4B…CA44', '5 spendable', '0x56f460…2ed0', 'data-p2p="disconnect"']) assert.ok(panel.includes(shown), shown);
  assert.equal(t.el('p2p-trades-card').hidden, false);

  // The seller's payout address is the BNB Chain account connected here: shown, never typed.
  assert.match(t.el('p2p-sell-to').innerHTML, /0x56f460…2ed0/);
  assert.equal(t.el('p2p-sell-payout').hidden, true);
  Object.assign(t.el('p2p-sell-amount'), { value: '2' });
  Object.assign(t.el('p2p-sell-asset'), { value: 'USDT' });
  Object.assign(t.el('p2p-sell-price'), { value: '10.18' });
  await t.submit('p2p-sell');
  assert.deepEqual(t.log.wallet.find(([method, path]) => method === 'POST' && path === '/offers'), ['POST', '/offers', 'Bearer wallet-token',
    { amount_ants: '200000000', min_ants: '100000000', price_usd: '10.18', price_wanet: null, assets: ['USDT'], payout_address: SELLER_EVM }]);
  const calls = t.log.wallet.filter(([, path]) => !path.startsWith('/wallet/'));
  assert.deepEqual([...new Set(calls.map(([, path]) => path))], ['/me', '/trades/mine', '/offers']);
  assert.ok(calls.every(([, , bearer]) => bearer === 'Bearer wallet-token'));

  // A token the API no longer takes is forgotten, and the one button is back.
  t.page.p2pError = (path) => (path === '/me' ? [401, 'invalid_token'] : null);
  await t.open();
  assert.equal(t.tab.has('anet:p2p:wallet-session'), false);
  assert.match(t.el('p2p-account').innerHTML, /Connect ANET Core Wallet/);
  assert.equal(t.log.toasts.at(-1)[1], 'Your wallet session ended. Connect ANET Core Wallet again.');
});

test('page: without ANET Core Wallet the one primary button installs it from the Chrome Web Store; the account path stays', async () => {
  const store = 'https://chromewebstore.google.com/detail/anet-core-wallet/iphcabiclimmobjehlknfoommoiokbon';
  assert.ok(read('wallet/download.html').includes(store), 'the listing the wallet site links');
  const t = loadPage({ account: false });
  await t.open();
  const panel = t.el('p2p-account').innerHTML;
  assert.ok(panel.includes(`<a class="btn btn-primary" href="${store}" target="_blank" rel="noopener noreferrer">Install ANET Core Wallet</a>`));
  assert.equal(panel.match(/btn-primary/g).length, 1, 'one primary button');
  assert.match(panel, /data-p2p="account">Continue with A Network</);
});

test('page: the seller is never asked to sign a lock whose BNB Chain payment pays another address than their own', async () => {
  const ATTACKER = '0x9999999999999999999999999999999999999999';
  const hashlock = 'cd'.repeat(32);
  const onChain = Math.floor(Date.now() / 1000) + 50 * 3600;
  // An offer published with a stolen wallet session pays the thief: the trade and the buyer's lock agree, with each other only.
  const trade = {
    id: '11', offer_id: '5', role: 'seller', seller_wallet: SELLER, payout_address: ATTACKER, buyer_wallet: WALLET, buyer_evm: BUYER_EVM, asset: 'USDT',
    token_amount: '10180000000000000000', ants: '100000000', hashlock, bsc_lock_id: 'ef'.repeat(32), bsc_timelock: onChain + 22 * 3600, l1_lock_id: null, status: 'paid',
  };
  const lockTo = (recipient) => swap.encodeFunctionResult('getLock', [BUYER_EVM, recipient, USDT, trade.token_amount, `0x${hashlock}`, onChain, `0x${'ab'.repeat(32)}`, 1]);

  // Wallet mode: the seller's own address is the BNB Chain account connected in this browser.
  const w = loadPage({ account: false, core: coreWallet(), trades: [trade] });
  w.page.getLockResult = lockTo(ATTACKER);
  await w.open();
  await w.tap('connect');
  assert.match(w.el('p2p-trades').innerHTML, /This trade pays another address\. Do not approve it\./);
  assert.doesNotMatch(w.el('p2p-trades').innerHTML, /data-act="accept"/);
  await w.click('accept', '11');
  assert.deepEqual([w.log.signed, w.log.apiFetch], [[], []], 'no htlc_lock signature is requested');
  assert.equal(w.log.toasts.at(-1)[1], OTHER_PAYOUT);

  // Account mode: the payout address of the trade's offer.
  const offer = { id: '5', seller_wallet: SELLER, payout_address: SELLER_EVM, amount_ants: '1000000000', min_ants: '100000000', price_usd: '10.18', price_wanet: null, assets: ['USDT'], sessions: 0 };
  const a = loadPage({ trades: [trade], offers: [offer] });
  a.page.getLockResult = lockTo(ATTACKER);
  await a.open();
  await a.click('accept', '11');
  assert.deepEqual(a.log.signed, []);
  assert.equal(a.log.toasts.at(-1)[1], OTHER_PAYOUT);

  // Its own address: signed, once ANET Core Wallet holds the session's wallet, and registered with the wallet session.
  const core = coreWallet([], WALLET);
  const ok = loadPage({ account: false, core, trades: [{ ...trade, payout_address: SELLER_EVM }] });
  ok.page.getLockResult = lockTo(SELLER_EVM);
  await ok.open();
  core.address = SELLER;
  await ok.tap('connect');
  core.address = WALLET;
  await ok.click('accept', '11');
  assert.deepEqual(ok.log.signed, []);
  assert.equal(ok.log.toasts.at(-1)[1], 'Switch ANET Core Wallet to ANET0F4B…CA44, then try again.');
  core.address = SELLER;
  await ok.click('accept', '11');
  assert.equal(ok.log.signed.length, 1);
  assert.deepEqual(ok.log.apiFetch.map(([path]) => path), ['/htlc/lock']);
  assert.ok(ok.log.wallet.some(([method, path, bearer]) => method === 'POST' && path === '/trades/11/l1-lock' && bearer === 'Bearer wallet-token'));
});

test('page: the P2P API\'s error codes show as short, plain messages', async () => {
  for (const [code, text] of [
    ['invalid_signature', 'ANET Core Wallet’s signature was refused. Try again.'],
    ['payload_mismatch', 'The sign-in did not match. Try again.'],
    ['challenge_expired', 'The sign-in expired. Try again.'],
  ]) {
    const t = loadPage({ account: false, core: coreWallet() });
    t.page.p2pError = (path) => (path === '/wallet/session' ? [400, code] : null);
    await t.open();
    await t.tap('connect');
    assert.equal(t.el('p2p-connect-status').textContent, text, code);
    assert.equal(t.tab.size, 0, `${code}: nothing saved`);
  }
  const publish = async (t) => {
    Object.assign(t.el('p2p-sell-amount'), { value: '2' });
    Object.assign(t.el('p2p-sell-price'), { value: '10.18' });
    Object.assign(t.el('p2p-sell-asset'), { value: 'USDT' });
    await t.submit('p2p-sell');
    return t.el('p2p-sell-status').textContent;
  };
  for (const [status, code, text] of [
    [400, 'invalid_payout_address', 'This BNB Chain account cannot receive payments.'],
    [400, 'insufficient_unlocked', 'Not enough spendable ANET (L1).'],
    [400, 'insufficient_balance', 'Not enough ANET (L1).'],
    [503, 'temporarily_unavailable', 'P2P is busy. Try again in a minute.'],
  ]) {
    const t = loadPage({ account: false, core: coreWallet() });
    await t.open();
    await t.tap('connect');
    t.page.p2pError = (path) => (path === '/offers' ? [status, code] : null);
    assert.equal(await publish(t), text, code);
  }
  // The same words with an A Network account.
  const a = loadPage({});
  const api = a.page.AnetAuth.api;
  a.page.AnetAuth.api = async (path, opts) => {
    if (path === '/p2p/offers') throw Object.assign(new Error('insufficient_balance'), { status: 400, body: { error: 'insufficient_balance' } });
    return api(path, opts);
  };
  await a.open();
  assert.equal(await publish(a), 'Not enough ANET (L1).');
});

test('every (i) on the P2P tab opens a tip that dex.html holds', () => {
  const html = read('dex.html');
  const ids = [...read('assets/js/dex-p2p.js').matchAll(/tip\('(tip-[\w-]+)'/g)].map((m) => m[1]);
  assert.ok(ids.length >= 9, `tips found (${ids.length})`);
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), id);
});

/* ── The P2P tab in the visitor's language (anet-extension/lib/p2p-i18n.js and its language files) ── */

test('page: P2P speaks the device\'s language when offered, else English; a saved choice wins; the 🌐 picker remembers a new one', async () => {
  // The device's first offered language: Russian.
  const ru = loadPage({ apiContract: P.SWAP_CONTRACT, i18n: { langs: ['ru', 'ar'], languages: ['ru-RU', 'en-US'] } });
  await ru.open();
  assert.deepEqual([ru.el('tab-p2p').attrs.lang, ru.el('tab-p2p').attrs.dir], ['ru', 'ltr']);
  assert.equal(ru.el('p2p-state').textContent, 'Работает');
  assert.match(ru.el('p2p-mount').innerHTML, /<select class="p2p-lang-select" id="p2p-lang"[^>]*>/);
  assert.match(ru.el('p2p-mount').innerHTML, /<option value="ru" lang="ru" selected>Русский<\/option>/);
  assert.equal(ru.store.get('anet:p2p:lang'), undefined, 'the device\'s language is not saved as a choice');

  // The picker: Arabic, right to left, remembered in this browser.
  await ru.pickLanguage('ar');
  assert.equal(ru.store.get('anet:p2p:lang'), 'ar');
  assert.deepEqual([ru.el('tab-p2p').attrs.lang, ru.el('tab-p2p').attrs.dir], ['ar', 'rtl']);
  assert.equal(ru.el('p2p-state').textContent, 'مباشر');

  // A language whose file does not load: an error in the current language, the picker back on it, nothing saved.
  await ru.pickLanguage('ja');
  assert.deepEqual(ru.log.toasts.at(-1), ['error', 'تعذّر تحميل هذه اللغة. حاول مرة أخرى.']);
  assert.deepEqual([ru.el('p2p-lang').value, ru.store.get('anet:p2p:lang'), ru.el('tab-p2p').attrs.lang], ['ar', 'ar', 'ar']);

  // The saved choice wins over the device's language.
  const saved = loadPage({ i18n: { langs: ['ru', 'fil'], languages: ['ru-RU'], saved: 'fil' } });
  await saved.open();
  assert.deepEqual([saved.el('tab-p2p').attrs.lang, saved.el('tab-p2p').attrs.dir], ['fil', 'ltr']);
  assert.match(saved.el('p2p-mount').innerHTML, /<option value="fil" lang="fil" selected>/);

  // A device language that is not offered (German): English, the words of before.
  const de = loadPage({ apiContract: P.SWAP_CONTRACT, i18n: { langs: ['ru'], languages: ['de-DE', 'de'] } });
  await de.open();
  assert.deepEqual([de.el('tab-p2p').attrs.lang, de.el('tab-p2p').attrs.dir], ['en', 'ltr']);
  assert.equal(de.el('p2p-state').textContent, 'Live');
  assert.match(de.el('p2p-mount').innerHTML, /<option value="en" lang="en" selected>English<\/option>/);

  // Without the dictionary (it did not load): English, and no picker.
  const none = loadPage({ apiContract: P.SWAP_CONTRACT });
  await none.open();
  assert.equal(none.el('p2p-state').textContent, 'Live');
  assert.doesNotMatch(none.el('p2p-mount').innerHTML, /p2p-lang-select/);
});

test('page: in another language the seller\'s payout check is unchanged: the warning translated, its English original kept, nothing signed', async () => {
  const ATTACKER = '0x9999999999999999999999999999999999999999';
  const hashlock = 'cd'.repeat(32);
  const onChain = Math.floor(Date.now() / 1000) + 50 * 3600;
  const trade = {
    id: '11', offer_id: '5', role: 'seller', seller_wallet: SELLER, payout_address: ATTACKER, buyer_wallet: WALLET, buyer_evm: BUYER_EVM, asset: 'USDT',
    token_amount: '10180000000000000000', ants: '100000000', hashlock, bsc_lock_id: 'ef'.repeat(32), bsc_timelock: onChain + 22 * 3600, l1_lock_id: null, status: 'paid',
  };
  const translated = {
    fil: 'Ang trade na ito ay nagbabayad sa ibang address. Huwag itong aprubahan.',
    ar: 'هذه الصفقة تدفع إلى عنوان آخر. لا توافق عليها.',
  };
  for (const [code, text] of Object.entries(translated)) {
    const w = loadPage({ account: false, core: coreWallet(), trades: [trade], i18n: { langs: [code], languages: [code] } });
    w.page.getLockResult = swap.encodeFunctionResult('getLock', [BUYER_EVM, ATTACKER, USDT, trade.token_amount, `0x${hashlock}`, onChain, `0x${'ab'.repeat(32)}`, 1]);
    await w.open();
    await w.tap('connect');
    const html = w.el('p2p-trades').innerHTML;
    assert.ok(html.includes(text), `${code}: the warning in the language`);
    assert.ok(html.includes(`<span class="p2p-en" lang="en" dir="ltr">${OTHER_PAYOUT}</span>`), `${code}: and in English under it`);
    assert.doesNotMatch(html, /data-act="accept"/, code);
    await w.click('accept', '11');
    assert.deepEqual([w.log.signed, w.log.apiFetch], [[], []], `${code}: no htlc_lock signature is requested`);
    assert.equal(w.log.toasts.at(-1)[1], text, code);
  }
});

test('page: in another language a quote that does not match the offer still sends nothing, and says why in that language', async () => {
  const offer = { id: '3', seller_wallet: SELLER, payout_address: SELLER_EVM, amount_ants: '1000000000', min_ants: '100000000', price_usd: '10.18', price_wanet: null, assets: ['USDT'], sessions: 0 };
  const quote = {
    offer_id: '3', ants: '100000000', asset: 'USDT', swap_contract: P.SWAP_CONTRACT, token: P.TOKENS.USDT, amount: '10180000000000000000', recipient: BUYER_EVM,
    ref: `0x${WALLET.slice(4).toLowerCase()}${'3'.padStart(28, '0')}`, buyer_wallet: WALLET, vesting: false, min_timelock: Math.floor(Date.now() / 1000) + 60 * 3600,
  };
  const t = loadPage({ offers: [offer], wallet: WALLET, apiContract: P.SWAP_CONTRACT, quote, i18n: { langs: ['ru'], languages: ['ru'] } });
  t.page.rpcAnswer = (call) => {
    if (call.data.startsWith('0xaf9e3a36')) return `0x${(BigInt(quote.amount) * 25n / 10000n).toString(16).padStart(64, '0')}`;
    if (call.data.startsWith('0x70a08231') || call.data.startsWith('0xdd62ed3e')) return `0x${'ff'.repeat(32)}`;
    return null;
  };
  await t.open();
  await t.buy('3', '1', 'USDT');
  assert.equal(t.el('p2p-buy-status').textContent, 'Поле «получатель» котировки не совпадает с предложением. Ничего не отправлено.');
  assert.deepEqual([t.log.sent, t.records()], [[], {}]);
});

/* ── Testnet (2 Jan 2027): the same market on test tokens, its own pinned contract, API, Layer 1 and BNB Chain ── */

const TESTNET = P.NETWORKS.testnet;
const TESTNET_LIVE = { open: true, network: 'testnet', swap_contract: TESTNET.swap };
const settled = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };

test('testnet: its own pinned contract and tUSDT, the same quote and lock checks, and its lock names BNB Chain testnet; mainnet unchanged', () => {
  const T = P.testnet;
  assert.deepEqual([TESTNET.swap, { ...TESTNET.tokens }, [...TESTNET.assets]], ['0x0313fd9a10eb3accf835dbe2c432e131e4a8251c', { USDT: '0xd87c0838a0bc87290fa1568687c3c657327d5575', WANET: '0xad5779b97baea8d8998aac4d1d633d9d64020485' }, ['USDT', 'WANET']]);
  assert.deepEqual([TESTNET.api, TESTNET.l1, TESTNET.chainId, TESTNET.bsc, TESTNET.aip5], ['https://api.a-network.net/p2p-testnet', 'https://testnet.a-network.net', 'anet-testnet-1', 97, 0]);
  const M = P.NETWORKS.mainnet;
  assert.deepEqual([M.swap, M.tokens, M.api, M.l1, M.chainId, M.bsc, M.aip5, M.secretsKey, M.sessionKey],
    [P.SWAP_CONTRACT, P.TOKENS, P2P, 'https://explorer.a-network.net', 'anet-private-mainnet-1', 56, 60_000, 'anet:p2p:secrets', 'anet:p2p:wallet-session']);

  const offer = { id: '3', payout_address: SELLER_EVM, price_usd: '10.18' };
  const quote = {
    swap_contract: TESTNET.swap, offer_id: '3', asset: 'USDT', ants: String(ANET), token: TESTNET.tokens.USDT, recipient: SELLER_EVM,
    amount: String(P.payment(offer, 'USDT', ANET)), buyer_wallet: WALLET, ref: `0x${P.swapRef(WALLET, '3')}`, min_timelock: NOW,
  };
  assert.equal(T.quoteTimelock(quote, offer, 'USDT', ANET, WALLET, NOW), NOW + 72 * 3600);
  assert.throws(() => T.quoteTimelock({ ...quote, swap_contract: P.SWAP_CONTRACT }, offer, 'USDT', ANET, WALLET, NOW), /swap contract does not match/);
  assert.throws(() => T.quoteTimelock({ ...quote, token: P.TOKENS.USDT }, offer, 'USDT', ANET, WALLET, NOW), /token does not match/);
  assert.throws(() => P.quoteTimelock(quote, offer, 'USDT', ANET, WALLET, NOW), /swap contract does not match/, 'mainnet never pays a testnet quote');

  const trade = { asset: 'USDT', payout_address: SELLER_EVM, hashlock: 'cd'.repeat(32), token_amount: '5' };
  const lock = { state: 'open', recipient: SELLER_EVM, token: TESTNET.tokens.USDT, amount: 5n, hashlock: 'cd'.repeat(32), timelock: NOW + 50 * 3600 };
  assert.equal(T.acceptTimelock(trade, lock, NOW), NOW + 50 * 3600);
  assert.throws(() => T.acceptTimelock(trade, { ...lock, token: P.TOKENS.USDT }, NOW), /does not match/);
  assert.throws(() => P.acceptTimelock(trade, lock, NOW), /does not match/, 'mainnet never locks for a tUSDT payment');
  assert.throws(() => T.acceptTimelock({ ...trade, asset: 'WANET' }, lock, NOW), /does not match/, 'tUSDT only');

  const t = { id: '7', buyer_wallet: WALLET, ants: '100000000', hashlock: 'cd'.repeat(32), bsc_timelock: 1_800_000_000, bsc_lock_id: 'ef'.repeat(32) };
  assert.equal(T.htlcPayload(SELLER, t, 10, TESTNET.swap).counter.chain, 'bnb-97');
  assert.equal(P.htlcPayload(SELLER, t, 10, P.SWAP_CONTRACT).counter.chain, 'bnb-56');
});

test('page: Mainnet unless Testnet was chosen in this browser; the choice is remembered, the testnet shows its banner, nothing carries over', async () => {
  const t = loadPage({ account: false, core: coreWallet() });
  await t.open();
  assert.deepEqual([t.el('p2p-net-mainnet').attrs['aria-pressed'], t.el('p2p-net-testnet').attrs['aria-pressed'], t.el('p2p-testnet').hidden], ['true', 'false', true]);
  assert.ok(t.log.fetch.some(([, url]) => url === `${P2P}/offers`));
  assert.ok(!t.log.fetch.some(([, url]) => /testnet/.test(url)), 'nothing of the testnet on mainnet');
  assert.match(t.el('p2p-account').innerHTML, /Continue with A Network/);

  await t.tap('testnet');
  assert.equal(t.store.get('anet:p2p:net'), 'testnet');
  assert.deepEqual([t.el('p2p-net-testnet').attrs['aria-pressed'], t.el('p2p-net-mainnet').attrs['aria-pressed'], t.el('p2p-testnet').hidden], ['true', 'false', false]);
  assert.match(t.el('p2p-mount').innerHTML, /Testnet: practice only, tokens have no value/);
  assert.ok(t.log.fetch.some(([, url]) => url === `${P2P_TEST}/offers`) && t.log.fetch.some(([, url]) => url === 'https://testnet.a-network.net/health'));
  assert.doesNotMatch(t.el('p2p-account').innerHTML, /Continue with A Network/, 'ANET Core Wallet alone on the testnet');
  assert.equal(t.el('p2p-sell-asset').innerHTML, '<option value="USDT">tUSDT</option><option value="WANET">twANET</option>');

  const again = loadPage({ account: false, core: coreWallet(), net: 'testnet' });
  await again.open();
  assert.equal(again.el('p2p-testnet').hidden, false, 'the next visit starts on the testnet');
  assert.ok(again.log.fetch.some(([, url]) => url === `${P2P_TEST}/offers`) && !again.log.fetch.some(([, url]) => url === `${P2P}/offers`));
  await again.tap('mainnet');
  assert.deepEqual([again.store.get('anet:p2p:net'), again.el('p2p-testnet').hidden], ['mainnet', true]);
});

test('page: the testnet is live with no block 60,000 wait, only while the API names the testnet and its pinned contract', async () => {
  const offers = [{ id: '3', seller_wallet: SELLER, payout_address: SELLER_EVM, price_usd: '1', price_wanet: null, amount_ants: '500000000', min_ants: '100000000', assets: ['USDT'] }];
  for (const [trading, pill] of [
    [TESTNET_LIVE, 'Live'],
    [{ ...TESTNET_LIVE, tokens: { USDT: '0xd87C0838a0bC87290FA1568687c3c657327d5575', USDC: '0x322a1eb1dad1c1f41859941794f12c5253df2037' } }, 'Live'],
    [{ ...TESTNET_LIVE, tokens: { USDT: P.TOKENS.USDT } }, 'Not open yet'], // another tUSDT than the pinned one
    [{ ...TESTNET_LIVE, swap_contract: P.SWAP_CONTRACT }, 'Not open yet'], // mainnet's contract
    [{ open: true, swap_contract: TESTNET.swap }, 'Not open yet'], // names no network: not the testnet's API
    [{ ...TESTNET_LIVE, open: false }, 'Not open yet'],
    [{ ...TESTNET_LIVE, suspended: true }, 'New trades paused'],
  ]) {
    const t = loadPage({ account: false, core: coreWallet(), net: 'testnet', trading, offers, height: 12 });
    await t.open();
    assert.equal(t.el('p2p-state').textContent, pill, JSON.stringify(trading));
    assert.equal(/data-buy="3">/.test(t.el('p2p-offers').innerHTML), pill === 'Live', `Buy ${JSON.stringify(trading)}`);
    assert.equal(t.el('p2p-eta').hidden, true, 'no opening date on the testnet');
  }
  // Mainnet: live with the API's own tokens (as it lists them today); an API that names the testnet is not mainnet's market.
  const main = loadPage({ account: false, core: coreWallet(), trading: { ...TESTNET_LIVE, swap_contract: P.SWAP_CONTRACT }, offers });
  await main.open();
  assert.notEqual(main.el('p2p-state').textContent, 'Live');
  const live = loadPage({ account: false, core: coreWallet(), trading: { open: true, swap_contract: P.SWAP_CONTRACT, tokens: { ...P.TOKENS } }, offers });
  await live.open();
  assert.equal(live.el('p2p-state').textContent, 'Live');
});

test('page: on the testnet ANET Core Wallet signs in for the testnet\'s chain, asked by name; a wallet that signs mainnet\'s is refused', async () => {
  const proofs = [];
  const t = loadPage({ account: false, core: coreWallet(proofs), net: 'testnet', trading: TESTNET_LIVE });
  await t.open();
  await t.tap('connect');
  assert.deepEqual(JSON.parse(JSON.stringify(proofs[0])), ['signAction', { actionType: 'anet_auth_wallet_proof', payload: PROOF, chainId: 'anet-testnet-1' }]);
  assert.ok(t.log.fetch.some(([method, url]) => method === 'POST' && url === `${P2P_TEST}/wallet/session`), 'the testnet\'s API');
  assert.equal(JSON.parse(t.tab.get('anet:p2p:testnet:wallet-session')).token, 'wallet-token');
  assert.equal(t.tab.get('anet:p2p:wallet-session'), undefined, 'mainnet\'s session untouched');
  // BNB Chain testnet in the browser wallet: switched to, added first when the wallet does not know it.
  assert.deepEqual(t.log.evm.map(([method, p]) => [method, p.chainId]), [['wallet_switchEthereumChain', '0x61'], ['wallet_addEthereumChain', '0x61']]);
  assert.deepEqual(JSON.parse(JSON.stringify(t.log.evm[1][1])), {
    chainId: '0x61', chainName: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
    rpcUrls: ['https://bsc-testnet-rpc.publicnode.com'], blockExplorerUrls: ['https://testnet.bscscan.com'],
  });

  const old = coreWallet([]);
  old.chain = 'anet-private-mainnet-1'; // an ANET Core Wallet from before the testnet
  const u = loadPage({ account: false, core: old, net: 'testnet', trading: TESTNET_LIVE });
  await u.open();
  await u.tap('connect');
  assert.ok(!u.log.fetch.some(([method, url]) => method === 'POST' && url.endsWith('/wallet/session')), 'no session asked for');
  assert.equal(u.tab.get('anet:p2p:testnet:wallet-session'), undefined);
  assert.equal(u.el('p2p-connect-status').textContent, 'Update ANET Core Wallet to use the testnet.');

  // The testnet's API not answering sign-in yet: no A Network account to fall back on there.
  const down = loadPage({ account: false, core: coreWallet([]), net: 'testnet' });
  down.page.p2pError = (path) => (path === '/wallet/challenge' ? [404, 'not_found'] : null);
  await down.open();
  await down.tap('connect');
  assert.equal(down.el('p2p-connect-status').textContent, 'Wallet sign-in is unavailable right now. Try again later.');
});

test('page: on the testnet the buyer pays tUSDT into the testnet contract, on BNB Chain testnet only, and keeps the secret with the testnet\'s', async () => {
  const offer = { id: '3', seller_wallet: SELLER, payout_address: SELLER_EVM, amount_ants: '1000000000', min_ants: '100000000', price_usd: '1', price_wanet: null, assets: ['USDT'] };
  const quote = {
    offer_id: '3', ants: '100000000', asset: 'USDT', swap_contract: TESTNET.swap, token: TESTNET.tokens.USDT, amount: '1000000000000000000', recipient: SELLER_EVM,
    ref: `0x${P.swapRef(WALLET, '3')}`, buyer_wallet: WALLET, vesting: false, min_timelock: Math.floor(Date.now() / 1000) + 60 * 3600,
  };
  const lockedLog = swap.encodeEventLog('Locked', [`0x${'ef'.repeat(32)}`, BUYER_EVM, SELLER_EVM, TESTNET.tokens.USDT, quote.amount, `0x${'cd'.repeat(32)}`, 1, quote.ref]);
  const t = loadPage({ account: false, core: coreWallet([], WALLET), wallet: WALLET, net: 'testnet', trading: TESTNET_LIVE, offers: [offer], quote, height: 12 });
  t.page.rpcAnswer = (call) => {
    if (call.data.startsWith('0xaf9e3a36')) return `0x${(BigInt(quote.amount) * 25n / 10000n).toString(16).padStart(64, '0')}`; // feeOf
    if (call.data.startsWith('0x70a08231') || call.data.startsWith('0xdd62ed3e')) return `0x${'ff'.repeat(32)}`; // balanceOf, allowance
    return null;
  };
  t.page.receiptLogs = [{ address: TESTNET.swap, topics: lockedLog.topics, data: lockedLog.data }];
  await t.open();
  await t.tap('connect');
  await t.buy('3', '1', 'USDT');
  assert.match(t.el('p2p-buy-status').textContent, /Payment locked/);
  assert.deepEqual(t.log.sent.map((tx) => [tx.to, tx.chainId]), [[TESTNET.swap, '0x61']], 'the lock, naming BNB Chain testnet');
  assert.ok(t.log.chains.length && t.log.chains.every((chain) => chain === 97), 'BNB Chain testnet reads only');
  const secrets = JSON.parse(t.store.get('anet:p2p:testnet:secrets'));
  assert.deepEqual(Object.values(secrets).map((r) => [r.contract, r.token, r.bsc_lock_id]), [[TESTNET.swap, TESTNET.tokens.USDT, 'ef'.repeat(32)]]);
  assert.equal(t.store.get('anet:p2p:secrets'), undefined, 'mainnet\'s secrets untouched');
  assert.ok(t.log.wallet.some(([method, path, bearer]) => method === 'POST' && path === '/trades' && bearer === 'Bearer wallet-token'));
  assert.deepEqual(t.log.api, [], 'no A Network account on the testnet');
});

test('page: on the testnet the seller\'s lock is signed for the testnet, names BNB Chain testnet, and goes to the testnet\'s node', async () => {
  const hashlock = 'cd'.repeat(32);
  const onChain = Math.floor(Date.now() / 1000) + 50 * 3600;
  const trade = {
    id: '7', offer_id: '3', role: 'seller', seller_wallet: SELLER, payout_address: SELLER_EVM, buyer_wallet: WALLET, asset: 'USDT', token_amount: '1000000000000000000',
    ants: '100000000', hashlock, bsc_lock_id: 'ef'.repeat(32), bsc_timelock: onChain + 22 * 3600, l1_lock_id: null, status: 'paid',
  };
  const proofs = [];
  const t = loadPage({
    account: false, core: coreWallet(proofs), net: 'testnet', trading: TESTNET_LIVE, trades: [trade], height: 12,
    blocks: { [`/accounts/${SELLER}`]: { spendable_ants: 900000000 }, '/network/fee': { active: true, fixed_fee_ants: 25000, fee_routes: ['htlc_lock'] } },
  });
  t.page.getLockResult = swap.encodeFunctionResult('getLock', [BUYER_EVM, SELLER_EVM, TESTNET.tokens.USDT, trade.token_amount, `0x${hashlock}`, onChain, `0x${'ab'.repeat(32)}`, 1]);
  await t.open();
  await t.tap('connect');
  assert.match(t.el('p2p-trades').innerHTML, /data-act="accept"/);
  await t.click('accept', '7');
  const lock = proofs.find(([method, p]) => method === 'signAction' && p.actionType === 'htlc_lock')[1];
  assert.equal(lock.chainId, 'anet-testnet-1');
  assert.deepEqual(JSON.parse(JSON.stringify(lock.payload.counter)), { chain: 'bnb-97', contract: TESTNET.swap, lock: `0x${'ef'.repeat(32)}`, trade: '7' });
  assert.equal(lock.payload.network_fee_ants, 25000, 'the testnet node\'s network fee');
  const fee = proofs.find(([method]) => method === 'signTransfer')[1];
  assert.deepEqual([fee.chainId, fee.broadcast, fee.to], ['anet-testnet-1', false, P.WALLET_FEE_ADDRESS]);
  const posts = t.log.fetch.filter(([method]) => method === 'POST').map(([, url]) => url);
  assert.ok(posts.includes('https://testnet.a-network.net/htlc/lock') && posts.includes('https://testnet.a-network.net/transactions'), posts.join(' '));
  assert.ok(posts.includes(`${P2P_TEST}/trades/7/l1-lock`));
  assert.deepEqual([t.log.apiFetch, t.log.signed, t.log.feeSigned], [[], [], []], 'dex.js signs and sends nothing on the testnet');
  assert.ok(t.log.chains.every((chain) => chain === 97));
  assert.equal(t.log.toasts.at(-1)[1], 'ANET (L1) locked for the buyer');
});

test('page: Get test tokens asks both faucets for the wallets connected here and says what happened; mainnet has none', async () => {
  const asked = [];
  const faucet = (answer) => (url, body) => { asked.push([url, body]); return answer(url); };
  const t = loadPage({ account: false, core: coreWallet(), net: 'testnet', faucet: faucet((url) => [url.endsWith('/faucet/testnet') ? 202 : 200, {}]) });
  await t.open();
  await t.tap('faucet');
  assert.deepEqual(asked, [['https://api.a-network.net/faucet/testnet', { address: SELLER }], [`${P2P_TEST}/faucet`, { evm_address: SELLER_EVM }]]);
  assert.equal(t.el('p2p-faucet-status').textContent, 'Test tokens sent. They arrive shortly.');
  assert.equal(t.el('p2p-faucet').disabled, false);

  for (const [answer, said] of [
    [() => [429, { error: 'address_limit' }], 'You already got test tokens. Try again tomorrow.'],
    [(url) => (url.endsWith('/faucet/testnet') ? [429, { error: 'address_limit' }] : [200, {}]), 'Test tokens sent. They arrive shortly.'],
    [() => [503, { error: 'unavailable' }], 'The faucet is not available right now. Try again later.'],
  ]) {
    const u = loadPage({ account: false, core: coreWallet(), net: 'testnet', faucet: faucet(answer) });
    await u.open();
    await u.tap('faucet');
    assert.equal(u.el('p2p-faucet-status').textContent, said);
  }
  const before = asked.length;
  const m = loadPage({ account: false, core: coreWallet(), faucet: faucet(() => [200, {}]) });
  await m.open();
  await m.tap('faucet');
  assert.equal(asked.length, before, 'no faucet on mainnet');
});

test('page: each network keeps its own secrets; a testnet secret file goes back to the testnet\'s', async () => {
  const t = loadPage({ account: false, core: coreWallet() });
  await t.open();
  const file = (secret, extra) => ({ text: async () => JSON.stringify({ kind: 'anet-p2p-secret', secret, hashlock: sha256(secret), ...extra }) });
  const load = async (f) => { for (const fn of t.el('p2p-import').handlers.change) await fn({ target: { files: [f], value: '' } }); await settled(); };
  await load(file('11'.repeat(32), { network: 'testnet' }));
  await load(file('22'.repeat(32)));
  assert.deepEqual(Object.keys(JSON.parse(t.store.get('anet:p2p:testnet:secrets'))), [sha256('11'.repeat(32))]);
  assert.deepEqual(Object.keys(t.records()), [sha256('22'.repeat(32))], 'mainnet\'s: files that name no network');
});
