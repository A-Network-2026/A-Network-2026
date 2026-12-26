/**
 * ANET Core Wallet — the wallet fee on ANET Layer 1 (owner-approved, December 2026).
 * A Send from this wallet's own screen is followed by a second transfer of 25,000 ANTS to A Network's
 * wallet-fee address. Layer 1 lets a transfer carry exactly one fixed network fee, paid to the block's
 * miners, so the fee transfer pays that network fee as well. It is paid from spendable ANET only: the
 * fee address has no 1,000 sessions, so ANET still vesting cannot reach it (AIP-2). The A Network app
 * charges the same fee on its sends from version 1.0.145; requests from websites pay none, except the
 * P2P lock fee that the DEX page asks for itself.
 */
(function (global) {
  'use strict';

  var FEE_WALLET = 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52';
  var FEE_ANTS = 25000;

  // What a Send of `amountAnts` from `from` costs; the fee wallet itself pays no wallet fee.
  function plan(from, amountAnts, networkFeeAnts) {
    var charged = String(from || '').trim().toUpperCase() !== FEE_WALLET;
    var walletFee = charged ? FEE_ANTS : 0;
    var networkFees = networkFeeAnts * (charged ? 2 : 1);
    return { amount: amountAnts, walletFee: walletFee, networkFees: networkFees, total: amountAnts + walletFee + networkFees };
  }

  // The signed memo that links a fee transfer to what it paid for (Layer 1 allows 160 characters).
  function memo(subject) {
    return ('ANET Core Wallet fee for ' + String(subject || '')).slice(0, 160);
  }

  global.AnetWalletFee = { FEE_WALLET: FEE_WALLET, FEE_ANTS: FEE_ANTS, plan: plan, memo: memo };
})(typeof window !== 'undefined' ? window : this);
