// anet-extension 1.3.0 (ANET Core Wallet): keyring vectors (BIP-39/BIP-44, a 1.2.x keystore unchanged), EIP-155 and
// EIP-1559 signing, the EVM provider's routing and permission checks in the worker, the approval window (unlimited
// approvals, typed-data domains) and the EIP-6963 announcement.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { read, ROOT } from './harness.mjs';

const ext = (file) => read('anet-extension/' + file);
const PASSWORD = 'correct horse 1';
const ACCOUNT = '0x2c7536E3605D9C16a7a3D7b1898e529396a65c23'; // web3.js docs: the address of key 0x4c08…2318
const KEY = '4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318';
const WANET = '0x791055A7d52AA392eaE8De04250497f33807E46A';
const SPENDER = '0x10ED43C718714eb63d5aA57B78B54704E256024E';
const MAX_UINT256 = (1n << 256n) - 1n;
const tick = () => new Promise((resolve) => setTimeout(resolve, 2));

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// chrome.storage areas that report changes like Chrome does (the worker listens for them).
function storageArea(store, name, listeners) {
  const fire = (changes) => listeners.forEach((f) => f(changes, name));
  return {
    get: async (k) => {
      const keys = k == null ? Object.keys(store) : (Array.isArray(k) ? k : [k]);
      return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, store[x]]));
    },
    set: async (o) => {
      const changes = {};
      for (const [k, v] of Object.entries(o)) { changes[k] = { oldValue: store[k], newValue: v }; store[k] = v; }
      fire(changes);
    },
    remove: async (k) => { const changes = { [k]: { oldValue: store[k] } }; delete store[k]; fire(changes); },
  };
}

/* ── the keyring of an extension page, with the vendored libraries ─────────── */
// `shared`: another page's storage (two extension pages of one extension share localStorage and chrome.storage).
function keyringPage(shared) {
  const listeners = [];
  const { local, session, localStorage } = shared || { local: {}, session: {}, localStorage: memoryStorage() };
  const onStorage = [];
  const ctx = {
    console, crypto: globalThis.crypto, TextEncoder, TextDecoder, Uint8Array, localStorage,
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; }, clearTimeout,
    addEventListener: (type, f) => { if (type === 'storage') onStorage.push(f); },
    chrome: { storage: { local: storageArea(local, 'local', listeners), session: storageArea(session, 'session', listeners) }, runtime: { sendMessage: async () => ({}) } },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['vendor/anet-crypto.bundle.js', 'lib/anet-wallet.js', 'vendor/ethers-6.17.0.umd.min.js', 'lib/evm-core.js', 'lib/keyring.js']) {
    vm.runInContext(ext(f), ctx, { filename: f });
  }
  // What another page's localStorage change fires here (the browser's storage event).
  const storageEvent = (key) => onStorage.forEach((f) => f({ key }));
  return { ctx, K: ctx.AnetKeyring, W: ctx.AnetWallet, local, session, storage: { local, session, localStorage }, storageEvent };
}

test('BIP-39 "abandon ×11 about" gives 0x9858…aEda94 (m/44\'/60\'/0\'/0/0); ANET stays the phrase\'s 1.2.x address', async () => {
  const { ctx, K, W, local, session } = keyringPage();
  const phrase = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
  const anet = await K.importSecret(phrase, PASSWORD);
  assert.equal(K.evmAddress(), '0x9858EfFD232B4033E47d90003D41EC34EcaEda94');
  assert.equal(K.evmSource(), 'phrase');
  assert.equal(anet, W.previewAddress(phrase), 'ANET: SHA-256 of the phrase, as in 1.2.x and the A Network app');
  assert.deepEqual({ walletAddress: local.walletAddress, evmAddress: local.evmAddress, evmSource: local.evmSource },
    { walletAddress: anet, evmAddress: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94', evmSource: 'phrase' }, 'only public addresses are mirrored');
  const sealed = ctx.localStorage.getItem('anet:web:phrase:v1');
  assert.ok(sealed && !/abandon|about/.test(sealed), 'the phrase is stored encrypted only');
  assert.equal(JSON.parse(ctx.localStorage.getItem('anet:web:keystore:v1')).type, 'anet-web-keystore', 'the 1.2.x keystore format');
  assert.ok(session['acw:session'].until > Date.now(), 'unlocked until auto-lock');

  K.lockHere();
  assert.equal(await K.resume(), true, 'another extension page reopens the session');
  assert.equal(K.evmAddress(), '0x9858EfFD232B4033E47d90003D41EC34EcaEda94');
  assert.deepEqual(JSON.parse(JSON.stringify(await K.reveal(PASSWORD))), { kind: 'phrase', secret: phrase });
  await K.lock();
  assert.equal(session['acw:session'], undefined);
  assert.equal(await K.resume(), false);
  assert.equal(K.isUnlocked(), false);
});

test('a wallet saved by 1.2.x unlocks unchanged, and its EVM address is the same secp256k1 key\'s', async () => {
  const { ctx, K, W } = keyringPage();
  const anet = await W.importSecret({ secret: KEY, persist: true, password: PASSWORD }); // exactly what 1.2.4 stored
  W.lock();
  const before = ctx.localStorage.getItem('anet:web:keystore:v1');
  assert.equal(await K.unlock(PASSWORD), anet);
  assert.equal(ctx.localStorage.getItem('anet:web:keystore:v1'), before, 'the keystore is not rewritten');
  assert.equal(ctx.localStorage.getItem('anet:web:phrase:v1'), null);
  assert.equal(K.evmAddress(), ACCOUNT);
  assert.equal(K.evmSource(), 'key');
  assert.equal(JSON.parse(JSON.stringify(await K.reveal(PASSWORD))).kind, 'key');
  await assert.rejects(K.unlock('wrong password'), /Incorrect password/);
});

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const plain = (v) => JSON.parse(JSON.stringify(v));

test('accounts: Add account is the phrase\'s m/44\'/60\'/0\'/0/1, /2 (one key for ANET and EVM); imports are sealed; names, switching, removal and backup', async () => {
  const { ctx, K, W, local } = keyringPage();
  const main = await K.importSecret(ABANDON, PASSWORD);
  assert.deepEqual(plain(K.accounts()), [{ id: 'main', kind: 'main', index: 0, name: 'Account 1', address: main, evm: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94', phrase: true, active: true }]);
  assert.equal(K.canAddAccount(), true);

  const second = await K.addAccount();
  assert.equal(K.evmAddress(), '0x6Fac4D18c912343BF86fa7049364Dd4E424Ab9C0', "MetaMask's second account of this phrase");
  assert.equal(K.evmSource(), 'derived');
  const key1 = ctx.ethers.HDNodeWallet.fromPhrase(ABANDON, undefined, "m/44'/60'/0'/0/1").privateKey.slice(2);
  assert.equal(second, W.previewAddress(key1), 'ANET: the very same key');
  assert.deepEqual([W.currentAddress(), local.walletAddress, local.evmAddress], [second, second, '0x6Fac4D18c912343BF86fa7049364Dd4E424Ab9C0'], 'sites get the open account');
  assert.equal(K.activeAccount().name, 'Account 2');

  const third = await K.importAccount(`0x${KEY}`, '  Savings\n  wallet ');
  assert.deepEqual([third, K.evmAddress(), K.activeAccount().name, K.activeAccount().kind], [W.previewAddress(KEY), ACCOUNT, 'Savings wallet', 'imported']);
  assert.ok(!ctx.localStorage.getItem('anet:web:accounts:v1').includes(KEY), 'the imported key is stored encrypted only');
  await assert.rejects(K.importAccount(KEY), /already in the wallet/);
  await assert.rejects(K.importAccount(ABANDON), /already in the wallet/, "Account 1's own phrase");
  const savings = K.activeAccount().id;

  K.renameAccount('main', 'Main');
  await K.switchTo('main');
  assert.deepEqual([W.currentAddress(), K.evmAddress(), local.walletAddress], [main, '0x9858EfFD232B4033E47d90003D41EC34EcaEda94', main]);
  assert.deepEqual(plain(K.accounts().map((a) => [a.name, a.kind, a.index, a.active])),
    [['Main', 'main', 0, true], ['Account 2', 'derived', 1, false], ['Savings wallet', 'imported', null, false]]);

  await K.switchTo(savings);
  K.lockHere();
  assert.equal(await K.resume(), true, 'another extension page opens the active account');
  assert.deepEqual([W.currentAddress(), K.evmAddress()], [third, ACCOUNT]);

  assert.deepEqual(plain(await K.revealAccount(savings, PASSWORD)), { kind: 'key', secret: KEY });
  assert.deepEqual(plain(await K.revealAccount('d1', PASSWORD)), { kind: 'key', secret: key1 });
  await assert.rejects(K.revealAccount(savings, 'wrong password'), /Incorrect password/);

  await K.removeAccount(savings);
  assert.deepEqual([W.currentAddress(), K.activeAccount().id], [main, 'main'], 'removing the open account opens Account 1');
  await K.removeAccount('d1');
  assert.equal(await K.addAccount('Again'), second, 'the phrase gives the same account back');
  await assert.rejects(K.removeAccount('main'), /Remove the wallet/);
  assert.throws(() => K.renameAccount('d1', '   '), /Enter a name/);
  assert.equal(K.renameAccount('d1', 'x'.repeat(40)).length, 24);

  await K.forget();
  assert.equal(ctx.localStorage.getItem('anet:web:accounts:v1'), null);
});

test('accounts: two pages importing at once keep both; a removal elsewhere locks the account here; Add skips an imported key', async () => {
  const one = keyringPage();
  await one.K.importSecret(ABANDON, PASSWORD);
  const two = keyringPage(one.storage);
  assert.equal(await two.K.resume(), true, 'the second page opens the same session');
  const keyA = 'a'.repeat(64), keyB = 'b'.repeat(64);
  await Promise.all([one.K.importAccount(keyA, 'A'), two.K.importAccount(keyB, 'B')]);
  // Either import may finish first; neither may overwrite the other.
  assert.deepEqual(plain(one.K.accounts().map((a) => a.name).sort()), ['A', 'Account 1', 'B'], 'neither import overwrote the other');

  // Page one removes the account open in page two: page two's key goes too.
  const b = one.K.accounts().find((a) => a.name === 'B').id;
  await two.K.switchTo(b);
  assert.equal(two.K.activeAccount().name, 'B');
  await one.K.removeAccount(b);
  two.storageEvent('anet:web:accounts:v1');
  assert.equal(two.K.isUnlocked(), false, 'the removed account cannot sign in the other page');

  // The key of the phrase's index 1, imported first, makes Add account go on to index 2.
  const key1 = one.ctx.ethers.HDNodeWallet.fromPhrase(ABANDON, undefined, "m/44'/60'/0'/0/1").privateKey.slice(2);
  await one.K.importAccount(key1, 'Index 1');
  await one.K.addAccount();
  assert.deepEqual([one.K.evmAddress(), one.K.activeAccount().index], ['0xb6716976A3ebe8D39aCEB04372f22Ff8e6802D7A', 2]);
});

test('accounts: a wallet without a phrase can only import; a damaged account record opens Account 1, never another key', async () => {
  const { ctx, K, W } = keyringPage();
  const main = await K.importSecret(KEY, PASSWORD);
  assert.equal(K.canAddAccount(), false);
  await assert.rejects(K.addAccount(), /no recovery phrase/);
  const other = await K.importAccount(ABANDON, 'Phrase');
  assert.deepEqual([other, K.evmAddress()], [W.previewAddress(ABANDON), '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'], "an imported phrase: ANET as typed, EVM its m/44'/60'/0'/0/0");
  assert.deepEqual(plain(await K.revealAccount(K.activeAccount().id, PASSWORD)), { kind: 'phrase', secret: ABANDON });

  const rec = JSON.parse(ctx.localStorage.getItem('anet:web:accounts:v1'));
  rec.list[0].evm = `0x${'1'.repeat(40)}`; // the record's EVM address no longer matches its key
  ctx.localStorage.setItem('anet:web:accounts:v1', JSON.stringify(rec));
  await K.lock();
  await K.unlock(PASSWORD);
  assert.deepEqual([W.currentAddress(), K.activeAccount().id], [main, 'main'], 'a wrong EVM address: Account 1 opens');
  rec.list[0].evm = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
  rec.list[0].address = `ANET${'1'.repeat(36)}`; // now the ANET address does not match
  rec.active = rec.list[0].id;
  ctx.localStorage.setItem('anet:web:accounts:v1', JSON.stringify(rec));
  await K.lock();
  await K.unlock(PASSWORD);
  assert.deepEqual([W.currentAddress(), K.activeAccount().id], [main, 'main']);
  await K.lock();
  await assert.rejects(K.switchTo(rec.list[0].id), /locked/, 'switching needs an unlocked wallet');
});

test('S7: imports take a key or a BIP-39 phrase; other text only as an older A Network phrase, at its unchanged address', async () => {
  const { ctx, K, W } = keyringPage();
  const typo = ABANDON.replace(/about$/, 'abuot');
  const badChecksum = Array(12).fill('abandon').join(' ');
  const legacy = 'river stone 7 lantern quiet maple'; // a phrase from before the app used BIP-39
  assert.deepEqual(plain(K.inspectSecret(ABANDON)), { kind: 'phrase', words: 12, problem: '' });
  assert.equal(K.inspectSecret(`  ${ABANDON.toUpperCase()} `).kind, 'phrase', 'letter case and spacing are checked in standard form');
  assert.equal(K.inspectSecret(`0x${KEY}`).kind, 'key');
  assert.match(K.inspectSecret(typo).problem, /^Word 12 is not a recovery phrase word/);
  assert.ok(!K.inspectSecret(typo).problem.includes('abuot'), 'the words are never echoed');
  assert.match(K.inspectSecret(badChecksum).problem, /do not form a valid recovery phrase/);
  assert.match(K.inspectSecret(ABANDON.split(' ').slice(0, 11).join(' ')).problem, /12, 15, 18, 21 or 24 words, not 11/);

  for (const text of [typo, badChecksum, legacy, `${KEY} `.repeat(2)]) {
    await assert.rejects(K.importSecret(text, PASSWORD), /recovery phrase/);
    await assert.rejects(K.importSecret(text, PASSWORD, { legacy: 'yes' }), /recovery phrase/, 'only an explicit true');
  }
  assert.equal(ctx.localStorage.getItem('anet:web:keystore:v1'), null, 'nothing was saved');

  const main = await K.importSecret(legacy, PASSWORD, { legacy: true });
  assert.equal(main, W.previewAddress(legacy), 'ANET: SHA-256 of the text exactly as before');
  assert.equal(ctx.localStorage.getItem('anet:web:phrase:v1'), null, 'not kept as a BIP-39 phrase');
  await assert.rejects(K.importAccount(typo, 'Typo'), /Word 12/);
  assert.equal(K.accounts().length, 1);
  const added = await K.importAccount(`${legacy} two`, 'Old', { legacy: true });
  assert.equal(added, W.previewAddress(`${legacy} two`));
  assert.equal(await K.importAccount(ABANDON, 'Standard'), W.previewAddress(ABANDON), 'a valid phrase needs no flag');
});

test('EIP-155: the specification\'s example transaction signs byte for byte', async () => {
  const { K } = keyringPage();
  await K.importSecret('46'.repeat(32), PASSWORD);
  const raw = await K.signTransaction({
    type: 0, chainId: 1, nonce: 9, gasPrice: 20000000000n, gasLimit: 21000n, to: '0x' + '35'.repeat(20), value: 10n ** 18n, data: '0x',
  });
  assert.equal(raw, '0xf86c098504a817c800825208943535353535353535353535353535353535353535880de0b6b3a76400008025a028ef61340bd939bc2195fe537567866003e1a15d3c71ff63e1590620aa636276a067cbe9d8997f761aecb703304b3800ccf555c9f3dc64214b297fb1966a3b6d83');
});

test('EIP-1559: the signed transaction equals an independent RLP + secp256k1 (libsecp256k1/elliptic) build', async () => {
  const req = createRequire(path.join(ROOT, 'contracts', 'package.json'));
  const { RLP } = req('@ethereumjs/rlp');
  const { keccak256 } = req('ethereum-cryptography/keccak');
  const secp = req('ethereum-cryptography/secp256k1');
  const int = (v) => (v === 0n ? Buffer.alloc(0) : Buffer.from(v.toString(16).padStart(Math.ceil(v.toString(16).length / 2) * 2, '0'), 'hex'));
  const tx = { chainId: 1n, nonce: 7n, tip: 1500000000n, maxFee: 30000000000n, gas: 21000n, to: '35'.repeat(20), value: 10n ** 16n };
  const fields = [int(tx.chainId), int(tx.nonce), int(tx.tip), int(tx.maxFee), int(tx.gas), Buffer.from(tx.to, 'hex'), int(tx.value), Buffer.alloc(0), []];
  const digest = keccak256(Buffer.concat([Buffer.from([2]), Buffer.from(RLP.encode(fields))]));
  const { signature, recid } = secp.ecdsaSign(digest, Buffer.from(KEY, 'hex'));
  const r = BigInt('0x' + Buffer.from(signature.slice(0, 32)).toString('hex'));
  const s = BigInt('0x' + Buffer.from(signature.slice(32)).toString('hex'));
  const expected = '0x02' + Buffer.from(RLP.encode([...fields, int(BigInt(recid)), int(r), int(s)])).toString('hex');

  const { K } = keyringPage();
  await K.importSecret(KEY, PASSWORD);
  const raw = await K.signTransaction({
    type: 2, chainId: 1, nonce: 7, maxPriorityFeePerGas: tx.tip, maxFeePerGas: tx.maxFee, gasLimit: tx.gas, to: '0x' + tx.to, value: tx.value, data: '0x',
  });
  assert.equal(raw, expected);
  await assert.rejects(K.signTransaction({ type: 2, chainId: 250, nonce: 0, gasLimit: 21000n, to: '0x' + tx.to }), /Unsupported chain/);
});

test('a P2P secret is sealed with the wallet\'s password-derived key like the phrase, and opens only while unlocked', async () => {
  const { K } = keyringPage();
  await K.importSecret(ABANDON, PASSWORD);
  const secret = '11'.repeat(32);
  const sealed = plain(await K.sealText(secret));
  assert.match(sealed.iv, /^[0-9a-f]{24}$/);
  assert.ok(!JSON.stringify(sealed).includes(secret), 'stored encrypted only');
  assert.equal(await K.openText(sealed), secret);
  assert.notEqual(plain(await K.sealText(secret)).iv, sealed.iv, 'a fresh IV each time');
  await K.lock();
  await assert.rejects(K.openText(sealed), /locked/);
  await K.unlock(PASSWORD);
  assert.equal(await K.openText(sealed), secret, 'the same password opens it again');
  const other = keyringPage();
  await other.K.importSecret(KEY, PASSWORD);
  await assert.rejects(other.K.openText(sealed), /Incorrect password/, 'another wallet (another salt) cannot open it');
});

/* ── the service worker: EIP-1193 routing and permissions ──────────────────── */
const EVM_ADDR = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const OTHER = '0x' + '11'.repeat(20);
const DEX = 'https://a-network.net';

function bootWorker({ local = {}, fetch } = {}) {
  const listeners = [];
  const on = { connect: [], message: [] };
  const session = {}, opened = [], fetched = [];
  const chrome = {
    runtime: { onConnect: { addListener: (f) => on.connect.push(f) }, onMessage: { addListener: (f) => on.message.push(f) }, getURL: (p) => 'chrome-extension://anet/' + p },
    storage: { local: storageArea(local, 'local', listeners), session: storageArea(session, 'session', listeners), onChanged: { addListener: (f) => listeners.push(f) } },
    windows: { create: (o) => opened.push(o) },
    tabs: { sendMessage: async () => {} },
    alarms: { create: () => {}, clear: () => {}, onAlarm: { addListener: () => {} } },
  };
  const rpc = fetch || (async () => { throw new Error('offline'); });
  const worker = vm.createContext({
    chrome, console, URL, crypto: globalThis.crypto,
    fetch: async (url, init) => { fetched.push({ url, body: JSON.parse(init.body) }); return rpc(url, init); },
  });
  worker.importScripts = (...files) => files.forEach((f) => vm.runInContext(ext(f), worker, { filename: f }));
  vm.runInContext(ext('background.js'), worker, { filename: 'background.js' });

  // A tab of `origin`: request() resolves with the response, or null while an approval window is open.
  function tab(origin, tabId = 7) {
    const got = [];
    let send = null;
    on.connect[0]({
      name: 'anet-page', sender: { origin, tab: { id: tabId }, frameId: 0 },
      onMessage: { addListener: (f) => { send = f; } }, onDisconnect: { addListener: () => {} },
      postMessage: (m) => got.push(JSON.parse(JSON.stringify(m))),
    });
    let n = 0;
    const request = async (method, params, ns = 'evm') => {
      const id = 'q' + (++n);
      send({ id, ns, method, params });
      for (let i = 0; i < 60; i++) {
        const m = got.find((x) => x.type === 'response' && x.id === id);
        if (m) return m;
        await tick();
      }
      return null;
    };
    return {
      got, request, events: (name) => got.filter((m) => m.type === 'event' && m.ns === 'evm' && (!name || m.event === name)),
      l1Events: (name) => got.filter((m) => m.type === 'event' && !m.ns && (!name || m.event === name)),
    };
  }
  const pendingIds = () => Object.keys(session).filter((k) => k.startsWith('pending_')).map((k) => k.slice(8));
  const answer = (type, reqId, result) => new Promise((resolve) => on.message[0]({ type, reqId, result }, { url: `chrome-extension://anet/approve.html?req=${reqId}` }, resolve));
  return { tab, session, local, opened, fetched, pendingIds, answer, chrome };
}

const wallet = (extra = {}) => ({ walletAddress: 'ANET' + 'AB12'.repeat(9), evmAddress: EVM_ADDR, ...extra });
const code = (m) => m && m.error && m.error.code;

test('an unconnected site sees no account, cannot sign, send or switch chains, and a rejected connection is 4001', async () => {
  const w = bootWorker({ local: wallet() });
  const site = w.tab('https://evil.example');
  assert.equal((await site.request('eth_chainId')).result, '0x38');
  assert.equal((await site.request('net_version')).result, '56');
  assert.deepEqual((await site.request('eth_accounts')).result, []);
  const tx = { from: EVM_ADDR, to: OTHER, value: '0x1' };
  assert.equal(code(await site.request('eth_sendTransaction', [tx])), 4100);
  assert.equal(code(await site.request('personal_sign', ['0x68656c6c6f', EVM_ADDR])), 4100);
  assert.equal(code(await site.request('eth_signTypedData_v4', [EVM_ADDR, '{}'])), 4100);
  assert.equal(code(await site.request('wallet_switchEthereumChain', [{ chainId: '0x1' }])), 4100);
  assert.equal(w.opened.length + w.pendingIds().length, 0, 'no approval window for any of them');

  assert.equal(await site.request('eth_requestAccounts'), null, 'waits for the approval window');
  const [reqId] = w.pendingIds();
  assert.deepEqual(JSON.parse(JSON.stringify(w.session['pending_' + reqId])).ns, 'evm');
  assert.equal(w.session['pending_' + reqId].origin, 'https://evil.example');
  assert.equal(w.session['pending_' + reqId].chainId, 56);
  await w.answer('REJECT', reqId);
  const rejected = site.got.filter((m) => m.type === 'response').at(-1);
  assert.equal(rejected.error.code, 4001);
  assert.equal(rejected.result, undefined, 'no account');
  assert.deepEqual(w.local.evmSites, undefined, 'still not connected');
});

test('an approved site gets the account; chains switch to the wallet\'s networks only, and only connected sites hear it', async () => {
  const w = bootWorker({ local: wallet() });
  const dex = w.tab(DEX), stranger = w.tab('https://stranger.example', 9);
  assert.equal(await dex.request('eth_requestAccounts'), null);
  await w.answer('APPROVE', w.pendingIds()[0], ['0xforged']);
  assert.deepEqual(dex.got.find((m) => m.type === 'response').result, [EVM_ADDR], 'the account comes from the wallet, not the message');
  assert.deepEqual(dex.events('accountsChanged').map((m) => m.payload), [[EVM_ADDR]]);
  assert.deepEqual(dex.events('connect').map((m) => m.payload), [{ chainId: '0x38' }]);
  assert.deepEqual((await dex.request('eth_accounts')).result, [EVM_ADDR]);

  assert.equal((await dex.request('wallet_switchEthereumChain', [{ chainId: '0x1' }])).result, null);
  assert.equal((await dex.request('eth_chainId')).result, '0x1');
  assert.equal((await stranger.request('eth_chainId')).result, '0x1');
  await tick();
  assert.deepEqual(dex.events('chainChanged').map((m) => m.payload), ['0x1']);
  assert.deepEqual(stranger.events(), [], 'an unconnected page hears nothing');
  assert.equal((await dex.request('wallet_switchEthereumChain', [{ chainId: '0x2105' }])).result, null, 'Base');
  assert.equal((await dex.request('eth_chainId')).result, '0x2105');
  await tick();
  assert.deepEqual(dex.events('chainChanged').map((m) => m.payload), ['0x1', '0x2105']);
  assert.equal(code(await dex.request('wallet_switchEthereumChain', [{ chainId: '0xfa' }])), 4902, 'a chain the wallet does not have');
  assert.equal(code(await dex.request('wallet_addEthereumChain', [{ chainId: '0xfa', rpcUrls: ['https://rpc.ftm.tools'] }])), 4200);
  assert.equal((await dex.request('wallet_addEthereumChain', [{ chainId: '0x38' }])).result, null, 'a supported chain: switches');
  assert.equal((await dex.request('eth_chainId')).result, '0x38');

  const sites = { ...w.local.evmSites };
  delete sites[DEX];
  await w.chrome.storage.local.set({ evmSites: sites }); // "Disconnect" in the popup's connected sites
  await tick();
  assert.deepEqual(dex.events('accountsChanged').map((m) => m.payload).at(-1), [], 'the site hears the account is gone');
  assert.deepEqual((await dex.request('eth_accounts')).result, []);
  assert.equal(code(await dex.request('eth_sendTransaction', [{ from: EVM_ADDR, to: OTHER }])), 4100);
});

test('accounts: a site sees only the accounts it was connected for; sites from before 1.9.0 stand for Account 1', async () => {
  const SECOND = '0x6Fac4D18c912343BF86fa7049364Dd4E424Ab9C0', ANET1 = 'ANET' + 'AB12'.repeat(9), ANET2 = 'ANET' + 'CD34'.repeat(9);
  const w = bootWorker({ local: wallet({ walletMain: ANET1, evmMain: EVM_ADDR, evmSites: { 'https://old.example': { since: 1 } }, connectedSites: { 'https://old.example': true } }) });
  const dex = w.tab(DEX), old = w.tab('https://old.example', 9);
  assert.equal(await dex.request('eth_requestAccounts'), null);
  assert.equal(w.session['pending_' + w.pendingIds()[0]].account, EVM_ADDR, 'each request names the account it was made for');
  await w.answer('APPROVE', w.pendingIds()[0]);
  assert.deepEqual(JSON.parse(JSON.stringify(w.local.evmSites[DEX].accounts)), [EVM_ADDR]);
  assert.deepEqual((await old.request('eth_accounts')).result, [EVM_ADDR], 'connected before 1.9.0: Account 1');
  assert.equal((await old.request('getAddress', undefined, null)).result, ANET1);

  // The user opens Account 2: no site was connected for it.
  await w.chrome.storage.local.set({ walletAddress: ANET2, evmAddress: SECOND });
  await w.answer('WALLET_CHANGED');
  assert.deepEqual(dex.events('accountsChanged').at(-1).payload, []);
  assert.deepEqual(old.events('accountsChanged').at(-1).payload, []);
  assert.deepEqual(old.l1Events('accountsChanged').at(-1).payload, []);
  assert.deepEqual((await dex.request('eth_accounts')).result, []);
  assert.equal(code(await dex.request('personal_sign', ['0x68656c6c6f', SECOND])), 4100, 'no signature for an account the site was not given');
  assert.equal((await old.request('getAddress', undefined, null)).result, null);

  // The site asks again and the user approves: it keeps both accounts.
  assert.equal(await dex.request('eth_requestAccounts'), null);
  await w.answer('APPROVE', w.pendingIds()[0]);
  assert.deepEqual(JSON.parse(JSON.stringify(w.local.evmSites[DEX].accounts)), [EVM_ADDR, SECOND]);
  assert.deepEqual((await dex.request('eth_accounts')).result, [SECOND]);

  // Back to Account 1: both sites see it again.
  await w.chrome.storage.local.set({ walletAddress: ANET1, evmAddress: EVM_ADDR });
  await w.answer('WALLET_CHANGED');
  assert.deepEqual(dex.events('accountsChanged').at(-1).payload, [EVM_ADDR]);
  assert.deepEqual(old.events('accountsChanged').at(-1).payload, [EVM_ADDR]);
  assert.deepEqual(old.l1Events('accountsChanged').at(-1).payload, [ANET1]);
});

test('requests for another chain or another account are refused before any window opens', async () => {
  const w = bootWorker({ local: wallet({ evmSites: { [DEX]: { since: 1 } } }) });
  const dex = w.tab(DEX);
  const tx = { from: EVM_ADDR, to: OTHER, value: '0x2386f26fc10000' };
  assert.equal(code(await dex.request('eth_sendTransaction', [{ ...tx, chainId: '0x1' }])), 4901, 'a transaction for Ethereum while on BNB Smart Chain');
  assert.equal(code(await dex.request('eth_sendTransaction', [{ ...tx, from: OTHER }])), 4100);
  assert.equal(code(await dex.request('eth_sendTransaction', [{ ...tx, to: 'not-an-address' }])), -32602);
  assert.equal(code(await dex.request('personal_sign', ['0x68656c6c6f', OTHER])), 4100);
  const typed = (chainId) => JSON.stringify({
    types: { EIP712Domain: [{ name: 'chainId', type: 'uint256' }], Mail: [{ name: 'text', type: 'string' }] },
    primaryType: 'Mail', domain: { chainId }, message: { text: 'hi' },
  });
  assert.equal(code(await dex.request('eth_signTypedData_v4', [EVM_ADDR, typed(1)])), 4901, 'a domain on another chain');
  assert.equal(code(await dex.request('eth_signTypedData_v4', [OTHER, typed(56)])), 4100);
  assert.equal(w.opened.length + w.pendingIds().length, 0);

  assert.equal(await dex.request('eth_sendTransaction', [{ ...tx, gas: '0x5208', chainId: '0x38' }]), null);
  assert.equal(await dex.request('eth_signTypedData_v4', [EVM_ADDR, typed('0x38')]), null);
  assert.equal(await dex.request('personal_sign', [EVM_ADDR, '0x68656c6c6f']), null, 'reversed params are accepted');
  const pending = w.pendingIds().map((id) => w.session['pending_' + id]);
  assert.deepEqual(pending.map((p) => p.method).sort(), ['eth_sendTransaction', 'eth_signTypedData_v4', 'personal_sign']);
  const send = pending.find((p) => p.method === 'eth_sendTransaction');
  assert.deepEqual(JSON.parse(JSON.stringify(send.params.tx)), { from: EVM_ADDR, to: OTHER, value: '0x2386f26fc10000', data: '0x', gas: '0x5208' });
  assert.equal(send.chainId, 56);
  assert.equal(pending.find((p) => p.method === 'personal_sign').params.message, '0x68656c6c6f');
  assert.equal(w.opened.length, 3);
});

test('only allowlisted read methods reach the fixed RPCs; anything else is refused', async () => {
  const fetch = async () => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x2a' }) });
  const w = bootWorker({ local: wallet(), fetch });
  const site = w.tab('https://any.example');
  assert.equal((await site.request('eth_blockNumber')).result, '0x2a', 'reads need no connection');
  assert.equal(w.fetched[0].url, 'https://rpc.a-network.net/rpc/56', 'A Network\'s RPC relay first');
  assert.equal(w.fetched[0].body.method, 'eth_blockNumber');
  for (const method of ['eth_sign', 'eth_sendRawTransaction', 'eth_getTransactionCount', 'debug_traceTransaction', 'wallet_watchAsset', 'eth_subscribe']) {
    assert.equal(code(await site.request(method, [])), 4200, method);
  }
  assert.equal(code(await site.request('eth_getLogs', [{ fromBlock: '0x1', toBlock: '0x2711' }])), -32602, '10,000 blocks');
  assert.equal(code(await site.request('eth_getLogs', [{ fromBlock: '0x1', toBlock: 'latest' }])), -32602, 'an open range');
  assert.equal(w.fetched.length, 1, 'nothing refused reached an RPC');
  assert.equal((await site.request('eth_getLogs', [{ address: WANET, fromBlock: '0x100', toBlock: '0x1000' }])).result, '0x2a');
  assert.equal(w.fetched.length, 2);
});

/* ── the approval window (approve-evm.js) against a fake page, keyring and RPC ── */
function fakeElement(id) {
  return {
    id, textContent: '', hidden: false, disabled: false, value: '', className: '', href: '', style: {}, children: [], listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); },
  };
}

function erc20Rpc({ symbol = 'wANET', decimals = 18 } = {}) {
  const abiString = (s) => '0x' + '20'.padStart(64, '0') + s.length.toString(16).padStart(64, '0') + Buffer.from(s).toString('hex').padEnd(64, '0');
  return async (url, init) => {
    const { method, params } = JSON.parse(init.body);
    const results = {
      eth_getTransactionCount: '0x5', eth_getBalance: '0xde0b6b3a7640000', eth_estimateGas: '0xb411', eth_gasPrice: '0x3b9aca00',
      eth_call: params && params[0] && params[0].data === '0x95d89b41' ? abiString(symbol) : '0x' + decimals.toString(16).padStart(64, '0'),
    };
    return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result: results[method] }) };
  };
}

async function approvalWindow(pending, { unlocked = true } = {}) {
  const els = {};
  const element = (id) => (els[id] ||= fakeElement(id));
  const calls = { messages: [], signed: [], typed: [], toasts: [], closed: false };
  const keyring = {
    isUnlocked: () => unlocked, evmAddress: () => (unlocked ? EVM_ADDR : ''),
    unlock: async () => { unlocked = true; },
    signTransaction: async (request) => { calls.signed.push(request); return '0xsigned'; },
    broadcast: async () => '0x' + 'ab'.repeat(32),
    signMessage: async (m) => { calls.signed.push(m); return '0xsig'; },
    signTypedData: async (d) => { calls.typed.push(d); return '0xtyped'; },
  };
  const ctx = vm.createContext({
    console, TextDecoder, Uint8Array, setTimeout, clearTimeout,
    fetch: erc20Rpc(),
    document: { getElementById: element, createElement: (tag) => fakeElement(tag) },
    chrome: { runtime: { sendMessage: async (m) => { calls.messages.push(JSON.parse(JSON.stringify(m))); return { ok: true }; } }, storage: { local: { get: async () => ({ evmAddress: EVM_ADDR }) } } },
  });
  ctx.window = ctx;
  ctx.AnetKeyring = keyring;
  ctx.toast = (m) => calls.toasts.push(m);
  ctx.close = () => { calls.closed = true; };
  ctx.addEventListener = () => {};
  vm.runInContext(ext('lib/evm-core.js'), ctx, { filename: 'evm-core.js' });
  vm.runInContext(ext('approve-evm.js'), ctx, { filename: 'approve-evm.js' });
  await ctx.AnetApproveEvm.start(pending, 'req-1');
  const rows = () => {
    const kids = els['ap-rows'].children;
    const out = {};
    for (let i = 0; i < kids.length; i += 2) out[kids[i].textContent] = kids[i + 1].textContent;
    return out;
  };
  return { ctx, els, el: element, calls, rows, E: ctx.AnetEvmCore, api: ctx.AnetApproveEvm };
}

test('an unlimited ERC-20 approval is decoded, flagged, and can be replaced by an exact amount before signing', async () => {
  const E = (() => { const c = vm.createContext({}); vm.runInContext(ext('lib/evm-core.js'), c); return c.AnetEvmCore; })();
  const data = E.encodeApprove(SPENDER, MAX_UINT256);
  const w = await approvalWindow({ ns: 'evm', method: 'eth_sendTransaction', chainId: 56, origin: DEX, params: { tx: { from: EVM_ADDR, to: WANET, value: '0x0', data } } });
  assert.equal(w.els['ap-title'].textContent, 'Approve wANET spending');
  assert.equal(w.els['ap-chain'].textContent, 'BNB Smart Chain');
  const rows = w.rows();
  assert.equal(rows.Network, 'BNB Smart Chain');
  assert.equal(rows.From, EVM_ADDR);
  assert.equal(rows.Token, `wANET · ${WANET}`);
  assert.equal(rows.Spender, SPENDER.toLowerCase());
  assert.equal(rows.Allowance, 'Unlimited');
  assert.match(rows['Network fee'], /^≈ 0\.00005531 BNB \(max\)$/, '55,316 gas (46,097 + 20%) at 1 gwei');
  assert.match(w.els['ap-warning'].textContent, /Unlimited approval: .* could move all your wANET, now and later/);
  assert.equal(w.els['ap-warning'].className, 'note warn');
  assert.equal(w.els['ap-exact'].hidden, false, 'the exact-amount field is offered');
  assert.equal(w.els['ap-approve'].disabled, false);

  w.el('ap-exact-amt').value = '5';
  await w.api.setExact();
  assert.equal(w.api.state().tx.data, E.encodeApprove(SPENDER, 5n * 10n ** 18n));
  assert.equal(w.rows().Allowance, '5 wANET');
  assert.doesNotMatch(w.els['ap-warning'].textContent, /Unlimited/);

  await w.api.approve();
  assert.equal(w.calls.signed.length, 1);
  const signed = w.calls.signed[0];
  assert.equal(signed.data, E.encodeApprove(SPENDER, 5n * 10n ** 18n), 'the exact amount is what gets signed');
  assert.equal(signed.chainId, 56);
  assert.equal(signed.type, 0, 'BNB Smart Chain: a legacy EIP-155 transaction');
  assert.equal(signed.nonce, 5);
  assert.deepEqual(w.calls.messages, [{ type: 'APPROVE', reqId: 'req-1', result: '0x' + 'ab'.repeat(32) }]);
  assert.equal(w.els['ap-result'].hidden, false);
  assert.equal(w.els['ap-result-link'].href, 'https://bscscan.com/tx/0x' + 'ab'.repeat(32));
});

test('S10: setApprovalForAll and approvals to a personal address are spelled out and flagged', () => {
  const { ctx } = keyringPage();
  const E = ctx.AnetEvmCore;
  const all = { to: WANET, value: '0x0', data: '0xa22cb465' + SPENDER.slice(2).toLowerCase().padStart(64, '0') + '1'.padStart(64, '0') };
  const view = E.describeTx({ tx: all, chainId: 56, from: ACCOUNT, spenderCode: '0x6080' });
  assert.equal(view.title, 'Allow access to all your items');
  assert.deepEqual(plain(view.rows.slice(2, 5)), [['Collection', WANET], ['Operator', SPENDER.toLowerCase()], ['Access', 'All items, now and later']]);
  assert.match(view.warnings.join(' '), /could take every item of this collection/);
  assert.match(E.describeTx({ tx: all, chainId: 56, from: ACCOUNT, spenderCode: '0x' }).warnings.join(' '), /operator is a personal address/);
  const off = { ...all, data: all.data.slice(0, -1) + '0' };
  assert.equal(E.describeTx({ tx: off, chainId: 56, from: ACCOUNT }).title, 'Remove access to your items');

  const exact = { to: WANET, value: '0x0', data: E.encodeApprove(SPENDER, 5n) };
  const token = { symbol: 'wANET', decimals: 18 };
  assert.match(E.describeTx({ tx: exact, chainId: 56, from: ACCOUNT, token, spenderCode: '0x' }).warnings.join(' '), /spender is a personal address, not a contract/);
  assert.deepEqual(plain(E.describeTx({ tx: exact, chainId: 56, from: ACCOUNT, token, spenderCode: '0x6080' }).warnings), []);
  const increase = { ...exact, data: '0x39509351' + E.encodeApprove(SPENDER, 5n * 10n ** 18n).slice(10) };
  assert.deepEqual(plain(E.describeTx({ tx: increase, chainId: 56, from: ACCOUNT, token }).rows.at(-2)), ['Allowance increase', '5 wANET']);
});

test('typed data whose domain names another chain cannot be signed in the window', async () => {
  const typed = (chainId) => JSON.stringify({
    types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'chainId', type: 'uint256' }], Permit: [{ name: 'value', type: 'uint256' }] },
    primaryType: 'Permit', domain: { name: 'wANET', chainId }, message: { value: '1' },
  });
  const wrong = await approvalWindow({ ns: 'evm', method: 'eth_signTypedData_v4', chainId: 56, origin: DEX, params: { data: typed(1) } });
  assert.match(wrong.els['ap-warning'].textContent, /This signature is for chain 1, but the wallet is on BNB Smart Chain \(56\)\. Nothing will be signed\./);
  assert.equal(wrong.els['ap-warning'].className, 'note bad');
  assert.equal(wrong.els['ap-approve'].disabled, true);
  await wrong.api.approve();
  assert.equal(wrong.calls.typed.length, 0);
  assert.equal(wrong.calls.messages.length, 0, 'nothing is sent to the site');

  const right = await approvalWindow({ ns: 'evm', method: 'eth_signTypedData_v4', chainId: 56, origin: DEX, params: { data: typed('0x38') } });
  assert.equal(right.els['ap-approve'].disabled, false);
  assert.match(right.els['ap-warning'].textContent, /^Permit: /, 'a permit is called out');
  assert.equal(right.rows().Name, 'wANET');
  assert.match(right.els['ap-details'].textContent, /"value": "1"/);
  await right.api.approve();
  assert.equal(right.calls.typed.length, 1);
  assert.equal(right.calls.messages[0].result, '0xtyped');
  assert.equal(right.calls.closed, true);
});

test('personal_sign shows readable text; a locked wallet asks for the password first', async () => {
  const hex = '0x' + Buffer.from('Sign in to A Network DEX').toString('hex');
  const w = await approvalWindow({ ns: 'evm', method: 'personal_sign', chainId: 1, origin: DEX, params: { message: hex } }, { unlocked: false });
  assert.equal(w.els['ap-details'].textContent, 'Sign in to A Network DEX');
  assert.equal(w.els['ap-chain'].textContent, 'Ethereum');
  assert.equal(w.els['ap-unlock'].hidden, false);
  await w.api.approve();
  assert.deepEqual(w.calls.signed, [], 'no password: nothing signed');
  assert.deepEqual(w.calls.toasts, ['Enter your password']);
  w.el('ap-pw').value = 'pw';
  await w.api.approve();
  assert.deepEqual(w.calls.signed, [hex]);
  assert.equal(w.calls.messages[0].result, '0xsig');
});

test('the approval window names a test network as one, in its header and in its rows', async () => {
  const w = await approvalWindow({ ns: 'evm', method: 'eth_sendTransaction', chainId: 97, origin: DEX, params: { tx: { from: EVM_ADDR, to: SPENDER, value: '0x1', data: '0x' } } });
  assert.deepEqual([w.els['ap-chain'].textContent, w.els['ap-chain'].className], ['BNB Smart Chain Testnet', 'pill test']);
  assert.equal(w.rows().Network, 'BNB Smart Chain Testnet');
  assert.match(w.rows()['Network fee'], /tBNB/);
  const main = await approvalWindow({ ns: 'evm', method: 'personal_sign', chainId: 1, origin: DEX, params: { message: '0x68656c6c6f' } });
  assert.deepEqual([main.els['ap-chain'].textContent, main.els['ap-chain'].className], ['Ethereum', 'pill']);
});

test('accounts: the approval window signs only with the account the request was made for', async () => {
  const hex = '0x' + Buffer.from('Sign in to A Network DEX').toString('hex');
  const w = await approvalWindow({ ns: 'evm', method: 'personal_sign', chainId: 1, origin: DEX, params: { message: hex }, account: OTHER });
  await w.api.approve();
  assert.deepEqual(w.calls.signed, [], 'another account is open now: nothing signed');
  assert.equal(w.calls.messages.filter((m) => m.type === 'APPROVE').length, 0);
  const same = await approvalWindow({ ns: 'evm', method: 'personal_sign', chainId: 1, origin: DEX, params: { message: hex }, account: EVM_ADDR });
  await same.api.approve();
  assert.deepEqual(same.calls.signed, [hex]);
});

/* ── inpage.js: the EIP-6963 announcement and window.ethereum ─────────────── */
function runInpage(existing) {
  const listeners = {}, events = [], posted = [];
  const win = {
    crypto: globalThis.crypto,
    addEventListener: (t, f) => { (listeners[t] ||= []).push(f); },
    dispatchEvent: (e) => { events.push(e); (listeners[e.type] || []).forEach((f) => f(e)); return true; },
    postMessage: (m) => posted.push(m),
  };
  if (existing) win.ethereum = existing;
  const ctx = vm.createContext({
    window: win, Promise, Object, Math, Date, Error, String,
    Event: class { constructor(type) { this.type = type; } },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
  });
  vm.runInContext(ext('inpage.js'), ctx, { filename: 'inpage.js' });
  return { win, events, posted, announced: () => events.filter((e) => e.type === 'eip6963:announceProvider') };
}

test('the provider is announced via EIP-6963 and never replaces another wallet\'s window.ethereum', async () => {
  const alone = runInpage();
  const [first] = alone.announced();
  assert.deepEqual({ ...first.detail.info, icon: first.detail.info.icon.slice(0, 22), uuid: typeof first.detail.info.uuid },
    { name: 'ANET Core Wallet', rdns: 'net.a-network.wallet', icon: 'data:image/png;base64,', uuid: 'string' });
  assert.ok(first.detail.info.icon.length > 1000, 'the official logo');
  assert.equal(first.detail.provider.isAnetCoreWallet, true);
  assert.equal(alone.win.ethereum, first.detail.provider, 'set only because nothing else was there');
  alone.win.dispatchEvent({ type: 'eip6963:requestProvider' });
  assert.equal(alone.announced().length, 2, 'announced again on request');
  assert.equal(alone.announced()[1].detail.provider, first.detail.provider);

  const other = { request: async () => null, isOtherWallet: true };
  const withOther = runInpage(other);
  assert.equal(withOther.win.ethereum, other, 'the other wallet keeps window.ethereum');
  assert.equal(withOther.announced().length, 1, 'still discoverable through EIP-6963');

  withOther.announced()[0].detail.provider.request({ method: 'eth_chainId' });
  assert.deepEqual(JSON.parse(JSON.stringify({ ...withOther.posted[0], id: typeof withOther.posted[0].id })), { channel: 'ANET_WALLET', direction: 'to-extension', id: 'string', ns: 'evm', method: 'eth_chainId', params: [] });
  await assert.rejects(withOther.announced()[0].detail.provider.request({}), (e) => e.code === -32600);
});

// Import tokens (lib/user-tokens.js): only a contract that answers like a token is added, once, up to the cap.
test('an imported token must be a contract with a symbol and decimals, new to the list, and within the cap', () => {
  const ctx = vm.createContext({});
  vm.runInContext(ext('lib/evm-core.js'), ctx);
  vm.runInContext(ext('lib/user-tokens.js'), ctx);
  const T = ctx.AnetUserTokens, bsc = ctx.AnetEvmCore.CHAINS[56];
  const CAKE = '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82';
  const code = '0x6080';

  assert.match(T.check(bsc, [], '0x1234').error, /contract address/);
  assert.match(T.check(bsc, [], WANET.toLowerCase()).error, /wANET is already in your list/);
  assert.equal(T.check(bsc, [], CAKE).error, undefined, 'the address alone passes before the chain is read');
  assert.match(T.check(bsc, [], CAKE, { symbol: 'Cake', decimals: 18 }, '0x').error, /no contract/);
  assert.match(T.check(bsc, [], CAKE, { symbol: '', decimals: 18 }, code).error, /does not answer like a token/);
  assert.match(T.check(bsc, [], CAKE, { symbol: 'Cake', decimals: null }, code).error, /does not answer like a token/);
  const ok = T.check(bsc, [], CAKE, { symbol: 'Ca\u202eke <b>', decimals: 18 }, code);
  assert.deepEqual(JSON.parse(JSON.stringify(ok.token)), { address: CAKE.toLowerCase(), symbol: 'Cake<b>', decimals: 18 });

  let store = T.add({}, 56, ok.token);
  assert.equal(T.list(store, 56).length, 1);
  assert.equal(T.list(store, 1).length, 0, 'tokens are per network');
  assert.match(T.check(bsc, T.list(store, 56), CAKE).error, /Cake<b> is already in your list/);
  store = T.remove(store, 56, CAKE);
  assert.equal(T.list(store, 56).length, 0);

  const full = Array.from({ length: T.MAX }, (_, i) => ({ address: '0x' + String(i + 1).padStart(40, '0'), symbol: 'T' + i, decimals: 18 }));
  assert.match(T.check(bsc, full, CAKE).error, /up to 50 tokens/);
  assert.equal(T.list({ 56: [{ address: 'nope', symbol: 'X', decimals: 18 }, ...full.slice(0, 1)] }, 56).length, 1, 'a damaged entry is skipped');
});

// ANRC-20 imports (by symbol, per Layer 1 chain id), Layer 1 amounts and the local EVM history.
test('an ANRC-20 import must exist on the node; amounts stay exact; the EVM history keeps each hash once, newest first', () => {
  const ctx = vm.createContext({});
  for (const f of ['lib/user-tokens.js', 'lib/anet-l1.js', 'lib/evm-history.js']) vm.runInContext(ext(f), ctx);
  const T = ctx.AnetUserTokens, L1 = ctx.AnetL1, H = ctx.AnetEvmHistory, MAIN = 'anet-private-mainnet-1';

  assert.match(T.checkL1([], 'bad symbol!').error, /1 to 16 characters/);
  assert.match(T.checkL1([], 'anet').error, /always in your list/);
  assert.match(T.checkL1([], 'TUSD', null).error, /no ANRC-20 token TUSD/);
  const ok = T.checkL1([], 'tusd', { symbol: 'TUSD', name: 'Test\u202e USD', decimals: 6 });
  assert.deepEqual(JSON.parse(JSON.stringify(ok.token)), { symbol: 'TUSD', name: 'Test USD', decimals: 6 });
  let store = T.add({}, MAIN, ok.token);
  assert.match(T.checkL1(T.list(store, MAIN), 'TUSD').error, /already in your list/);
  assert.equal(T.list(store, 'anet-testnet-1').length, 0, 'mainnet and testnet lists are apart');
  store = T.remove(store, MAIN, 'tusd');
  assert.equal(T.list(store, MAIN).length, 0);

  assert.equal(L1.toUnits('1.5', 6), '1500000');
  assert.equal(L1.toUnits('1.1234567', 6), null, 'more decimals than the token has');
  assert.equal(L1.toUnits('0', 6), null);
  assert.equal(L1.toUnits('18446744073709551616', 0), null, 'above u64');
  assert.equal(L1.fromUnits('123456789', 6), '123.456789');
  assert.equal(L1.fromUnits(1500000000000n, 6, false), '1500000');
  assert.ok(L1.isArchived(MAIN, 'cj') && !L1.isArchived('anet-testnet-1', 'CJ'));
  assert.deepEqual([L1.dexOpen(MAIN, 59998, 0), L1.dexOpen(MAIN, 59999, 0), L1.dexOpen(MAIN, 100, 1000), L1.dexOpen('anet-testnet-1', 5, 0)], [false, true, true, true]);

  const a = '0x' + 'a'.repeat(64), b = '0x' + 'b'.repeat(64);
  let h = H.add({}, 56, { hash: a, title: 'Sent', at: 1 });
  h = H.add(h, 56, { hash: b, title: 'Swap', at: 2 });
  h = H.add(h, 56, { hash: a.toUpperCase().replace('0X', '0x'), title: 'Sent again', at: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify(H.list(h, 56).map((e) => [e.hash, e.title]))), [[a, 'Sent again'], [b, 'Swap']]);
  assert.equal(H.add(h, 56, { hash: 'nope' }), h, 'not a transaction hash: nothing stored');
  for (let i = 0; i < 60; i++) h = H.add(h, 1, { hash: '0x' + String(i).padStart(64, '0') });
  assert.equal(H.list(h, 1).length, H.MAX);

  // 1.9.0: entries name their sender, so each account lists its own; older ones (no sender) are Account 1's.
  const one = '0x' + '1'.repeat(40), two = '0x' + '2'.repeat(40);
  let k = H.add({}, 8453, { hash: a, title: 'Old', at: 1 });
  k = H.add(k, 8453, { hash: b, title: 'Mine', at: 2, from: two.toUpperCase().replace('0X', '0x') });
  assert.deepEqual(JSON.parse(JSON.stringify(H.list(k, 8453, two, one).map((e) => e.title))), ['Mine']);
  assert.deepEqual(JSON.parse(JSON.stringify(H.list(k, 8453, one, one).map((e) => e.title))), ['Old']);
  assert.equal(H.list(k, 8453).length, 2, 'without an account: every entry');
});

// 1.8.0: every EVM network goes through A Network's RPC relay first, then its public endpoint; a network that ignores
// tips gets none; Activity reads the network's history through the relay, with the public address only.
const evmLib = (fetch, files = ['lib/evm-core.js']) => {
  const ctx = vm.createContext({ fetch });
  for (const f of files) vm.runInContext(ext(f), ctx, { filename: f });
  return ctx;
};
const rpcAnswer = (result) => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) });

test('every EVM network reads through A Network\'s RPC relay first, then its public endpoint; tips follow the node', async () => {
  const urls = [];
  const E = evmLib(async (url) => { urls.push(url); return url.startsWith('https://rpc.a-network.net/') ? { ok: false, status: 503 } : rpcAnswer('0x2105'); }).AnetEvmCore;
  assert.equal(await E.rpc(8453, 'eth_chainId', []), '0x2105');
  assert.deepEqual(urls, ['https://rpc.a-network.net/rpc/8453', 'https://mainnet.base.org'], 'Base: the relay, then its public RPC');
  assert.ok(E.CHAIN_LIST.every((c) => c.rpcs[0] === `https://rpc.a-network.net/rpc/${c.id}` && E.CHAINS[c.id] === c));
  assert.deepEqual([...E.CHAIN_LIST.filter((c) => !c.eip1559).map((c) => c.id)], [56, 97], 'legacy gas price on BNB Smart Chain and its testnet only');

  // Arbitrum ignores tips: blocks show none, the node suggests 0, so the fee cap is twice the base fee.
  const node = (suggest) => evmLib(async (_url, init) => {
    const { method } = JSON.parse(init.body);
    const results = {
      eth_getTransactionCount: '0x1', eth_getBalance: '0x0', eth_estimateGas: '0x5208',
      eth_feeHistory: { baseFeePerGas: ['0x1312d00', '0x1312d00'], reward: [['0x0'], ['0x0']] }, eth_maxPriorityFeePerGas: suggest,
    };
    return method in results && results[method] !== undefined ? rpcAnswer(results[method]) : { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'method not found' } }) };
  }).AnetEvmCore;
  const tx = { from: ACCOUNT, to: OTHER, value: '0x1' };
  const arb = (await node('0x0').prepareTx(42161, tx)).request;
  assert.deepEqual([arb.type, arb.maxPriorityFeePerGas, arb.maxFeePerGas], [2, 0n, 40000000n], '0.02 gwei base fee: 0.04 gwei cap, no tip');
  const silent = (await node(undefined).prepareTx(42161, tx)).request;
  assert.equal(silent.maxPriorityFeePerGas, 1000000000n, 'no suggestion: 1 gwei, as before');
});

test('Activity reads the network\'s history with the public address only: known tokens, no dust, one row per transaction', async () => {
  const ME = EVM_ADDR.toLowerCase(), USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', FAKE = '0x394a2d0a05ce0401c1420ece2b5ab5ec26a6eb7d';
  const h = (c) => '0x' + c.repeat(64), sent = [];
  const answers = {
    ankr_getTransactionsByAddress: { transactions: [
      { hash: h('1'), from: ME, to: OTHER, value: '0x2386f26fc10000', input: '0x', status: '0x1', timestamp: '0x6b000300' },
      { hash: h('2'), from: OTHER, to: ME, value: '0xde0b6b3a7640000', input: '0x', status: '0x1', timestamp: '0x6b000200' },
      { hash: h('3'), from: OTHER, to: ME, value: '0x0', input: '0x', status: '0x1', timestamp: '0x6b000100' },
      { hash: h('4'), from: ME, to: '0x6131b5fae19ea4f9d964eac0408e4408b66337b5', value: '0x38d7ea4c68000', input: '0xe21fd0e9', status: '0x1', timestamp: '0x6b000400' },
      { hash: h('5'), from: ME, to: OTHER, value: '0x1', input: '0x', status: '0x0', timestamp: '0x6b000050' },
      { hash: h('9'), from: OTHER, to: ME, value: '0x1', input: '0x', status: '0x0', timestamp: '0x6b000040' },
    ] },
    ankr_getTokenTransfers: { transfers: [
      { transactionHash: h('4'), fromAddress: '0x6131b5fae19ea4f9d964eac0408e4408b66337b5', toAddress: EVM_ADDR, contractAddress: USDC, value: '1.5753', valueRawInteger: '1575300', tokenSymbol: 'USDC', timestamp: 0x6b000400 },
      { transactionHash: h('6'), fromAddress: OTHER, toAddress: EVM_ADDR, contractAddress: FAKE, value: '0.001', valueRawInteger: '1000', tokenSymbol: 'ᑌЅDᏟ', timestamp: 0x6b000090 },
      { transactionHash: h('7'), fromAddress: OTHER, toAddress: EVM_ADDR, contractAddress: USDC, value: '0', valueRawInteger: '0', tokenSymbol: 'USDC', timestamp: 0x6b000080 },
    ] },
  };
  const ctx = evmLib(async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ url, method: body.method, params: body.params });
    return rpcAnswer(answers[body.method]);
  }, ['lib/evm-core.js', 'lib/evm-history.js']);
  const H = ctx.AnetEvmHistory, base = ctx.AnetEvmCore.CHAINS[8453];
  const rows = await H.remote(base, EVM_ADDR, base.tokens);
  assert.deepEqual(sent.map((r) => [r.url, r.method]), [['https://rpc.a-network.net/rpc/multichain', 'ankr_getTransactionsByAddress'], ['https://rpc.a-network.net/rpc/multichain', 'ankr_getTokenTransfers']]);
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0].params)), { blockchain: 'base', address: EVM_ADDR, pageSize: 50, descOrder: true });
  const view = (list) => JSON.parse(JSON.stringify(list.map((r) => [r.hash.slice(2, 3), r.title, r.amount, !!r.pending, !!r.failed])));
  assert.deepEqual(view(rows), [
    ['1', 'Sent', '−0.01 ETH', false, false],
    ['2', 'Received', '+1 ETH', false, false],
    ['4', 'Swap', '+1.5753 USDC', false, false],
    ['5', 'Sent', '', false, true],
  ], 'no zero-value or look-alike token rows; a swap shows what it brought');
  assert.equal(rows[2].detail, '0.001 ETH → USDC');

  const now = 0x6b000400 * 1000 + 60000;
  const local = [{ hash: h('8'), title: 'Sent', detail: '1 ETH to 0x1111…1111', at: now - 30000 }, { hash: h('4'), title: 'Swap', detail: '0.001 ETH → USDC', at: now - 120000 }];
  const merged = H.merge(local, rows, now);
  assert.deepEqual(view(merged).slice(0, 2), [['8', 'Sent', '', true, false], ['4', 'Swap', '+1.5753 USDC', false, false]], 'pending first; a known hash keeps this wallet\'s title');
  assert.equal(merged.length, 5);
  assert.equal(await H.remote(ctx.AnetEvmCore.CHAINS[1329], EVM_ADDR, []), null, 'Sei is not indexed: this device\'s list only');
  assert.equal(sent.length, 2);
});
