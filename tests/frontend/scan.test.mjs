// AnetScan (scan.html): the pure helpers of assets/js/scan-lib.js (hash routes, search classification, exact ANTS
// amounts, CSV, transaction ids) and the page's Content-Security-Policy for the hosts its scripts call.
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
  assert.deepEqual(plain(S.parseRoute('#/token/%3Cb%3E')), { page: 'token', id: '<b>', query: {} });
  assert.equal(S.parseRoute('#/token/%E0%A4%A').id, '', 'a malformed escape gives no id');
  assert.equal(S.parseRoute('#/wallet/1').page, 'notfound');
  assert.equal(S.parseRoute('#validators').page, 'validators');
  assert.equal(S.parseRoute('#blockchain').page, 'blocks');
  assert.equal(S.parseRoute('#main'), null);
  for (const [page, id, query] of [['tx', HASH, { block: '4770' }], ['address', ADDR, { tab: 'nfts', p: '3' }], ['charts', '', { blocks: '1024' }], ['token', 'a/b?"<\'', null]]) {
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
