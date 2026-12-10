// assets/js/transparency.js — totals are shown only when the block explorers agree, and spending that the
// public ledger doesn't explain is flagged.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/transparency.js'), ctx, { filename: 'transparency.js' });
const T = ctx.AnetTransparency;
const plain = (value) => JSON.parse(JSON.stringify(value));
const stats = (funded, spent) => ({ chain_stats: { funded_txo_sum: funded, spent_txo_sum: spent } });

test('agree: totals only when every explorer that answered reports the same numbers', () => {
  assert.deepEqual(plain(T.agree([T.totals(stats(9000, 4163)), T.totals(stats(9000, 4163))])),
    { totals: { received: 9000, spent: 4163, balance: 4837 }, state: 'agree', count: 2 });
  assert.deepEqual(plain(T.agree([T.totals(stats(9500, 4163)), T.totals(stats(9000, 4163)), T.totals(stats(9000, 4163))])),
    { totals: { received: 9000, spent: 4163, balance: 4837 }, state: 'agree', count: 2 }, 'two of three agree');
  assert.equal(T.agree([null, T.totals(stats(9000, 4163)), T.totals(stats(9000, 4163))]).state, 'agree', 'one explorer down');
  assert.deepEqual(plain(T.agree([T.totals(stats(9000, 4163)), T.totals(stats(9500, 4163))])), { totals: null, state: 'disagree' });
  assert.equal(T.agree([null, T.totals(stats(9000, 0))]).state, 'one');
  assert.equal(T.agree([null, null, null]).state, 'none');
  assert.equal(T.totals(stats(100, 200)), null, 'spent more than received');
  assert.equal(T.totals({}), null);
});

test('summary: pre-launch activity is excluded and unlisted spending is flagged', () => {
  const ledger = JSON.parse(read('data/treasury-ledger.json'));
  assert.equal(ledger.address, T.ADDRESS);
  const chain = { received: 4163 + 2110 + 50000, spent: 4163 };
  assert.deepEqual(plain(T.summary(chain, ledger, 2110)), { donations: 50000, unexplained: 0 });
  assert.deepEqual(plain(T.summary({ ...chain, spent: 4163 + 20000 }, ledger, 2110)), { donations: 50000, unexplained: 20000 });
  const listed = { ...ledger, spending: [{ date: '2027-01-05', purpose: 'Audit', sats: 20000, txid: 'ab'.repeat(32) }] };
  assert.equal(T.summary({ ...chain, spent: 4163 + 20000 }, listed, 2110).unexplained, 0);
  assert.equal(T.summary(chain, ledger, null).donations, null, 'service unavailable');
  // A spend of 20,000 sats (sent + fee) whose 30,000 sats of change came back to the address.
  const spent = { ...listed, spending: [{ ...listed.spending[0], change_sats: 30000 }] };
  const withChange = { received: chain.received + 30000, spent: 4163 + 20000 + 30000 };
  assert.deepEqual(plain(T.summary(withChange, spent, 2110)), { donations: 50000, unexplained: 0 }, 'change is neither a donation nor unexplained');
});
