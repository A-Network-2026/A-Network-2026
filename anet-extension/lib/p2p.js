/**
 * ANET Core Wallet — the P2P market's rules for the wallet's own P2P screen (p2p.js, the Android and iOS app): the DEX
 * page's assets/js/dex-p2p.js ported with the same checks (tests/frontend/extension-p2p.test.mjs runs both side by
 * side), and the trade records this wallet keeps so that Recover can finish a trade from the chains alone.
 *   1. The buyer locks USDT or wANET in the pinned AnetAtomicSwap on BNB Chain under sha256(secret), for the seller's
 *      BNB Chain address. The secret stays in this wallet (sealed like the recovery phrase) until the claim.
 *   2. The seller locks ANET (L1) for the buyer under the same hash (AIP-5 htlc_lock). When the seller's spendable
 *      ANET (L1) covers it, the ANET Core Wallet fee follows the accepted lock: 25,000 ANTS to A Network's fee address.
 *   3. The buyer claims the ANET (L1) with the secret, which publishes it on Layer 1.
 *   4. The seller is paid on BNB Chain with that secret: the keeper sends it, or the seller's Collect.
 * Each side gets its funds back after its lock's timeout (Refund). Pure: no DOM, no keys, no network.
 * The same rules run on the public testnet (AnetP2P.testnet: its own Layer 1, API, BNB Chain testnet contract and tokens,
 * and its own trade records), where trades are practised with test tokens of no value.
 */
(function (root) {
  'use strict';

  // The two markets: mainnet, and the public testnet to practise on (the same trades with test ANET (L1) on anet-testnet-1
  // and test tokens on BNB Chain testnet, none of any value). Each pins its own Layer 1, P2P API, swap contract and tokens.
  const NETWORKS = Object.freeze({
    mainnet: Object.freeze({
      L1: 'https://explorer.a-network.net',
      // Independent followers, each verifying every block itself: A Network's external follower on Fly.io, then its standby.
      L1_FOLLOWERS: Object.freeze(['https://follower.a-network.net', 'https://anet-private-mainnet.onrender.com']),
      CHAIN_ID: 'anet-private-mainnet-1',
      P2P_API: 'https://api.a-network.net/p2p',
      AIP5_HEIGHT: 60000,
      BSC: 56,
      // AnetAtomicSwap, verified on BscScan; the wallet never pays into another contract, whatever the API says.
      SWAP_CONTRACT: '0x674b4843193178e9b449aebdddd86b43eab763a5',
      // The only tokens it takes (its allowedTokens(), fixed at deployment), by P2P asset.
      TOKENS: Object.freeze({
        USDT: '0x55d398326f99059ff775485246999027b3197955',
        USDC: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
        WANET: '0x791055a7d52aa392eae8de04250497f33807e46a',
      }),
      // Offered for new trades: USDC, which the contract also takes, is upgradeable by its issuer (final security review M3).
      ASSETS: Object.freeze(['USDT', 'WANET']),
      LABEL: Object.freeze({ USDT: 'USDT', USDC: 'USDC', WANET: 'wANET' }),
      RECORDS_KEY: 'anet:p2p:trades:v1',
    }),
    testnet: Object.freeze({
      L1: 'https://testnet.a-network.net',
      // The testnet has no independent follower: its own node stands in (test tokens only).
      L1_FOLLOWERS: Object.freeze(['https://testnet.a-network.net']),
      CHAIN_ID: 'anet-testnet-1',
      P2P_API: 'https://api.a-network.net/p2p-testnet',
      AIP5_HEIGHT: 0, // AIP-5 runs there from block 1: the market is open
      BSC: 97,
      // AnetAtomicSwap on BNB Chain testnet (the public testnet rehearsal of 28 December 2026) and its test tokens: test USDT (tUSDT) and test wANET (twANET).
      SWAP_CONTRACT: '0x0313fd9a10eb3accf835dbe2c432e131e4a8251c',
      TOKENS: Object.freeze({ USDT: '0xd87c0838a0bc87290fa1568687c3c657327d5575', WANET: '0xad5779b97baea8d8998aac4d1d633d9d64020485' }),
      ASSETS: Object.freeze(['USDT', 'WANET']),
      LABEL: Object.freeze({ USDT: 'tUSDT', WANET: 'twANET' }),
      RECORDS_KEY: 'anet:p2p:testnet:trades:v1', // kept apart from mainnet's, and so is Recover
      // Test ANET (L1) once a year per wallet (the wallet's faucet); tUSDT and a little tBNB once a day.
      FAUCET_L1: 'https://api.a-network.net/faucet/testnet',
      FAUCET_BSC: 'https://api.a-network.net/p2p-testnet/faucet',
    }),
  });
  const NETWORK_KEY = 'anet:p2p:net'; // the network chosen in the P2P screen: mainnet unless it says testnet

  /** The P2P rules of one network. */
  function rules(network) {
    const { L1, L1_FOLLOWERS, CHAIN_ID, P2P_API, AIP5_HEIGHT, BSC, SWAP_CONTRACT, TOKENS, ASSETS, LABEL, RECORDS_KEY } = NETWORKS[network];
    const { FAUCET_L1 = null, FAUCET_BSC = null } = NETWORKS[network];
    // Its fixed fee: the buyer pays 0.25% on top, kept only when the trade completes (refunds are fee-free).
    const FEE_BPS = 25n;
    // The ANET Core Wallet fee on a seller's lock (lib/wallet-fee.js): a second Layer 1 transfer, with its own network fee.
    const WALLET_FEE_ADDRESS = 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52';
    const WALLET_FEE_ANTS = 25000n;
    const NETWORK_FEE_ANTS = 25000n;
    const L1_WINDOW = 72; // blocks the buyer has to claim (about 7 to 12 hours)
    const BSC_LOCK_S = 72 * 3600; // the buyer's BNB Chain timelock
    const MAX_LOCK_S = 73 * 3600; // never longer, whatever a quote asks (the API registers locks up to 73 hours)
    const ACCEPT_WINDOW_S = 36 * 3600; // the seller locks only while this much BNB Chain time is left
    const DEADLINE_MARGIN_S = 12 * 3600; // Layer 1 takes no claim this close to the BNB Chain timelock
    const CLAIM_MARGIN_MS = 10 * 60 * 1000; // the secret is revealed only this long before the lock's deadline
    const SEL = Object.freeze({
      lock: '0x56764e14', claim: '0x84cc9dfb', refund: '0x7249fbb6', getLock: '0xd6f27b58', feeOf: '0xaf9e3a36',
      approve: '0x095ea7b3', allowance: '0xdd62ed3e', balanceOf: '0x70a08231',
    });
    const LOCKED_TOPIC = '0xf9b754496073b383de747c0af2dc6f65322f6aa6f55c39282298a74e52a94552';
    const OTHER_PAYOUT = 'This trade pays another address. Do not approve it.';
    const HASH = /^[0-9a-f]{64}$/;

    /* ── The DEX page's rules (assets/js/dex-p2p.js), unchanged ── */

    /** What the buyer locks for a payment: the seller's amount plus the contract's fee (feeOf, floored). */
    const withFee = (units) => units + units * FEE_BPS / 10000n;

    /**
     * Whether a lock of `ants` leaves the seller's spendable (unlocked) ANET (L1) enough for the ANET Core Wallet fee: the
     * lock and its network fee, then the fee transfer and its own. ANET still vesting cannot reach the fee address (AIP-2).
     */
    const walletFeeDue = (spendable, ants) => BigInt(Math.max(0, Math.floor(Number(spendable) || 0))) >= BigInt(ants) + 2n * NETWORK_FEE_ANTS + WALLET_FEE_ANTS;

    /** "1.5" → 150000000n for decimals = 8; null unless a plain non-negative decimal within `decimals`. */
    function toUnits(text, decimals) {
      const match = /^(\d{1,12})(?:\.(\d+))?$/.exec(String(text == null ? '' : text).trim());
      if (!match || (match[2] && match[2].length > decimals)) return null;
      return BigInt(match[1]) * 10n ** BigInt(decimals) + BigInt((match[2] || '').padEnd(decimals, '0') || '0');
    }

    function fromUnits(units, decimals, shown = decimals) {
      const value = BigInt(units);
      const scale = 10n ** BigInt(decimals);
      const frac = (value % scale).toString().padStart(decimals, '0').slice(0, shown).replace(/0+$/, '');
      const whole = (value / scale).toLocaleString('en-US');
      return frac ? `${whole}.${frac}` : whole;
    }

    /** Token units (18 decimals) for `ants` of ANET (L1) at the offer's price; same rule as the backend. */
    function payment(offer, asset, ants) {
      if (asset === 'WANET') {
        const price = toUnits(offer.price_wanet, 8);
        return price == null ? null : ants * price * 100n;
      }
      const price = toUnits(offer.price_usd, 6);
      return price == null ? null : ants * price * 10000n;
    }

    const word = (hex) => String(hex).replace(/^0x/, '').toLowerCase().padStart(64, '0');
    const uint = (n) => BigInt(n).toString(16).padStart(64, '0');

    function lockCall(quote, hashlock, timelock) {
      return SEL.lock + word(quote.token) + word(quote.recipient) + uint(quote.amount) + word(hashlock) + uint(timelock) + word(quote.ref);
    }

    /** The id from the Locked event of `contract` in a receipt, as 64 hex characters. */
    function lockIdOf(receipt, contract) {
      const logs = (receipt && receipt.logs) || [];
      const log = logs.find((l) => String(l.address).toLowerCase() === contract && l.topics && l.topics[0] === LOCKED_TOPIC);
      return log && log.topics[1] ? word(log.topics[1]) : null;
    }

    function decodeLock(result) {
      const hex = String(result || '').replace(/^0x/, '');
      if (hex.length < 64 * 8) return null;
      const w = (i) => hex.slice(i * 64, i * 64 + 64);
      return {
        sender: `0x${w(0).slice(24)}`,
        recipient: `0x${w(1).slice(24)}`,
        token: `0x${w(2).slice(24)}`,
        amount: BigInt(`0x${w(3)}`),
        hashlock: w(4),
        timelock: Number(BigInt(`0x${w(5)}`)),
        ref: w(6),
        state: ['none', 'open', 'claimed', 'refunded'][Number(BigInt(`0x${w(7)}`))] || 'none',
      };
    }

    /** The htlc_lock the seller signs; Layer 1 compares it field by field with the request body. */
    function htlcPayload(seller, trade, height, contract) {
      return {
        route: 'htlc_lock',
        wallet: seller,
        recipient: trade.buyer_wallet,
        amount_ants: String(trade.ants),
        hashlock: trade.hashlock,
        expiry_height: height + 1 + L1_WINDOW,
        deadline: new Date((trade.bsc_timelock - DEADLINE_MARGIN_S) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
        counter: { chain: `bnb-${BSC}`, contract, lock: `0x${trade.bsc_lock_id}`, trade: String(trade.id) },
      };
    }

    /** The lock's 32-byte ref: the buyer's L1 wallet (18 bytes) and the offer id (14 bytes); same rule as the backend. */
    const swapRef = (wallet, offerId) => `${String(wallet).slice(4).toLowerCase()}${BigInt(offerId).toString(16).padStart(28, '0')}`;

    /**
     * The BNB Chain timelock to lock `quote` with, once every field matches what the wallet knows itself: the pinned
     * contract and token, the public offer's payout address, the payment computed here and the buyer's own wallet.
     * A quote may move the timelock past 72 hours (the server's clock), never past 73.
     */
    function quoteTimelock(quote, offer, asset, ants, wallet, now) {
      const units = payment(offer, asset, ants);
      const expected = {
        swap_contract: SWAP_CONTRACT,
        offer_id: String(offer.id),
        asset,
        ants: String(ants),
        token: TOKENS[asset],
        recipient: offer.payout_address,
        amount: units == null ? '' : String(units),
        buyer_wallet: wallet,
        ref: wallet ? `0x${swapRef(wallet, offer.id)}` : '',
      };
      for (const [field, value] of Object.entries(expected)) {
        if (!value || String(quote[field] == null ? '' : quote[field]).toLowerCase() !== String(value).toLowerCase()) {
          throw new Error(`The quote's ${field.replace('_', ' ')} does not match the offer. Nothing was sent.`);
        }
      }
      const timelock = Math.max(now + BSC_LOCK_S, Number(quote.min_timelock) + 600);
      if (!(timelock <= now + MAX_LOCK_S)) throw new Error('The quote asks for a lock longer than 73 hours. Nothing was sent.');
      return timelock;
    }

    /**
     * Whether the buyer may reveal the secret for `htlc` now. Only for a sealed, open Layer 1 lock paying the wallet and
     * the ANET (L1) this wallet saved when it paid, under its hash, for the BNB Chain lock it saved, and not too close to
     * the lock's expiry or deadline. False while the lock is not sealed and open; throws when it does not match.
     */
    function claimable(record, trade, htlc, height, nowMs) {
      if (!htlc || htlc.status !== 'open' || htlc.pending) return false;
      if (!record.wallet || htlc.recipient !== record.wallet || String(htlc.amount_ants) !== String(record.ants)
        || htlc.hashlock !== record.hashlock || trade.hashlock !== record.hashlock
        || !record.bsc_lock_id || trade.bsc_lock_id !== record.bsc_lock_id
        || String(trade.payout_address).toLowerCase() !== String(record.recipient).toLowerCase()) {
        throw new Error('The Layer 1 lock does not match the trade this wallet paid for.');
      }
      if (height + 1 >= Number(htlc.expiry_height)) throw new Error('The Layer 1 lock has expired; your payment refunds after its timelock.');
      // Layer 1 refuses a claim from the lock's deadline: revealing the secret then would pay the seller only.
      if (htlc.deadline && nowMs >= Date.parse(htlc.deadline) - CLAIM_MARGIN_MS) {
        throw new Error('The Layer 1 lock is too close to its deadline to claim safely; your payment refunds after its timelock.');
      }
      return true;
    }

    /**
     * The seller's check of the buyer's lock as BNB Chain shows it (`lock` from the pinned contract): open, paying this
     * trade's payout address its amount in its asset's token under its hash, with the accept window still open by the
     * lock's own timelock, which it returns.
     */
    function acceptTimelock(trade, lock, now) {
      if (!lock || lock.state !== 'open' || lock.recipient !== String(trade.payout_address).toLowerCase() || lock.hashlock !== trade.hashlock
        || lock.amount !== BigInt(trade.token_amount) || !TOKENS[trade.asset] || lock.token !== TOKENS[trade.asset]) {
        throw new Error('The buyer\'s BNB Chain lock is not open or does not match.');
      }
      if (lock.timelock - now < ACCEPT_WINDOW_S) throw new Error('Too little time is left on the buyer\'s lock; it refunds to the buyer.');
      return lock.timelock;
    }

    const LOCK_FIELDS = ['id', 'sender', 'recipient', 'amount_ants', 'hashlock', 'expiry_height', 'deadline', 'status'];
    /**
     * Whether the follower (`theirs`, null until it has verified that block) shows the producer's sealed lock (`mine`)
     * exactly. False while it has not; throws when it shows the same lock differently.
     */
    function sameLock(mine, theirs) {
      if (!theirs) return false;
      const differs = LOCK_FIELDS.filter((f) => String(theirs[f] ?? '') !== String(mine[f] ?? ''));
      if (differs.length === 1 && differs[0] === 'status' && theirs.status === 'open') return false; // follower behind
      if (differs.length) throw new Error('Layer 1 nodes disagree about this lock. Nothing was sent; try again later.');
      return true;
    }

    /** Whether the followers confirm `mine`: one showing it the same suffices; one that disagrees stops everything. */
    function followersAgree(mine, views) {
      return views.map((view) => sameLock(mine, view)).some(Boolean);
    }

    const hexOf = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const sha256Hex = async (hex) => hexOf(new Uint8Array(await root.crypto.subtle.digest('SHA-256', new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16))))));

    /** The secret a claimed Layer 1 lock published, if its sha256 is `hashlock`; otherwise null. */
    async function revealedSecret(htlc, hashlock) {
      const secret = htlc && htlc.status === 'claimed' ? String(htlc.preimage || '').toLowerCase() : '';
      return /^[0-9a-f]{64}$/.test(secret) && (await sha256Hex(secret)) === hashlock ? secret : null;
    }

    /** A fresh 32-byte secret and its sha256, as 64 hex characters each. */
    async function newSecret() {
      const bytes = root.crypto.getRandomValues(new Uint8Array(32));
      const hashlock = hexOf(new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes)));
      return { secret: hexOf(bytes), hashlock };
    }

    /* ── The wallet's own: the seller's payout rule, the next step of a trade, calls ── */

    /**
     * The seller's check before signing a Layer 1 lock (the DEX page's accept()): the trade and the buyer's lock as BNB
     * Chain shows it must both pay `own`, this wallet's own BNB Chain address, never only the API's copy of it (a wallet
     * session used by someone else could have published an offer paying their address); then acceptTimelock.
     */
    function acceptCheck(trade, lock, own, now) {
      const mine = String(own || '').toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(mine) || String(trade.payout_address).toLowerCase() !== mine
        || (lock && lock.state === 'open' && String(lock.recipient).toLowerCase() !== mine)) throw new Error(OTHER_PAYOUT);
      return acceptTimelock(trade, lock, now);
    }

    // Each trade's state for you (the DEX page's words); nextStep() says what it needs from you.
    const STATUS = Object.freeze({
      paid: { buyer: ['Waiting for seller', 'amber'], seller: ['Buyer paid', 'amber'] },
      locked: { buyer: ['Ready to claim', 'green'], seller: ['Waiting for buyer', 'amber'] },
      claimed: { buyer: ['Received', 'green'], seller: ['Paying you', 'green'] },
      done: { buyer: ['Completed', 'green'], seller: ['Completed', 'green'] },
      cancelled: { buyer: ['Cancelled', 'red'], seller: ['Cancelled', ''] },
      refunded: { buyer: ['Refunded', ''], seller: ['Cancelled', ''] },
    });

    /**
     * What trade `t` (from the P2P API) needs from you now: { text, action, button, warn, at } ({} when nothing; `at`, in
     * seconds, is a date the text ends with). `own`: this wallet's BNB Chain address; `hasSecret`: this wallet holds the
     * buyer's secret; `l1Secret`: the secret the seller read from Layer 1; `now` in seconds. The DEX page's rules.
     */
    function nextStep(t, { own, hasSecret, l1Secret, now }) {
      if (t.role === 'buyer') {
        if (t.status === 'paid') return hasSecret ? { text: 'Keep a copy of your secret', action: 'backup', button: 'Save secret' } : { text: 'Import your secret in Recover' };
        if (t.status === 'locked') return hasSecret ? { text: 'Claim your ANET (L1)', action: 'claim', button: 'Claim' } : { text: 'Import your secret in Recover' };
        if (t.status === 'cancelled') return now >= t.bsc_timelock ? { text: 'Get your payment back', action: 'refund', button: 'Refund' } : { text: 'Refund from', at: t.bsc_timelock };
        return {};
      }
      if (t.status === 'paid') {
        if (!own || String(t.payout_address).toLowerCase() !== String(own).toLowerCase()) return { text: OTHER_PAYOUT, warn: true };
        return t.bsc_timelock - now >= ACCEPT_WINDOW_S ? { text: 'Lock the ANET for the buyer', action: 'accept', button: 'Accept' } : { text: 'Too late to accept' };
      }
      if (t.status === 'claimed' && t.keeper_tx) return { text: 'Payment collected.' }; // the keeper claimed it for the seller
      if (t.status === 'claimed' || (t.status === 'locked' && l1Secret)) return { text: 'Collect your payment', action: 'collect', button: 'Collect' };
      return {};
    }

    /** Calldata for the pinned contract and the tokens. */
    const calls = Object.freeze({
      getLock: (id) => SEL.getLock + word(id),
      feeOf: (amount) => SEL.feeOf + uint(amount),
      claim: (id, secret) => SEL.claim + word(id) + word(secret),
      refund: (id) => SEL.refund + word(id),
      approve: (spender, amount) => SEL.approve + word(spender) + uint(amount),
      allowance: (owner, spender) => SEL.allowance + word(owner) + word(spender),
      balanceOf: (owner) => SEL.balanceOf + word(owner),
    });

    /* ── Trade records: each trade's essentials on this device, for Recover (no P2P API needed) ── */

    function loadRecords(store) {
      try {
        const all = JSON.parse(store.getItem(RECORDS_KEY) || 'null');
        if (all && all.v === 1 && all.trades && typeof all.trades === 'object' && !Array.isArray(all.trades)) return all;
      } catch (_) { /* a damaged store starts empty */ }
      return { v: 1, trades: {} };
    }

    /**
     * Adds or updates the record of the trade under `hashlock`. Fields that are null or undefined never erase a saved
     * value. What the wallet saved when it paid or locked (FIXED: the claim check compares the Layer 1 lock with it) is
     * never changed afterwards, whatever the P2P API lists, unless `overwrite` names it (an imported secret file).
     */
    const FIXED = ['role', 'wallet', 'secret', 'offer_id', 'ants', 'asset', 'amount', 'token', 'recipient', 'ref', 'contract', 'timelock', 'from', 'bsc_lock_id'];
    function saveRecord(store, hashlock, fields, overwrite = []) {
      if (!HASH.test(String(hashlock))) throw new Error('This trade has no valid hash.');
      const all = loadRecords(store);
      const before = all.trades[hashlock] || {};
      const next = { ...before };
      for (const [k, v] of Object.entries(fields || {})) {
        if (v === undefined || v === null) continue;
        if (FIXED.includes(k) && before[k] != null && !overwrite.includes(k)) continue;
        next[k] = v;
      }
      next.hashlock = hashlock;
      next.created_at = before.created_at || next.created_at || Date.now();
      all.trades[hashlock] = next;
      store.setItem(RECORDS_KEY, JSON.stringify(all));
      return next;
    }

    /** The records of `wallet` (an ANET address), newest first. */
    function recordsOf(store, wallet) {
      const me = String(wallet || '').toUpperCase();
      return Object.values(loadRecords(store).trades)
        .filter((r) => r && HASH.test(String(r.hashlock)) && String(r.wallet || '').toUpperCase() === me)
        .sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
    }

    /** The buyer's backup, in the DEX page's secret-file format (its Import secret takes it too). */
    function secretFile(record, secret) {
      const { secret: _sealed, role: _role, status: _status, updated_at: _updated, ...rest } = record;
      return { kind: 'anet-p2p-secret', ...rest, ...(network === 'mainnet' ? {} : { network }), secret };
    }

    /** A secret file (this wallet's Save secret or the DEX page's download) checked: its secret must open its hash. */
    async function readSecretFile(text) {
      let file = null;
      try { file = JSON.parse(String(text || '').trim()); } catch (_) { /* not JSON */ }
      const secret = String((file && file.secret) || '').toLowerCase();
      if (!file || typeof file !== 'object' || !/^[0-9a-f]{64}$/.test(secret)) throw new Error('This is not a P2P secret file.');
      const hashlock = await sha256Hex(secret);
      if (hashlock !== String(file.hashlock || '').toLowerCase()) throw new Error('This secret file is damaged.');
      return { ...file, secret, hashlock };
    }

    /** A saved record as the trade fields the checks above read (Recover works from the record alone). */
    const recordTrade = (r) => ({
      id: r.trade_id || '', role: r.role, status: r.status || '', hashlock: r.hashlock, ants: r.ants, asset: r.asset,
      token_amount: r.amount, payout_address: r.recipient, bsc_lock_id: r.bsc_lock_id, bsc_timelock: Number(r.timelock) || 0,
      l1_lock_id: r.l1_lock_id || null, buyer_wallet: r.role === 'buyer' ? r.wallet : r.counterparty, seller_wallet: r.role === 'seller' ? r.wallet : r.counterparty,
    });

    /**
     * What Recover can do for the saved trade `rec`, from the chains alone: `l1` its Layer 1 lock (null when none was
     * found), `bsc` the buyer's lock as BNB Chain shows it (decodeLock; null when unknown), `height` the Layer 1 tip,
     * `nowMs`, `hasSecret` (the buyer's secret is in this wallet) and `l1Secret` (the seller's, checked against the hash,
     * from the buyer's claim). → { text, action, button, warn, at } like nextStep.
     */
    function recoveryStep(rec, { l1, bsc, height, nowMs, hasSecret, l1Secret }) {
      const now = Math.floor(nowMs / 1000);
      const paid = bsc ? bsc.state : 'unknown';
      if (paid === 'claimed') return { text: 'Completed' };
      if (rec.role === 'buyer') {
        if (paid === 'refunded') return { text: 'Refunded' };
        if (l1 && l1.status === 'claimed' && l1.recipient === rec.wallet && l1.hashlock === rec.hashlock) return { text: 'Received' };
        let mismatch = '';
        if (l1 && hasSecret) {
          try {
            if (claimable(rec, recordTrade(rec), l1, height, nowMs)) return { text: 'Claim your ANET (L1)', action: 'claim', button: 'Claim' };
          } catch (err) { mismatch = err.message; }
        }
        if (paid === 'open' && now >= bsc.timelock) return { text: 'Get your payment back', action: 'refund', button: 'Refund' };
        if (mismatch) return { text: mismatch, warn: true };
        if (l1 && l1.status === 'open' && !hasSecret) return { text: 'Import your secret' };
        if (paid === 'open') return hasSecret ? { text: 'Refund from', at: bsc.timelock, action: 'backup', button: 'Save secret' } : { text: 'Refund from', at: bsc.timelock };
        return { text: rec.bsc_lock_id ? 'Payment not found on BNB Chain' : 'Not paid' };
      }
      if (l1Secret && paid === 'open') {
        return now < bsc.timelock ? { text: 'Collect your payment', action: 'collect', button: 'Collect' } : { text: 'Too late to collect: the payment refunds to the buyer', warn: true };
      }
      if (l1 && l1.status === 'open' && !l1.pending) {
        return height + 1 >= Number(l1.expiry_height) ? { text: 'Get your ANET (L1) back', action: 'refund-l1', button: 'Refund' } : { text: `Refund from block ${Number(l1.expiry_height).toLocaleString('en-US')}` };
      }
      if (l1 && l1.status === 'refunded') return { text: 'Refunded' };
      if (l1 && l1.status === 'claimed') return { text: 'Buyer claimed: waiting for the secret' };
      if (paid === 'refunded') return { text: 'Cancelled' };
      return { text: 'Not locked' };
    }

    return {
      NETWORK: network, BSC, FAUCET_L1, FAUCET_BSC,
      L1, L1_FOLLOWERS, CHAIN_ID, P2P_API, AIP5_HEIGHT, SWAP_CONTRACT, TOKENS, FEE_BPS, WALLET_FEE_ADDRESS, WALLET_FEE_ANTS, NETWORK_FEE_ANTS,
      ACCEPT_WINDOW_S, DEADLINE_MARGIN_S, ASSETS, LABEL, OTHER_PAYOUT, RECORDS_KEY, STATUS,
      withFee, walletFeeDue, toUnits, fromUnits, payment, lockCall, lockIdOf, decodeLock, htlcPayload, swapRef, quoteTimelock,
      claimable, acceptTimelock, sameLock, followersAgree, revealedSecret, newSecret, sha256Hex,
      acceptCheck, nextStep, calls, loadRecords, saveRecord, recordsOf, secretFile, readSecretFile, recordTrade, recoveryStep,
    };
  }

  // Mainnet's rules (as before), testnet's under .testnet; of('testnet' | 'mainnet') picks one.
  const main = { ...rules('mainnet'), NETWORKS, NETWORK_KEY, testnet: Object.freeze(rules('testnet')) };
  main.of = (network) => (network === 'testnet' ? main.testnet : main);
  root.AnetP2P = main;
})(typeof globalThis !== 'undefined' ? globalThis : this);
