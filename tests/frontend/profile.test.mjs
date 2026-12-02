// assets/js/profile.js — public profile helpers: wallet input, the mining rows and the badge (no DOM, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/profile.js'), ctx, { filename: 'profile.js' });
const P = ctx.AnetProfile;
const plain = (value) => JSON.parse(JSON.stringify(value));

test('normalizeWallet keeps letters, digits, _ and - upper-cased; a wallet has at least 20 characters', () => {
  assert.equal(P.normalizeWallet(' anet467db4eeb1513402d5aca10a3177fd669caa '), 'ANET467DB4EEB1513402D5ACA10A3177FD669CAA');
  assert.equal(P.normalizeWallet('<script>ANET</script>'), 'SCRIPTANETSCRIPT');
  assert.equal(P.validWallet(P.normalizeWallet('ANET123')), false);
  assert.equal(P.validWallet(P.normalizeWallet('ANET467DB4EEB1513402D5ACA10A3177FD669CAA')), true);
});

test('miningView shows sessions, settlements, rank and colony only for a public mining profile', () => {
  assert.equal(P.miningView({ success: true, status: 'locked', message: 'Complete 1,000 sessions' }), null);
  assert.equal(P.miningView({ success: false }), null);
  const view = P.miningView({
    success: true, status: 'active', colonyCode: 'anet1<b>', profile: { name: 'Ada', avatarUrl: 'javascript:alert(1)' },
    stats: { completedSessions: 1234, requiredSessions: 1000, settlementCount: 3, rank: 512 },
  });
  assert.deepEqual(plain(view), {
    name: 'Ada', avatar: '',
    rows: [['Sessions', '1,234 / 1,000'], ['Settlements', '3'], ['Rank', '#512'], ['Colony code', 'anet1b']],
  });
  assert.equal(P.miningView({ success: true, profile: { avatarUrl: 'https://cdn.example/a.png' }, stats: {} }).avatar, 'https://cdn.example/a.png');
  assert.deepEqual(plain(P.miningView({ success: true, stats: { rank: 0 } }).rows[2]), ['Rank', '—']);
});

test('badgeOf accepts only blue or gold', () => {
  assert.equal(P.badgeOf({ badge: 'gold' }), 'gold');
  assert.equal(P.badgeOf({ badge: 'blue' }), 'blue');
  assert.equal(P.badgeOf({ badge: 'constructor' }), 'none');
  assert.equal(P.badgeOf(null), 'none');
});
