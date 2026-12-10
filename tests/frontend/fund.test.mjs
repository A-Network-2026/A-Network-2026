// assets/js/fund.js — the support page's pure helpers: credential verification against the published
// test vectors (anet-chain test-fixtures/support/credentials.json), supporter codes, amounts and BIP 21 links.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console, btoa, atob, TextEncoder, Uint8Array };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/vendor/anet-crypto.bundle.js'), ctx, { filename: 'anet-crypto.bundle.js' });
vm.runInContext(read('assets/js/fund.js'), ctx, { filename: 'fund.js' });
const F = ctx.AnetFund;
const noble = ctx.AnetNoble;

// TEST key derived from a published seed; never trusted outside tests.
const TEST_KEY = '032d049b28183a868f3b52be997b8b7f39848eb6d4dd842c5641b3026ed2a0d3ad';
const supporter = {
  v: 1, type: 'anet-supporter', ref: 'SUP-0123456789AB', issued: '2026-12-11', network: 'bitcoin', lifetime: true,
  name: 'Test Supporter', public: true, key: TEST_KEY,
  sig: '606fe21df91a1a520d04d3e505bda10492ad654e887bf69e9b55a5d3768614216fe2731d4f631abdbb839d7f2cea6d7c5550b9eb4f517e0345658ae4e269d7b3',
};
const receipt = {
  v: 1, type: 'anet-donation-receipt', ref: 'DON-F2739C523A74', issued: '2026-12-11', network: 'bitcoin',
  txid: 'f2739c523a74aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', amount_sats: 4163,
  address: 'bc1qyzdee7vhlcu87calyc4e00ez8l5gh2778tjvn7', key: TEST_KEY,
  sig: 'a798c517055d354c7570ce5a3cc7d248b27d94357f747521a2df716b915bbef8055531c1463856f88f4988c771ad4d73f2fbe5f4c68409a28afccc835702c0ba',
};
const CODE = 'anet-supporter:eyJpc3N1ZWQiOiIyMDI2LTEyLTExIiwia2V5IjoiMDMyZDA0OWIyODE4M2E4NjhmM2I1MmJlOTk3YjhiN2YzOTg0OGViNmQ0ZGQ4NDJjNTY0MWIzMDI2ZWQyYTBkM2FkIiwibGlmZXRpbWUiOnRydWUsIm5hbWUiOiJUZXN0IFN1cHBvcnRlciIsIm5ldHdvcmsiOiJiaXRjb2luIiwicHVibGljIjp0cnVlLCJyZWYiOiJTVVAtMDEyMzQ1Njc4OUFCIiwic2lnIjoiNjA2ZmUyMWRmOTFhMWE1MjBkMDRkM2U1MDViZGExMDQ5MmFkNjU0ZTg4N2JmNjllOWI1NWE1ZDM3Njg2MTQyMTZmZTI3MzFkNGY2MzFhYmRiYjgzOWQ3ZjJjZWE2ZDdjNTU1MGI5ZWI0ZjUxN2UwMzQ1NjU4YWU0ZTI2OWQ3YjMiLCJ0eXBlIjoiYW5ldC1zdXBwb3J0ZXIiLCJ2IjoxfQ';
const N = BigInt('0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141');

test('credentials: the published vectors verify only with a trusted key and unchanged fields', () => {
  const keys = [TEST_KEY];
  assert.equal(F.verifyCredential(supporter, keys, noble), true);
  assert.equal(F.verifyCredential(receipt, keys, noble), true);
  assert.equal(F.verifyCredential({ ...supporter, name: 'Someone Else' }, keys, noble), false, 'tampered');
  assert.equal(F.verifyCredential({ ...receipt, amount_sats: 41630 }, keys, noble), false, 'tampered receipt');
  assert.equal(F.verifyCredential(supporter, [], noble), false, 'no trusted keys');
  assert.equal(F.verifyCredential(supporter, ['02' + '11'.repeat(32)], noble), false, 'untrusted key');
  assert.equal(F.verifyCredential({ ...supporter, sig: supporter.sig.toUpperCase() }, keys, noble), false);
  const highS = (N - BigInt('0x' + supporter.sig.slice(64))).toString(16).padStart(64, '0');
  assert.equal(F.verifyCredential({ ...supporter, sig: supporter.sig.slice(0, 64) + highS }, keys, noble), false, 'high-S');
  assert.equal(F.verifyCredential(null, keys, noble), false);
  assert.equal(F.verifyCredential([], keys, noble), false);
  assert.equal(F.TRUSTED_KEYS.includes(TEST_KEY), false, 'the test key is never trusted by the page');
});

test('supporter codes: same format as the payment service and ANET Core', () => {
  assert.equal(F.toCode(supporter), CODE);
  assert.deepEqual(JSON.parse(JSON.stringify(F.fromCode(CODE))), supporter);
  assert.deepEqual(JSON.parse(JSON.stringify(F.parseCredential(`  ${CODE}\n`))), supporter);
  assert.deepEqual(JSON.parse(JSON.stringify(F.parseCredential(JSON.stringify(supporter, null, 2)))), supporter, 'downloaded file');
  assert.equal(F.parseCredential('anet-supporter:not base64!'), null);
  assert.equal(F.parseCredential('[1,2]'), null);
  assert.equal(F.parseCredential(''), null);
});

test('toSats: USD, sats and BTC, with anything unclear refused', () => {
  assert.equal(F.toSats('1', 'usd', 47405.24), 2110);
  assert.equal(F.toSats('1', 'usd', null), null, 'no price');
  assert.equal(F.toSats('2,110', 'sats'), 2110);
  assert.equal(F.toSats('1.5', 'sats'), null);
  assert.equal(F.toSats('0.0001', 'btc'), 10000);
  assert.equal(F.toSats('.5', 'btc'), 50000000);
  assert.equal(F.toSats('0.000000001', 'btc'), null, 'below one sat');
  assert.equal(F.toSats('21000001', 'btc'), null, 'more than 21 million BTC');
  assert.equal(F.toSats('1e3', 'sats'), null);
  assert.equal(F.toSats('-5', 'sats'), null);
  assert.equal(F.toSats('  ', 'usd', 47405.24), 0, 'empty means any amount');
});

test('bip21: same links as the payment service', () => {
  const address = 'bc1qyzdee7vhlcu87calyc4e00ez8l5gh2778tjvn7';
  assert.equal(F.bip21(address, 2152, 'A Network supporter'), `bitcoin:${address}?amount=0.00002152&label=A%20Network%20supporter`);
  assert.equal(F.bip21(address, 100000000, 'A Network'), `bitcoin:${address}?amount=1&label=A%20Network`);
  assert.equal(F.bip21(address, 0), `bitcoin:${address}?label=A%20Network`);
});
