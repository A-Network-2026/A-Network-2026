// dex.js wallet safety: no recovery-phrase import on the website, the fixed network fee in signed
// DEX payloads, ANET Auth app signing gated by the wallet proof, and the external-wallet controls.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadModules } from './harness.mjs';

const WALLET = 'ANET' + 'AB12'.repeat(9);
const FEE_ACTIVE = { active: true, fixed_fee_ants: 25000, legacy_min_fee_ants: 1000, payload_key: 'network_fee_ants', fee_routes: ['dex_swap'] };

// dex.js + anet-auth.js + the legacy wallet module, headless, with a recording fetch stub.
// `answer(url, init)`: a response for some URLs ({ status, body }), else { ok: true }.
function bootDex(feeInfo, answer = () => null) {
  const calls = [];
  const ctx = loadModules({
    solana: false, rpc: false, dex: false, wallet: true,
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/network/fee')) return { ok: true, status: 200, json: async () => feeInfo };
      const custom = answer(String(url), init || {});
      if (custom) return { ok: custom.status < 400, status: custom.status, json: async () => custom.body };
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });
  ctx.sessionStorage = ctx.localStorage;
  vm.runInContext(read('assets/js/anet-auth.js'), ctx, { filename: 'anet-auth.js' });
  vm.runInContext(read('assets/js/dex.js'), ctx, { filename: 'dex.js' });
  return { ctx, calls, run: (code) => vm.runInContext(code, ctx) };
}

const swap = (ctx) => ctx.executeSwap({ trader: WALLET.toLowerCase(), tokenSymbol: 'usdt', amountIn: '100000000', anetToToken: true, minAmountOut: '5' });
const postBody = (calls, path) => JSON.parse(calls.find((c) => c.url.endsWith(path)).init.body);

test('dex.js no longer asks for, validates or stores a seed phrase / private key', () => {
  const src = read('assets/js/dex.js');
  for (const needle of [
    'anet-secret-input', 'Seed phrase or private key', 'Paste your A Network seed phrase', 'paste it above',
    'importSecret(', 'previewAddress(', 'submitAnetImport', 'anetPreviewAddress', 'anet-persist-check',
    'submitCreateNewAnetWallet', 'Generate New Wallet',
  ]) {
    assert.ok(!src.includes(needle), `dex.js still contains "${needle}"`);
  }
  assert.doesNotMatch(src, /<textarea/i, 'no free-text secret field in the DEX wallet modal');
  const page = read('domains.html') + read('assets/js/domains.js');
  for (const needle of ['dn-secret', 'dn-import', 'Seed phrase or private key', 'importSecret(']) {
    assert.ok(!page.includes(needle), `the .ant names page still contains "${needle}"`);
  }
});

test('signed DEX payloads carry network_fee_ants while active; the request body is unchanged', async () => {
  const { ctx, calls, run } = bootDex(FEE_ACTIVE);
  const signed = [];
  ctx.anet = { isAnet: true, signAction: async (type, payload) => { signed.push({ type, payload }); return { wallet: WALLET, payload, signature: 'sig' }; } };
  run(`state.anetWallet.address = '${WALLET}'; state.anetWallet.viaExtension = true;`);
  await swap(ctx);
  assert.equal(signed.length, 1);
  assert.equal(signed[0].type, 'dex_swap');
  assert.equal(signed[0].payload.network_fee_ants, 25000);
  assert.equal(signed[0].payload.trader, WALLET);
  const body = postBody(calls, '/dex/swap/execute');
  assert.equal('network_fee_ants' in body, false, 'request body is otherwise unchanged');
  assert.equal(body.auth.payload.network_fee_ants, 25000);

  const before = bootDex({ ...FEE_ACTIVE, active: false });
  const signedBefore = [];
  before.ctx.anet = { isAnet: true, signAction: async (type, payload) => { signedBefore.push(payload); return { wallet: WALLET, payload }; } };
  before.run(`state.anetWallet.address = '${WALLET}'; state.anetWallet.viaExtension = true;`);
  await swap(before.ctx);
  assert.equal('network_fee_ants' in signedBefore[0], false, 'absent before activation');
});

test('ANET Auth: no transaction is signed before the wallet proof; afterwards the app signs it', async () => {
  const { ctx, calls, run } = bootDex(FEE_ACTIVE);
  const requests = [];
  ctx.AnetAuth.session = () => ({ accessToken: 'token', sub: 'user-1', expiresAt: Date.now() + 600000, clientId: 'anet-dex' });
  ctx.AnetAuth.requestAppSignature = async (body, opts) => {
    requests.push(body);
    opts.onCreated({ id: 'req-1', deep_link: 'anetwork://sign?request=req-1', expires_at: new Date(Date.now() + 300000).toISOString() });
    return { wallet: WALLET, nonce: 1, timestamp: new Date().toISOString(), chain_id: 'anet-private-mainnet-1', payload: body.payload, signature: 'sig', action_hash: 'hash' };
  };
  run(`state.anetWallet.address = '${WALLET}'; state.anetWallet.viaAuth = true; state.anetAuth.signedIn = true; state.anetAuth.wallet = '${WALLET}';`);

  await assert.rejects(swap(ctx), /Verify you own this wallet/);
  assert.equal(requests.length, 0, 'signing in alone never creates a signing request');
  assert.equal(calls.some((c) => c.url.endsWith('/dex/swap/execute')), false);

  run('state.anetAuth.proven = true;');
  await swap(ctx);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].kind, 'action');
  assert.equal(requests[0].action_type, 'dex_swap');
  assert.equal(requests[0].payload.network_fee_ants, 25000);
  assert.match(requests[0].summary, /Swap 1 ANET for USDT · Network fee: 0\.00025 ANET \(25,000 ANTS\)/);
  const body = postBody(calls, '/dex/swap/execute');
  assert.equal(body.auth.signature, 'sig', 'the app-signed auth is submitted as returned');
  assert.deepEqual(body.auth.payload, JSON.parse(JSON.stringify(requests[0].payload)));
});

test('ANET Auth: the account wallet comes from /oauth/userinfo; wallet_verified restores the proof', async () => {
  const { ctx, run } = bootDex(FEE_ACTIVE);
  ctx.AnetAuth.session = () => ({ accessToken: 'token', sub: 'user-1', expiresAt: Date.now() + 600000, clientId: 'anet-dex' });
  const paths = [];
  let verified = false;
  ctx.AnetAuth.api = async (path) => { paths.push(path); return { sub: 'user-1', wallet_address: WALLET.toLowerCase(), wallet_verified: verified, badge: 'none' }; };

  await ctx.loadAnetAuthAccount();
  assert.deepEqual(paths, ['/oauth/userinfo']);
  assert.equal(run('state.anetWallet.address'), WALLET, 'no manual address entry');
  assert.equal(run('state.anetWallet.viaAuth'), true);
  assert.equal(run('anetSignerReady()'), false, 'signed in but not yet proven');

  verified = true;
  await ctx.loadAnetAuthAccount();
  assert.equal(run('state.anetAuth.proven'), true);
  assert.equal(run('anetSignerReady()'), true);
});

test('external-wallet disconnect', async () => {
  const { ctx, run } = bootDex(FEE_ACTIVE);
  assert.equal(ctx.metaMaskDappUrl, undefined, 'no MetaMask-specific deep link any more');

  const methods = [];
  ctx.ethereum = { request: async ({ method }) => { methods.push(method); throw new Error('Unsupported method'); } };
  run(`state.evmWallet.address = '0x9c7c1058fdc9b710f688ecb7562924d9ae771417'; state.evmWallet.chainId = 56;`);
  await ctx.disconnectEvmWallet();
  assert.deepEqual(methods, ['wallet_revokePermissions'], 'revocation is attempted and its error ignored');
  assert.equal(run('state.evmWallet.address'), '');
  assert.equal(ctx.evmUserDisconnected(), true, 'session restore stays off until the user connects again');
});

test('standardPhrase offers the lowercase single-spaced form only when it opens a different wallet', () => {
  const W = loadModules({ solana: false, rpc: false, dex: false, wallet: true }).AnetWallet;
  assert.equal(W.standardPhrase('apple banana cherry'), '');
  assert.equal(W.standardPhrase('  Apple  banana\tcherry '), 'apple banana cherry');
  assert.equal(W.standardPhrase('0x' + 'ab'.repeat(32)), '', 'private keys are never normalized');
  assert.notEqual(W.previewAddress('Apple banana cherry'), W.previewAddress('apple banana cherry'));
  assert.equal(W.previewAddress('  apple banana cherry '), W.previewAddress('apple banana cherry'), 'outer spaces never mattered');
});

test('the BNB / ETH wallet picker finds ANET Core Wallet by its EIP-6963 rdns and keeps other wallets', () => {
  const listeners = {};
  const saved = new Map();
  const win = {
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    dispatchEvent: (e) => { (listeners[e.type] || []).forEach((fn) => fn(e)); return true; },
    localStorage: { getItem: (k) => (saved.has(k) ? saved.get(k) : null), setItem: (k, v) => saved.set(k, String(v)) },
  };
  const wallet = (name) => {
    const listeners = {};
    return {
      name, listeners, request: async () => name,
      on: (e, f) => { (listeners[e] ||= []).push(f); },
      removeListener: (e, f) => { listeners[e] = (listeners[e] || []).filter((x) => x !== f); },
    };
  };
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const legacy = wallet('legacy');
  win.ethereum = legacy;
  vm.runInContext(read('assets/js/evm-wallets.js'), vm.createContext({ window: win, Event: class { constructor(type) { this.type = type; } } }));
  const picker = win.AnetEvmWallets;
  assert.equal(picker.provider(), null, 'no ANET Core Wallet and nothing chosen yet');
  assert.deepEqual(plain(picker.others().map((w) => w.info.rdns)), ['injected'], 'a window.ethereum that announces nothing is still offered');

  const core = wallet('core'), other = wallet('other');
  const announce = (rdns, name, provider, icon = 'data:image/png;base64,AAAA') =>
    win.dispatchEvent({ type: 'eip6963:announceProvider', detail: { info: { uuid: rdns, rdns, name, icon }, provider } });
  announce('io.metamask', 'MetaMask', other, 'https://tracker.example/icon.png');
  announce('net.a-network.wallet', 'ANET Core Wallet', core);
  assert.equal(picker.provider(), core, 'ANET Core Wallet is the default');
  assert.equal(picker.core().info.name, 'ANET Core Wallet');
  assert.deepEqual(plain(picker.others().map((w) => [w.info.name, w.info.icon])), [['MetaMask', ''], ['Browser wallet', '']], 'icons only as data URIs');

  const heard = [];
  picker.on('chainChanged', (c) => heard.push(c));
  core.listeners.chainChanged[0]('0x1');
  picker.choose('io.metamask');
  assert.equal(picker.provider(), other);
  assert.equal(core.listeners.chainChanged.length, 0, 'events move to the chosen wallet');
  other.listeners.chainChanged[0]('0x38');
  assert.deepEqual(heard, ['0x1', '0x38']);
  picker.choose('injected');
  assert.equal(picker.provider(), legacy);
});

test('L1 Swap, Pool and L1 Markets render chain-accurate token and pair logos with self-hosted assets', () => {
  const { ctx } = bootDex(FEE_ACTIVE);
  const src = read('assets/js/dex.js');
  assert.ok(!src.includes('token-icon-placeholder'), 'no placeholder letter boxes remain in dex.js');

  const wanetHtml = ctx.dexTokenLogoHtml('WANET', { size: 26, chain: 'auto' });
  assert.match(wanetHtml, /assets\/img\/tokens\/anet\.png/);
  assert.match(wanetHtml, /tm-logo-wrapped/);
  assert.match(wanetHtml, /alt="A Network L1"/);

  const wbnbHtml = ctx.dexTokenLogoHtml('WBNB', { size: 26, chain: 'auto' });
  assert.match(wbnbHtml, /assets\/img\/tokens\/bnb\.png/);
  assert.match(wbnbHtml, /assets\/img\/chains\/bnb\.png/);

  const wethHtml = ctx.dexTokenLogoHtml('WETH', { size: 26, chain: 'auto' });
  assert.match(wethHtml, /assets\/img\/tokens\/eth\.png/);
  assert.match(wethHtml, /assets\/img\/chains\/eth\.png/);

  const pairHtml = ctx.dexPairLogoHtml('ANET', 'USDT', { size: 28 });
  assert.match(pairHtml, /tm-pair-logo/);
  assert.match(pairHtml, /assets\/img\/tokens\/usdt\.png/);
});


test('ANRC-20 creation and mint pay the ANET Core Wallet fee from spendable ANET: signed with the action, sent only after Layer 1 accepts it', async () => {
  const FEE_WALLET = 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52';
  let spendable = 100_000_000, refuse = false;
  const { ctx, calls, run } = bootDex(FEE_ACTIVE, (url, init) => {
    if (url.includes(`/accounts/${WALLET}`)) return { status: 200, body: { spendable } };
    if (refuse && url.endsWith('/tokens/anrc20/create')) return { status: 400, body: { error: 'symbol taken' } };
    return null;
  });
  const signed = [], transfers = [];
  ctx.AnetUI = { balances: (a) => ({ spendable: a.spendable }) };
  ctx.anet = {
    isAnet: true,
    signAction: async (type, payload) => { signed.push(type); return { wallet: WALLET, payload, signature: 'sig' }; },
    signTransfer: async (o) => { transfers.push(JSON.parse(JSON.stringify(o))); return { tx_hash: `fee-${transfers.length}` }; },
  };
  run(`state.anetWallet.address = '${WALLET}'; state.anetWallet.viaExtension = true;`);
  const posts = () => calls.filter((c) => c.init && c.init.method === 'POST').map((c) => new URL(c.url).pathname);

  const created = await ctx.createAnrc20Token({ symbol: 'test', name: 'Test', decimals: 8, initialSupplyUnits: '100', mintable: true });
  assert.equal(created.feeNote, '');
  assert.deepEqual(signed, ['anrc20_create']);
  assert.deepEqual(transfers.map((t) => [t.to, t.amountAnts, t.feeAnts, t.broadcast, t.payload.memo]),
    [[FEE_WALLET, 25000, 25000, false, 'ANET Core Wallet fee for creating ANRC-20 TEST']], 'signed, not sent, with the creation');
  assert.deepEqual(posts(), ['/tokens/anrc20/create', '/transactions'], 'the fee is sent only after the creation');
  assert.equal(postBody(calls, '/transactions').tx_hash, 'fee-1');

  await ctx.mintAnrc20Token({ symbol: 'test', amountUnits: '5' });
  assert.equal(transfers.at(-1).payload.memo, 'ANET Core Wallet fee for minting ANRC-20 TEST');
  assert.deepEqual(posts().slice(2), ['/tokens/anrc20/mint', '/transactions']);

  refuse = true;
  await assert.rejects(ctx.createAnrc20Token({ symbol: 'test', name: 'Test', decimals: 8, initialSupplyUnits: '1', mintable: false }), /symbol taken/);
  assert.equal(posts().at(-1), '/tokens/anrc20/create', 'a refused creation sends no fee');

  refuse = false; spendable = 74_999; // below the fee and both network fees: vesting ANET cannot pay it
  const before = transfers.length;
  await ctx.createAnrc20Token({ symbol: 'next', name: 'Next', decimals: 0, initialSupplyUnits: '1', mintable: false });
  assert.equal(transfers.length, before, 'no fee asked');
  assert.equal(posts().at(-1), '/tokens/anrc20/create');
});
