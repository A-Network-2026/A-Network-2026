// assets/js/portal.js — the portfolio's amounts (no DOM, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console, location: { origin: 'https://a-network.net' }, document: { readyState: 'loading', addEventListener() {} } };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/portal.js'), ctx, { filename: 'portal.js' });
const { units } = ctx.AnetPortal;

test('ANTS and BEP-20 amounts are shown exactly, without float rounding', () => {
  assert.equal(units(9985231, 8, 8), '0.09985231');
  assert.equal(units('210000000000000000', 8, 8), '2,100,000,000');
  assert.equal(units(undefined, 8, 8), '0');
  assert.equal(units(123456789012345678901234n, 18, 8), '123,456.78901234');
  assert.equal(units(10n ** 18n, 18, 8), '1');
});
