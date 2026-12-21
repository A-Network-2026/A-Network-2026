// AnetScan (scan.html): the pure helpers of assets/js/scan-lib.js (hash routes, search classification, exact ANTS
// amounts and shares, CSV, transaction ids and records) and the page's Content-Security-Policy for the hosts its
// scripts call.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { URLSearchParams, TextEncoder, crypto: globalThis.crypto };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/scan-lib.js'), ctx, { filename: 'assets/js/scan-lib.js' });
const S = ctx.AnetScanLib;
const plain = (value) => JSON.parse(JSON.stringify(value));
const ADDR = 'ANETB7D253831AFBB32891FB29F9A18860F5C508';
const HASH = '186d151354f00211a9531a206e4f62b68a9aee29d73db14621ed93f6dabbab32';

test('routes: pages with ids and queries, home, the old one-page anchors, and in-page anchors that are no route', () => {
  assert.deepEqual(plain(S.parseRoute('')), { page: 'home', id: '', query: {} });
  assert.deepEqual(plain(S.parseRoute('#/')), { page: 'home', id: '', query: {} });
  assert.deepEqual(plain(S.parseRoute('#/block/50678')), { page: 'block', id: '50678', query: {} });
  assert.deepEqual(plain(S.parseRoute(`#/address/${ADDR}?tab=tokens&p=2`)), { page: 'address', id: ADDR, query: { tab: 'tokens', p: '2' } });
  assert.deepEqual(plain(S.parseRoute('#/accounts?ps=50&p=2')), { page: 'accounts', id: '', query: { ps: '50', p: '2' } });
  assert.deepEqual(plain(S.parseRoute('#/token/%3Cb%3E')), { page: 'token', id: '<b>', query: {} });
  assert.equal(S.parseRoute('#/token/%E0%A4%A').id, '', 'a malformed escape gives no id');
  assert.equal(S.parseRoute('#/wallet/1').page, 'notfound');
  assert.equal(S.parseRoute('#validators').page, 'validators');
  assert.equal(S.parseRoute('#blockchain').page, 'blocks');
  assert.equal(S.parseRoute('#main'), null);
  for (const [page, id, query] of [['tx', HASH, { block: '4770' }], ['address', ADDR, { tab: 'nfts', p: '3' }], ['charts', '', { days: '90' }], ['token', 'a/b?"<\'', null]]) {
    assert.deepEqual(plain(S.parseRoute(S.href(page, id, query))), { page, id, query: query || {} }, `${page} round trip`);
  }
});

test('search: heights, block or transaction hashes, addresses, .ant names and token symbols, narrowed by the filter', () => {
  const c = (q, filter) => plain(S.classify(q, filter));
  assert.deepEqual(c('50678'), { kind: 'block', value: '50678' });
  assert.deepEqual(c(' #50,678 '), { kind: 'block', value: '50678' });
  assert.deepEqual(c(HASH.toUpperCase()), { kind: 'hash', value: HASH });
  assert.deepEqual(c('0x' + HASH), { kind: 'hash', value: HASH });
  assert.deepEqual(c(HASH, 'tx'), { kind: 'tx', value: HASH });
  assert.deepEqual(c(HASH, 'block'), { kind: 'block', value: HASH });
  assert.deepEqual(c(ADDR.toLowerCase()), { kind: 'address', value: ADDR });
  assert.deepEqual(c('Coach.ant'), { kind: 'name', value: 'coach.ant' });
  assert.deepEqual(c('coach', 'name'), { kind: 'name', value: 'coach.ant' });
  assert.deepEqual(c('wanet'), { kind: 'token', value: 'WANET' });
  assert.equal(S.classify('50678', 'address'), null);
  assert.equal(S.classify(HASH, 'address'), null);
  assert.equal(S.classify('WANET', 'block'), null);
  for (const junk of ['', '   ', '<script>', 'a', '12345678901234567', HASH + '0', 'x.ant.ant']) assert.equal(S.classify(junk), null, junk);
});

test('ANTS amounts are exact to the last ANTS, grouped, with trailing zeros trimmed', () => {
  assert.equal(S.units(2100000000000000), '21,000,000');
  assert.equal(S.units('90071992547409930'), '900,719,925.4740993', 'beyond Number precision');
  assert.equal(S.units('13957231652'), '139.57231652');
  assert.equal(S.units(25000), '0.00025');
  assert.equal(S.units(1), '0.00000001');
  assert.equal(S.units(0), '0');
  assert.equal(S.units(-150000000), '-1.5');
  assert.equal(S.units(1234567, 0), '1,234,567');
  assert.equal(S.units(968966, 2), '9,689.66');
  for (const bad of [null, undefined, '', 'abc', 1.5, NaN, true, '1e3']) assert.equal(S.units(bad), '—', String(bad));
});

test('shares of issued ANET are exact, rounded half up to 4 decimals, and never show a holding as 0%', () => {
  // Rank 1 and the fee reserve of GET /accounts/top against issued_ants of GET /supply at block 50,739.
  assert.equal(S.share(13727231652, 25887605686), '53.0263%');
  assert.equal(S.share('2000', '25887605686'), '<0.0001%');
  assert.equal(S.share(0, 25887605686), '0%');
  assert.equal(S.share(25887605686, 25887605686), '100.0000%');
  assert.equal(S.share(1, 2000000), '0.0001%', 'half a step rounds up');
  assert.equal(S.share(1, 2000001), '<0.0001%');
  assert.equal(S.share('90071992547409930', '180143985094819860'), '50.0000%', 'beyond Number precision');
  for (const [part, whole] of [[1, 0], [-1, 10], [1.5, 10], [1, null], ['x', 10], [true, 10]]) assert.equal(S.share(part, whole), '—', `${part}/${whole}`);
});

test('CSV: commas, quotes and line breaks are quoted, and spreadsheet formulas are neutralised', () => {
  assert.equal(S.csvCell('plain'), 'plain');
  assert.equal(S.csvCell(12.5), '12.5');
  assert.equal(S.csvCell(null), '');
  assert.equal(S.csvCell('a,b'), '"a,b"');
  assert.equal(S.csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(S.csvCell('two\nlines'), '"two\nlines"');
  assert.equal(S.csvCell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(S.csvCell('+1'), "'+1");
  assert.equal(S.csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(S.toCsv([['Txn hash', 'Description'], [HASH, 'migration, resweep']]), `Txn hash,Description\r\n${HASH},"migration, resweep"\r\n`);
});

test('transaction ids are the ones anet-chain gives: SHA-256 of the JSON the node serves, or the signed tx_hash', async () => {
  // The first transaction of block 4,770 exactly as GET /blocks/4770 serves it; its events and the account activity
  // of both wallets list it under HASH.
  const tx = {
    tx_type: 'migration_sweep', from: 'ANETDD3E1DDBCAE527EF3F63BE9C979DBE68D54C', to: ADDR, amount_ants: 13957231652, fee_ants: 1000, nonce: 0,
    memo: 'migration:resweep:ANETDD3E1DDBCAE527EF3F63BE9C979DBE68D54C', timestamp: '2026-06-28T16:18:48.798561629Z', chain_id: 'anet-private-mainnet-1', payload: {},
  };
  assert.equal(await S.txId(tx), HASH);
  assert.equal(await S.txId({ ...tx, tx_hash: ` ${HASH.toUpperCase()} ` }), HASH);
});

// Block 165 (a bridge credit) and the NetworkFee record of the DEX swap at block 48,404, as GET /blocks serves them.
const CREDIT = '457d2b18ba59615cd4844c4e94fa7c9ae5f3718425132c5663443dde3b254498';
const SWAP = 'fe2d58fac7772f0f322746407ccdc6d0129ca081771e69af1efee822c765a109';
const B165 = {
  block_height: 165, hash: '119bd86b9fffc88622611da5704861317e429bc83b3ddb4fe6918c9818e1a154', epoch_end: '2026-05-31T12:36:28Z',
  transactions: [{ tx_type: 'transfer', from: 'ANET000000000000000000000000000000000000', to: 'ANETBE1255DB10D0E65B8EF5AA7B606D5177B14F', amount_ants: 986056, fee_ants: 1000, nonce: 0,
    memo: 'bridge:evm:0x403a4feea774e772affbee9c8d9a4d724f537313eda2bb166650f7d481452b03', timestamp: '2026-05-31T12:36:26.179579869Z', chain_id: 'anet-private-mainnet-1', payload: {} }],
  events: [
    { event_type: 'AppActivity', timestamp: '2026-05-31T12:36:26.179582839Z', attributes: { action: 'bridge_evm_credit_success', detail: '/admin/bridge/evm/credit', wallet: 'ANETBE1255DB10D0E65B8EF5AA7B606D5177B14F' } },
    { event_type: 'TokenTransferred', timestamp: '2026-05-31T12:36:26.228510608Z', tx_hash: CREDIT, attributes: { amount: '986056', from: 'ANET000000000000000000000000000000000000', symbol: 'ANET', to: 'ANETBE1255DB10D0E65B8EF5AA7B606D5177B14F' } },
  ],
};
const FEE = { event_type: 'NetworkFee', timestamp: '2026-12-14T20:39:34.234988161Z',
  attributes: { action_hash: SWAP, fee_ants: '25000', nonce: '1797280771036', payer: 'ANET467DB4EEB1513402D5ACA10A3177FD669CAA', route: 'dex_swap' } };

test('event hashes: tx_hash, the action_hash of a sealed request, and the action a NetworkFee record paid for', () => {
  assert.deepEqual(plain(S.eventHashes(B165.events[1])), [CREDIT]);
  assert.deepEqual(plain(S.eventHashes(FEE)), [SWAP]);
  const auth = JSON.stringify({ action_hash: ` ${HASH.toUpperCase()} `, wallet: ADDR, payload: { route: 'nft_identity_claim' } });
  assert.deepEqual(plain(S.eventHashes({ event_type: 'NftIdentity', attributes: { auth, owner: ADDR } })), [HASH]);
  assert.deepEqual(plain(S.eventHashes({ event_type: 'SwapExecuted', attributes: { action_hash: SWAP, auth: '{not json' } })), [], 'only a NetworkFee record names the action it paid');
  assert.deepEqual(plain(S.eventHashes(B165.events[0])), []);
  assert.deepEqual(plain(S.eventHashes(null)), []);
});

test('the fallback builds the record GET /transactions/:hash answers, and the page reads transactions and actions alike', async () => {
  const ids = await Promise.all(B165.transactions.map(S.txId));
  assert.deepEqual(ids, [CREDIT]);
  const credit = S.recordIn(CREDIT, B165, ids.indexOf(CREDIT), 165);
  assert.deepEqual(plain(credit), {
    hash: CREDIT, kind: 'transaction', status: 'confirmed', block_height: 165, block_hash: B165.hash, block_time: '2026-05-31T12:36:28Z',
    index: 0, confirmations: 1, transaction: B165.transactions[0], events: [{ ...B165.events[1], index: 1 }],
  });
  assert.deepEqual(plain(S.txSummary(credit)), { type: 'transfer', from: 'ANET000000000000000000000000000000000000', to: 'ANETBE1255DB10D0E65B8EF5AA7B606D5177B14F',
    ants: 986056, fee: 1000, nonce: 0, memo: B165.transactions[0].memo, time: '2026-05-31T12:36:26.179579869Z' });
  assert.equal(S.recordIn(HASH, B165, -1, 165), null);

  const swap = S.recordIn(SWAP, { block_height: 48404, hash: 'b'.repeat(64), epoch_end: '2026-12-14T20:39:36Z', transactions: [], events: [{ event_type: 'SwapExecuted', attributes: {} }, FEE] }, -1, 50738);
  assert.deepEqual([swap.kind, swap.index, swap.confirmations, swap.transaction, swap.events.length], ['action', 1, 2335, null, 1]);
  assert.deepEqual(plain(S.txSummary(swap)), { type: 'dex_swap', from: 'ANET467DB4EEB1513402D5ACA10A3177FD669CAA', to: null, ants: null, fee: '25000', nonce: null, memo: '', time: '2026-12-14T20:39:34.234988161Z' });

  // An NFT Identity claim: the signer of the sealed request, and no fee.
  const auth = JSON.stringify({ action_hash: HASH, wallet: 'ANET467DB4EEB1513402D5ACA10A3177FD669CAA' });
  const claim = { kind: 'action', status: 'confirmed', transaction: null, events: [{ event_type: 'NftIdentity', index: 0, timestamp: '2026-12-03T06:05:08.953189731Z', attributes: { auth, owner: ADDR } }] };
  assert.deepEqual(plain(S.txSummary(claim)), { type: 'NftIdentity', from: 'ANET467DB4EEB1513402D5ACA10A3177FD669CAA', to: null, ants: null, fee: null, nonce: null, memo: '', time: '2026-12-03T06:05:08.953189731Z' });
});

test('scan.html allows no inline script, and its connect-src names every host its scripts call', () => {
  const html = read('scan.html');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /script-src 'self';/);
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/i);
  const connect = new Set(/connect-src ([^;]+)/.exec(csp)[1].trim().split(/\s+/));
  const called = new Set();
  for (const [, file] of html.matchAll(/<script src="(assets\/js\/[^"?]+)/g)) {
    const source = read(file);
    for (const m of source.matchAll(/fetch\(\s*[`'"](https:\/\/[^/`'"$?#]+)/g)) called.add(m[1]);
    for (const m of source.matchAll(/\bconst\s+[A-Z0-9_]*(?:NODE|L1)[A-Z0-9_]*\s*=\s*['"`](https:\/\/[^/'"`]+)/g)) called.add(m[1]);
  }
  assert.deepEqual([...called].sort(), ['https://api.dexscreener.com', 'https://explorer.a-network.net']);
  for (const host of called) assert.ok(connect.has(host), `connect-src lacks ${host}`);
});
