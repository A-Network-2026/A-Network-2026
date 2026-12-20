// assets/js/tokenomics.js: exact BigInt supply categories, "Data unavailable" instead of estimates, the
// source order (follower /supply, follower /node/status, explorer /stats/investor) and the emission schedule.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/tokenomics.js'), ctx, { filename: 'tokenomics.js' });
const T = ctx.AnetTokenomics;
const MAX = 2_100_000_000_000_000n;
const LEGACY = 25_189_021_715n;

// GET /supply of a 0.10.0 follower on 19 December 2026 (height 49,914).
const supply = (over = {}) => ({
  chain_id: 'anet-private-mainnet-1', height: 49914, block_time: '2026-12-19T07:40:00+00:00',
  max_supply_ants: 2100000000000000, activation_issued_ants: 0, legacy_issuance_ants: 25189021715, burned_ants: 0,
  outstanding_ants: 25189021715, locked_ants: 1000, spendable_ants: 25189020715, remaining_ants: 2099974810978285,
  reconciles: true, source: 'ANET Core follower: every block replayed and verified by this node', ...over,
});
// GET /node/status of a 0.9.0 follower: no burns, no locked coins.
const status = {
  head: { chain_id: 'anet-private-mainnet-1', tip_height: 49916 }, version: '0.9.0', last_sync_at: '2026-12-19T07:49:01Z',
  ledger: { native_supply_ants: 25189021715, max_supply_ants: 2100000000000000, activation_credited_ants: 0, legacy_issuance_ants: 25189021715, network_fees_ants: 50000 },
};
// GET /stats/investor of the explorer, 19 December 2026.
const investor = {
  chain_id: 'anet-private-mainnet-1', native_supply_ants: 25189021715, wallet_balances_ants: 13730232939, latest_block_height: 49912,
  metrics: {
    total_sessions: 28244061, halving_stage: 0, max_halving_stage: 19, current_reward_per_session_ants: 262144,
    next_reward_per_session_ants: 131072, remaining_sessions_to_halving: 3972255939, total_accumulated_ants: 9763946888518,
  },
};

test('units and pct: exact decimal text from BigInt, no float rounding', () => {
  assert.equal(T.units(LEGACY, 8), '251.89021715');
  assert.equal(T.units(MAX, 8), '21,000,000');
  assert.equal(T.units(2_099_974_810_978_285n, 8, 2), '20,999,748.1');
  assert.equal(T.units(10_499_898_020_348_679_198_304_077n, 18, 2), '10,499,898.02');
  assert.equal(T.pct(LEGACY, MAX), '0.0012%');
  assert.equal(T.pct(MAX - LEGACY, MAX), '99.9988%');
  assert.equal(T.pct(1n, MAX), '<0.0001%');
  assert.equal(T.pct(MAX - 1n, MAX), '>99.9999%');
  assert.equal(T.pct(0n, MAX), '0%');
  assert.equal(T.pct(MAX, MAX), '100%');
  assert.equal(T.big(25189021715), LEGACY);
  assert.equal(T.big('2100000000000000'), MAX);
  for (const bad of [-1, 1.5, 2 ** 53, '1e9', '', null, undefined, {}]) assert.equal(T.big(bad), null, String(bad));
});

test('a follower /supply that reconciles: four categories that add up to the maximum', () => {
  const m = T.supplyModel({ supply: supply(), status, investor });
  assert.equal(m.source, 'supply');
  assert.equal(m.check, true);
  assert.equal(m.rows.issued, LEGACY);
  assert.equal(m.rows.remaining, MAX - LEGACY);
  assert.deepEqual([...m.categories].map((c) => c.key), ['remaining', 'locked', 'spendable', 'burned']);
  assert.equal(m.categories.reduce((sum, c) => sum + c.value, 0n), MAX);
  assert.equal(m.height, 49914n);
  assert.equal(m.metrics.sessions, 28244061n, 'session metrics still come from the explorer');
});

test('a /supply that does not reconcile, or misses a figure, draws no chart', () => {
  const off = T.supplyModel({ supply: supply({ spendable_ants: 25189021716 }) });
  assert.equal(off.check, false);
  assert.equal(off.categories, null);
  assert.equal(T.supplyModel({ supply: supply({ reconciles: false }) }).check, false, 'the node says it does not reconcile');
  assert.equal(T.supplyModel({ supply: supply({ max_supply_ants: 2100000000000001, remaining_ants: 2099974810978286 }) }).check, false, 'another cap');
  const missing = T.supplyModel({ supply: supply({ locked_ants: undefined, spendable_ants: 'n/a' }) });
  assert.equal(missing.check, null);
  assert.equal(missing.categories, null);
  assert.equal(missing.rows.locked, null);
  assert.equal(missing.rows.outstanding, LEGACY);
  assert.equal(T.supplyModel({ supply: supply({ chain_id: 'anet-devnet-1' }) }).source, null, 'another chain is ignored');
});

test('0.11.0: issued_ants and the burn records a follower verified', () => {
  const m = T.supplyModel({ supply: supply({ issued_ants: 25189021715, burned_ants: 26000, outstanding_ants: 25188995715, spendable_ants: 25188994715 }) });
  assert.equal(m.rows.issued, LEGACY);
  assert.equal(m.check, true, 'a burn lowers outstanding, never issued or the room under the cap');
  const b = T.burnsModel({
    chain_id: 'anet-private-mainnet-1', count: 4, burned_ants_total: 26000, moved_ants_total: 27000,
    records: [
      { height: 66002, kind: 'native_burn', wallet_or_seat: '<img src=x>', ants: 5 },
      { height: 66001, kind: 'mint', wallet_or_seat: 'ANETE53B24FD164529753D5B2CEA1251D616C923', ants: 1 },
      { height: 66000, kind: 'seat_move', wallet_or_seat: 'ANET0F4BD255A4B665F4E702DA3508AB2C0FCA44', ants: 27000, to: 'ANET6944C13C29BAD50748B19D83E7B79CB06CC1' },
      { height: 66000, kind: 'seat_burn', wallet_or_seat: 'ANETE53B24FD164529753D5B2CEA1251D616C923', ants: 26000, to: null },
    ],
  });
  assert.equal(b.records.length, 3, 'an unknown kind is skipped');
  assert.equal(b.records[0].wallet, null, 'only ANET addresses are linked');
  assert.equal(b.records[1].burned, false, 'a seat move burns nothing');
  assert.equal(b.records[1].to, 'ANET6944C13C29BAD50748B19D83E7B79CB06CC1');
  assert.equal(b.records[2].ants, 26000n);
  assert.equal(b.burned, 26000n);
  assert.equal(T.burnsModel({ chain_id: 'anet-devnet-1', records: [] }), null, 'another chain is ignored');
  assert.equal(T.burnsModel({ chain_id: 'anet-private-mainnet-1' }), null, 'not a /burns answer');
});

test('a 0.9.0 follower ledger: burns, locked and spendable stay Data unavailable', () => {
  const m = T.supplyModel({ status, investor });
  assert.equal(m.source, 'status');
  assert.equal(m.label, 'ANET Core 0.9.0 follower');
  assert.equal(m.rows.outstanding, LEGACY);
  assert.equal(m.rows.activation, 0n);
  assert.equal(m.rows.issued, LEGACY);
  assert.equal(m.rows.remaining, MAX - LEGACY);
  for (const k of ['burned', 'locked', 'spendable']) assert.equal(m.rows[k], null, k);
  assert.equal(m.categories, null);
  assert.equal(m.height, 49916n);
});

test('the explorer only: the outstanding supply and the session metrics, nothing estimated', () => {
  const m = T.supplyModel({ investor });
  assert.equal(m.source, 'investor');
  assert.equal(m.rows.outstanding, LEGACY);
  assert.equal(m.rows.max, MAX, 'the cap is a protocol constant');
  assert.equal(m.rows.legacy, LEGACY, 'legacy-era issuance is fixed history');
  for (const k of ['issued', 'activation', 'burned', 'locked', 'spendable', 'remaining']) assert.equal(m.rows[k], null, k);
  assert.equal(m.categories, null);
  assert.equal(m.metrics.stage, 0n);
  assert.equal(m.metrics.reward, 262144n);
  assert.equal(m.metrics.nextThreshold, 4_000_500_000n);
  assert.equal(m.metrics.pending, 9_763_946_888_518n, 'pending entitlements are reported apart');
  const none = T.supplyModel({});
  assert.equal(none.source, null);
  assert.equal(none.rows.outstanding, null);
  assert.equal(none.metrics.sessions, null);
});

test('the emission table mirrors anet-chain src/activation.rs', () => {
  const rows = T.emissionTable();
  assert.equal(rows.length, 21);
  assert.equal(rows[0].stage, 'launch');
  assert.equal(rows[0].issued, 2_441_406_000_000n, '500,000 sessions at 4,882,812 ANTS');
  assert.deepEqual([rows[1].stage, rows[1].from, rows[1].to, rows[1].reward], [0, 500_000n, 4_000_500_000n, 262_144n]);
  assert.equal(rows[19].reward, 1n);
  assert.deepEqual([rows[20].stage, rows[20].reward, rows[20].issued, rows[20].to], [19, 0n, 0n, null]);
  assert.equal(rows[20].cumulative, 2_099_589_406_000_000n, '20,995,894.06 ANET');
  assert.ok(rows[20].cumulative <= MAX);
  for (let i = 2; i < rows.length; i++) assert.equal(rows[i].from, rows[i - 1].to);
  assert.equal(T.rewardAt(499_999n), 4_882_812n);
  assert.equal(T.rewardAt(500_000n), 262_144n);
  assert.equal(T.rewardAt(4_000_499_999n), 262_144n);
  assert.equal(T.rewardAt(4_000_500_000n), 131_072n);
  assert.equal(T.stageOf(10n ** 15n), 19n);
  assert.equal(T.rewardAt(10n ** 15n), 0n);
  assert.equal(T.stageOf(28_244_061n), 0n, 'live on 19 December 2026');
});

test('legacy-era issuance itemized on the page adds up to the fixed total', () => {
  const html = read('tokenomics/index.html');
  const amounts = [...html.matchAll(/<td class="num">(\d+)\.(\d{8})<\/td>/g)].map(([, whole, frac]) => BigInt(whole + frac));
  assert.equal(amounts.length, 4);
  assert.equal(amounts[0] + amounts[1] + amounts[2], LEGACY);
  assert.equal(amounts[3], LEGACY);
});

test('wanetModel: holdings from eth_call answers, the external part derived exactly', () => {
  const word = (v) => '0x' + BigInt(v).toString(16).padStart(64, '0');
  const total = 21_000_000n * 10n ** 18n;
  const vault = 10_499_898_020_348_679_198_304_077n;
  const pool = 1_007_182_743_844_729_175_745n;
  const answers = ['0x85b8937', word(total), word(18), word(0), word(vault), word(pool), word(33_457_200_000_000_000_000n)];
  const m = T.wanetModel(answers);
  assert.equal(m.block, 140_216_631n);
  assert.equal(m.fixed, true);
  assert.equal(m.renounced, true);
  assert.equal(m.external, total - vault - pool);
  assert.equal(m.holdings.reduce((sum, h) => sum + h.value, 0n), total);
  assert.equal(T.wanetModel(answers.with(3, word('0x' + '1'.repeat(40)))).renounced, false);
  assert.equal(T.wanetModel(answers.with(2, word(8))).total, null, 'unexpected decimals: no amounts');
  assert.equal(T.wanetModel(answers.with(4, word(total + 1n))).holdings, null, 'a vault above the total');
  const none = T.wanetModel(null);
  assert.equal(none.total, null);
  assert.equal(none.holdings, null);
});
