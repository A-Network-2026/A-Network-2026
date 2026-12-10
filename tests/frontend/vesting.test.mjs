// AIP-2 (from block 48,000): wallets show and use the spendable part of a balance. The website's AnetUI.balances
// (assets/js/anet-ui.js) and the extension's AnetVesting.balances (anet-extension/lib/vesting.js) read it from
// GET /accounts/:address; the DEX, bridge and Marketplace balance checks use it.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadModules } from './harness.mjs';

const ANTS = 100_000_000;
const WALLET = 'ANET' + 'AB12'.repeat(9);
const plain = (value) => JSON.parse(JSON.stringify(value));

function load(...files) {
  const ctx = { console };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const file of files) vm.runInContext(read(file), ctx, { filename: file });
  return ctx;
}
const site = load('assets/js/anet-ui.js').AnetUI.balances;
const extension = load('anet-extension/lib/vesting.js').AnetVesting.balances;

// The producer's GET /accounts/:address once AIP-2 is active (anet-chain src/state.rs, AccountView).
const AIP2 = {
  address: WALLET, ants_balance: 50 * ANTS, sessions: 1200, asset_balances: {},
  swap_locked_ants: 30 * ANTS, swap_vested_bps: 4000,
  locked_ants: 30 * ANTS, unlocked_ants: 20 * ANTS, spendable_ants: 19 * ANTS,
  unlocks: [{ unlock_ms: Date.UTC(2027, 5, 19), ants: 7.5 * ANTS }, { unlock_ms: Date.UTC(2027, 8, 19), ants: 22.5 * ANTS }],
};
const ALL_LOCKED = { ...AIP2, locked_ants: 50 * ANTS, unlocked_ants: 0, spendable_ants: 0, swap_locked_ants: 50 * ANTS };

test('before AIP-2 (fields absent or null) the whole balance is spendable and nothing is locked', () => {
  for (const balances of [site, extension]) {
    assert.deepEqual(plain(balances({ ants_balance: 50 * ANTS, swap_locked_ants: 10 * ANTS })), { total: 50 * ANTS, spendable: 50 * ANTS, locked: 0, next: null });
    assert.deepEqual(plain(balances({ ants_balance: 7, locked_ants: null, unlocked_ants: null, spendable_ants: null, unlocks: null })), { total: 7, spendable: 7, locked: 0, next: null });
    assert.deepEqual(plain(balances(null)), { total: 0, spendable: 0, locked: 0, next: null });
  }
});

test('once AIP-2 is active: spendable_ants, locked_ants and the first upcoming unlock', () => {
  for (const balances of [site, extension]) {
    assert.deepEqual(plain(balances(AIP2)), { total: 50 * ANTS, spendable: 19 * ANTS, locked: 30 * ANTS, next: { ants: 7.5 * ANTS, date: 'June 19, 2027 at 00:00 UTC' } });
    const { spendable_ants, ...follower } = AIP2; // a follower has no mempool, so it reports no spendable_ants
    assert.equal(balances(follower).spendable, 20 * ANTS, 'falls back to unlocked_ants, never to the total');
    assert.equal(balances({ ...AIP2, unlocks: [] }).next, null);
  }
});

test('DEX: the wallet balance behind MAX, cash-out and the pool fill is the spendable part', async () => {
  let account = { address: WALLET, ants_balance: 50 * ANTS, sessions: 1200, asset_balances: {} };
  const ctx = loadModules({
    solana: false, rpc: false, dex: false, wallet: true,
    fetch: async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('/accounts/') ? account : {}) }),
  });
  ctx.sessionStorage = ctx.localStorage;
  vm.runInContext(read('assets/js/anet-auth.js'), ctx, { filename: 'anet-auth.js' });
  vm.runInContext(read('assets/js/dex.js'), ctx, { filename: 'dex.js' });
  const run = (code) => vm.runInContext(code, ctx);
  run(`state.anetWallet.address = '${WALLET}';`);
  await ctx.refreshAnetBalance();
  assert.equal(run('state.anetWallet.balance'), 50 * ANTS, 'unchanged before AIP-2');
  account = AIP2;
  await ctx.refreshAnetBalance();
  assert.equal(run('state.anetWallet.balance'), 19 * ANTS);
  assert.equal(run('state.anetWallet.account.locked_ants'), 30 * ANTS, 'the locked part stays available for the Locked line');
});

test('bridge export: only spendable ANET can be exported once AIP-2 is active', () => {
  const T = loadModules({ solana: false, wallet: true }).AnetBridge.__test;
  const to = '0x9C7C1058fdc9b710f688ECb7562924D9AE771417';
  assert.equal(T.exportLimits({ ants_balance: 50 * ANTS, sessions: 1200, swap_locked_ants: 30 * ANTS }).maxAnts, 20 * ANTS - 1000, 'before AIP-2 the swap-out lock applies as before');
  const limits = T.exportLimits(AIP2);
  assert.equal(limits.eligible, true);
  assert.equal(limits.maxAnts, 19 * ANTS - 1000, 'spendable (unlocked, beyond queued transfers) less the validator fee');
  assert.equal(limits.balance, 19 * ANTS, 'the Balance shown on the Bridge tab is the spendable part');
  assert.match(T.validateBurn({ amountAnts: 19 * ANTS, recipient: to, limits }), /exceeds what this wallet can export/);
  assert.equal(T.validateBurn({ amountAnts: 19 * ANTS - 1000, recipient: to, limits }), null);
  const none = T.exportLimits(ALL_LOCKED);
  assert.equal(none.eligible, false);
  assert.deepEqual([...none.reasons], ['No exportable balance.']);
});

test('Marketplace: a purchase needs spendable ANET; locked ANET can still pay the network fee', () => {
  const ctx = load('assets/js/anet-ui.js', 'assets/js/marketplace.js');
  const M = ctx.AnetMarket;
  const token = M.tokenView({
    token_id: 'ACN-6C3E44EB491C5F619A2C', creator: 'ANET467DB4EEB1513402D5ACA10A3177FD669CAA', owner: 'ANET6944C13C29BAD50748B19D83E7B79CB06CC1',
    content_hash: 'ab'.repeat(32), metadata_hash: 'cd'.repeat(32), royalty_bps: 500, listing: { price_ants: 2 * ANTS },
  });
  // The signed-in wallet exactly as loadAccount builds it.
  const me = (account) => {
    const b = ctx.AnetUI.balances(account);
    return { wallet: WALLET, sessions: 1200, balance: b.spendable, locked: b.locked, feeAnts: 25000 };
  };
  assert.equal(M.buyBlock(token, me({ ants_balance: 50 * ANTS })), '');
  assert.equal(M.buyBlock(token, me(AIP2)), '');
  assert.equal(M.buyBlock(token, me(ALL_LOCKED)), 'Not enough ANET: this needs 2.00025 ANET with the network fee. You have 0 ANET.');
  assert.equal(M.feeBlock(me(ALL_LOCKED)), '', 'locked ANET pays network fees (AIP-2 §2, §8 decision 8)');
  assert.match(M.feeBlock(me({ ants_balance: 0 })), /network fee/);
});
