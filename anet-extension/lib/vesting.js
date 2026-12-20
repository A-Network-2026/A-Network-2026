/**
 * ANET Core Wallet — spendable and locked ANET (AIP-2, from block 48,000).
 * GET /accounts/:address → ants_balance (total) and, once AIP-2 is active, locked_ants, unlocked_ants,
 * spendable_ants (unlocked minus queued transfers; the producer only) and unlocks ([{ unlock_ms, ants }],
 * earliest first). Before activation they are absent: everything is spendable and nothing is locked.
 * Same rule as the website's AnetUI.balances (assets/js/anet-ui.js).
 */
(function (global) {
  'use strict';

  function isAnts(v) { return typeof v === 'number' && Number.isFinite(v); }

  // → { total, spendable, locked, next: { ants, date: 'June 20, 2027 at 00:00 UTC' } | null }, amounts in ANTS.
  function balances(account) {
    var a = account || {};
    var total = Number(a.ants_balance) || 0;
    var spendable = isAnts(a.spendable_ants) ? a.spendable_ants : isAnts(a.unlocked_ants) ? a.unlocked_ants : total;
    var locked = isAnts(a.locked_ants) ? a.locked_ants : 0;
    var first = Array.isArray(a.unlocks) ? a.unlocks[0] : null;
    var at = new Date(first && isAnts(first.unlock_ms) ? first.unlock_ms : NaN);
    var next = isAnts(first && first.ants) && !isNaN(at)
      ? { ants: first.ants, date: at.toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }) + ' at ' + at.toISOString().slice(11, 16) + ' UTC' }
      : null;
    return { total: total, spendable: spendable, locked: locked, next: next };
  }

  global.AnetVesting = { balances: balances };
})(typeof window !== 'undefined' ? window : this);
