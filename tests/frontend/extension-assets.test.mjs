// anet-extension 1.12.0 (ANET Core Wallet), All Networks: lib/assets.js checks what Manage assets keeps when it reads it,
// counts only verified prices on mainnets and sorts the list; lib/evm-core.js reads a network's coin and tokens in one
// eth_call through Multicall3 (the ABI ethers encodes) and falls back to one call each.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadEthers } from './harness.mjs';

const { Interface } = await loadEthers();
const ctx = vm.createContext({});
for (const f of ['lib/evm-core.js', 'lib/assets.js']) vm.runInContext(read(`anet-extension/${f}`), ctx, { filename: f });
const { AnetAssets: A, AnetEvmCore: E } = ctx;
const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? `${x}n` : x)));
const MC = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)']);
const OWNER = '0x' + '12'.repeat(20);
const USDT = { symbol: 'USDT', address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18 };
const USDC = { symbol: 'USDC', address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18 };
const word = (v) => '0x' + BigInt(v).toString(16).padStart(64, '0');

test('preferences are checked when read: unknown assets, networks and sorts fall back to the default; ANET Mainnet stays on', () => {
  assert.deepEqual(plain(A.prefs(undefined)), plain(A.defaults()));
  assert.deepEqual(plain(A.prefs({
    hidden: ['56:native', 'bogus', 5, '56:native'], pinned: ['8453:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 'anet:TUSD', 'anet:<img>'],
    pinnedNets: ['8453', 'x', 'anet-test'], disabledNets: ['anet', '10', '1e3'], sort: 'weird',
  })), { hidden: ['56:native'], pinned: ['8453:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 'anet:TUSD'], pinnedNets: ['8453', 'anet-test'], disabledNets: ['10'], sort: 'value' });
  assert.equal(A.prefs({ sort: 'name' }).sort, 'name');
  assert.deepEqual(plain(A.prefs([1, 2])), plain(A.defaults()));
  assert.deepEqual([A.view('net'), A.view('all'), A.view(undefined), A.view('56')], ['net', 'all', 'all', 'all'], 'All Networks unless a network was picked alone');
  assert.deepEqual([...A.toggle(['a', 'b'], 'a', true)], ['b', 'a']);
  assert.deepEqual([...A.toggle(['a', 'b'], 'a', false)], ['b']);
});

test('values: a verified price counts only for a mainnet asset that may take one; test networks, ANET and imported tokens never count', () => {
  const prices = { BNB: { usd: 500 }, ETH: { usd: 3000, stale: true }, USDT: { usd: 1 } };
  const rows = A.valued([
    { key: 'anet:native', net: 'anet', symbol: 'ANET', native: true, priced: false, units: '500000000', held: '900000000', decimals: 8 },
    { key: '56:native', net: '56', symbol: 'BNB', native: true, priced: true, units: '1500000000000000000', decimals: 18 },
    { key: '56:usdt', net: '56', symbol: 'USDT', priced: true, units: '2000000000000000000', decimals: 18 },
    { key: '56:fake', net: '56', symbol: 'USDT', priced: false, units: '7000000000000000000', decimals: 18 }, // an imported "USDT"
    { key: '11155111:native', net: '11155111', test: true, symbol: 'ETH', native: true, priced: true, units: '4000000000000000000', decimals: 18 },
    { key: '1:native', net: '1', symbol: 'ETH', native: true, priced: true, units: null, decimals: 18 }, // not read yet
  ], (symbol) => prices[symbol] || null);
  assert.deepEqual(plain(rows.map((r) => [r.key, r.amount, r.held, r.usd])), [
    ['anet:native', 5, 9, null], ['56:native', 1.5, 1.5, 750], ['56:usdt', 2, 2, 2], ['56:fake', 7, 7, null], ['11155111:native', 4, 4, null], ['1:native', null, null, null]]);
  const t = A.total(rows);
  assert.equal(t.usd, 752, 'BNB and USDT only');
  assert.deepEqual(plain([t.priced, t.stale, t.unpriced.map((r) => r.key)]), [2, false, ['anet:native', '56:fake']]);
  assert.equal(A.amount('123456789012345678901234567890', 18), 123456789012.34568, 'big balances as numbers for sorting and values');
  assert.equal(A.amount('x', 18), null);
});

test('the list: hidden assets, networks turned off and (Hide zero balances) empty ones left out; pinned first, then the sort', () => {
  const r = (key, net, symbol, amount, usd) => ({ key, net, symbol, native: key.endsWith(':native'), amount, held: amount, usd });
  const rows = [r('anet:native', 'anet', 'ANET', 9, null), r('56:native', '56', 'BNB', 1, 500), r('56:a', '56', 'USDT', 300, 300), r('56:b', '56', 'wANET', 0, 0),
    r('1:native', '1', 'ETH', 0.1, 300.5), r('8453:c', '8453', 'USDC', 0, 0), r('10:native', '10', 'ETH', 0, 0)];
  const order = ['anet', '56', '1', '8453', '10'];
  const keys = (list) => [...list].map((x) => x.key);
  const p = A.prefs({});
  assert.deepEqual(keys(A.sorted(rows, p, order)), ['56:native', '1:native', '56:a', 'anet:native', '56:b', '8453:c', '10:native'],
    'value: priced holdings by value, then other holdings, then empty ones, each by network');
  assert.deepEqual(keys(A.sorted(rows, { ...p, sort: 'balance' }, order)), ['56:a', 'anet:native', '56:native', '1:native', '56:b', '8453:c', '10:native']);
  assert.deepEqual(keys(A.sorted(rows, { ...p, sort: 'name' }, order)), ['anet:native', '56:native', '1:native', '10:native', '8453:c', '56:a', '56:b']);
  assert.deepEqual(keys(A.sorted(rows, { ...p, sort: 'network' }, order)), ['anet:native', '56:native', '56:a', '56:b', '1:native', '8453:c', '10:native']);
  assert.deepEqual(keys(A.sorted(rows, { ...p, pinned: ['8453:c', '56:b'] }, order)).slice(0, 3), ['56:b', '8453:c', '56:native'], 'pinned first, in the sort\'s order');
  const shown = A.visible(rows, { ...p, hidden: ['56:native'], disabledNets: ['1'] }, { hideZero: true, keep: (x) => x.key === 'anet:native' });
  assert.deepEqual(keys(shown), ['anet:native', '56:a']);
  assert.deepEqual(keys(A.visible(rows, { ...p, hidden: ['56:native'] })).length, 6, 'zero balances stay unless hidden');
});

test('the balances kept: well-formed entries only, the newest 120, fresh for 90 seconds; read three networks at a time', async () => {
  const now = 1_800_000_000_000, l1 = 'anet|anet' + 'ab12'.repeat(9), evm = '56|0x' + '12'.repeat(20);
  const raw = { [l1]: { at: now, data: { total: 1 } }, [evm]: { at: now - 1, data: { native: '1' } }, 'bad key': { at: now, data: {} },
    ['1|0x' + '34'.repeat(20)]: { at: 'x', data: {} }, ['10|0x' + '56'.repeat(20)]: { at: now, data: [] } };
  assert.deepEqual(Object.keys(A.cache(raw)), [l1, evm]);
  assert.deepEqual(plain(A.cache('junk')), {});
  const many = Object.fromEntries(Array.from({ length: 130 }, (_, i) => [`${i + 1}|0x${'12'.repeat(20)}`, { at: i, data: {} }]));
  assert.equal(Object.keys(A.cache(many)).length, 120);
  assert.ok(!(`1|0x${'12'.repeat(20)}` in A.cache(many)), 'the oldest go');
  assert.equal(A.cacheKey('56', '0xAbC'), '56|0xabc');
  assert.deepEqual([A.fresh({ at: now - 89_000 }, now), A.fresh({ at: now - 91_000 }, now), A.fresh({ at: now + 5 }, now), A.fresh(null, now)], [true, false, false, false]);
  let running = 0, most = 0;
  const task = (v) => async () => {
    running += 1; most = Math.max(most, running);
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
    if (v === 4) throw new Error('down');
    return v;
  };
  const out = await A.pool([1, 2, 3, 4, 5, 6, 7].map(task), 3);
  assert.equal(most, 3, 'never more than three at once');
  assert.deepEqual([...out].map((r) => (r.ok ? r.value : r.error.message)), [1, 2, 3, 'down', 5, 6, 7], 'one failure does not stop the others');
});

test('Multicall3: the coin and every token in one eth_call to the relay, encoded as ethers does; a token that fails reads null', async () => {
  const calls = [{ target: E.MULTICALL3, data: '0x4d2301cc' + '0'.repeat(24) + '12'.repeat(20) }, { target: USDT.address, data: '0x70a08231' + '0'.repeat(24) + '12'.repeat(20) }];
  assert.equal(E.encodeAggregate3(calls), MC.encodeFunctionData('aggregate3', [calls.map((c) => [c.target, true, c.data])]));
  const answer = MC.encodeFunctionResult('aggregate3', [[[true, word(5n)], [false, '0x08c379a0'], [true, '0x']]]);
  assert.deepEqual(plain(E.decodeAggregate3(answer, 3)), [{ success: true, data: word(5n) }, { success: false, data: '0x08c379a0' }, { success: true, data: '0x' }]);
  assert.throws(() => E.decodeAggregate3(answer, 2), /another number of calls/);
  assert.throws(() => E.decodeAggregate3('0x1234', 1), /Short/);

  const requests = [];
  const node = async (url, init) => {
    const { method, params } = JSON.parse(init.body);
    requests.push([url, method, params[0] && params[0].to]);
    if (method === 'eth_getCode') return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x6080604052' }) };
    const [list] = MC.decodeFunctionData('aggregate3', params[0].data);
    const result = MC.encodeFunctionResult('aggregate3', [list.map(([target, , data]) => (target === USDC.address ? [false, '0x']
      : [true, data.startsWith('0x4d2301cc') ? word(7n * 10n ** 17n) : word(25n * 10n ** 18n)]))]);
    return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
  };
  assert.equal(await E.hasMulticall3(56, node), true);
  requests.length = 0;
  const r = await E.readBalances(56, OWNER, [USDT, USDC], { multicall: true, fetchImpl: node });
  assert.deepEqual(plain(r), { native: '700000000000000000n', tokens: ['25000000000000000000n', null], requests: 1, multicall: true });
  assert.deepEqual(requests, [['https://rpc.a-network.net/rpc/56', 'eth_call', E.MULTICALL3]], 'one request, to A Network\'s relay');
});

test('Multicall3 fallback: without the contract, or when aggregate3 fails, the coin and each token are read one by one', async () => {
  const methods = [];
  const node = (aggregate) => async (_url, init) => {
    const { method, params } = JSON.parse(init.body);
    methods.push(method);
    const answer = method === 'eth_getCode' ? { result: '0x' } : method === 'eth_getBalance' ? { result: word(3n) }
      : params[0].to === E.MULTICALL3 ? aggregate : params[0].to === USDT.address ? { result: word(4n) } : { error: { code: 3, message: 'execution reverted' } };
    return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, ...answer }) };
  };
  assert.equal(await E.hasMulticall3(324, node()), false, 'eth_getCode 0x: no Multicall3 there');
  methods.length = 0;
  assert.deepEqual(plain(await E.readBalances(324, OWNER, [USDT, USDC], { fetchImpl: node() })), { native: '3n', tokens: ['4n', null], requests: 3, multicall: false });
  assert.deepEqual(methods.sort(), ['eth_call', 'eth_call', 'eth_getBalance']);
  methods.length = 0;
  const failed = await E.readBalances(56, OWNER, [USDT, USDC], { multicall: true, fetchImpl: node({ error: { code: 3, message: 'execution reverted' } }) });
  assert.deepEqual(plain(failed), { native: '3n', tokens: ['4n', null], requests: 4, multicall: false }, 'aggregate3 refused: one call each');
  assert.deepEqual(methods.sort(), ['eth_call', 'eth_call', 'eth_call', 'eth_getBalance']);
  const odd = await E.readBalances(56, OWNER, [USDT], { multicall: true, fetchImpl: node({ result: MC.encodeFunctionResult('aggregate3', [[[true, word(1n)]]]) }) });
  assert.equal(odd.multicall, false, 'an answer for another number of calls is not used');
});

test('confirm and approval screens name a test network as one', () => {
  assert.deepEqual([1, 97, 11155111, 10143, 43113].map((id) => E.networkLabel(E.CHAINS[id])),
    ['Ethereum', 'BNB Smart Chain Testnet', 'Sepolia (Testnet)', 'Monad Testnet', 'Avalanche Fuji (Testnet)']);
  const view = E.describeTx({ tx: { to: OWNER, value: '0x1', data: '0x' }, chainId: 11155111, from: OWNER, feeWei: 1n });
  assert.deepEqual(plain(view.rows[0]), ['Network', 'Sepolia (Testnet)']);
});
