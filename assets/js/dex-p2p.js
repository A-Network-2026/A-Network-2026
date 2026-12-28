/*
 * P2P tab of the DEX: mined ANET (L1) for USDT or wANET (BNB Chain), settled as an atomic swap.
 *   1. The buyer locks the payment in AnetAtomicSwap on BNB Chain under sha256(secret), for the seller's
 *      linked EVM wallet. The secret stays in this browser (and in the backup file the buyer saves).
 *   2. The seller locks the ANET (L1) for the buyer under the same hash (AIP-5 htlc_lock, signed in ANET Core Wallet:
 *      the A Network app signs no trades, White Paper 6.1). When the seller's spendable ANET (L1) covers it, the
 *      ANET Core Wallet fee follows the accepted lock: 25,000 ANTS to A Network's wallet-fee address.
 *   3. The buyer's page claims the ANET (L1) with the secret, which publishes it on Layer 1.
 *   4. The seller is paid on BNB Chain with that secret: the keeper sends it, or the seller from here.
 * Each side gets its funds back after its lock's timeout. Offers and trade references come from
 * api.a-network.net/p2p; every transfer is on-chain. The page never trusts that data with funds: it pays
 * only into the pinned contract and tokens, checks each quote against the public offer and its own price
 * rule, reads the seller's side of a lock from BNB Chain, and reveals the secret only for the Layer 1 lock
 * that pays the wallet and amount it saved when it paid. Uses dex.js: state, anetSignAction, anetSignTransfer, apiFetch,
 * toast, continueWithAnetwork, ensureAnetSigner.
 */
(function (root) {
  'use strict';

  const L1 = 'https://explorer.a-network.net';
  // An independent ANET Core follower: the buyer reveals the secret only for a lock it also shows sealed.
  // Independent followers, each verifying every block itself: A Network's external follower on Fly.io, then its standby on Render.
  const L1_FOLLOWERS = Object.freeze(['https://follower.a-network.net', 'https://anet-private-mainnet.onrender.com']);
  const P2P_API = 'https://api.a-network.net/p2p';
  const AIP5_HEIGHT = 60000;
  const ETA_WINDOW = 1000; // blocks whose average block time dates the opening (about 3 days)
  // AnetAtomicSwap, verified on BscScan; the page never pays into another contract, whatever the API says.
  const SWAP_CONTRACT = '0x674b4843193178e9b449aebdddd86b43eab763a5';
  // The only tokens it takes (its allowedTokens(), fixed at deployment), by P2P asset.
  const TOKENS = Object.freeze({
    USDT: '0x55d398326f99059ff775485246999027b3197955',
    USDC: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
    WANET: '0x791055a7d52aa392eae8de04250497f33807e46a',
  });
  // Its fixed fee: the buyer pays 0.25% on top, kept only when the trade completes (refunds are fee-free).
  const FEE_BPS = 25n;
  // The ANET Core Wallet fee on a seller's lock (same address and amount as anet-extension/lib/wallet-fee.js). It is a
  // second Layer 1 transfer, so it pays the fixed network fee too.
  const WALLET_FEE_ADDRESS = 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52';
  const WALLET_FEE_ANTS = 25000n;
  const NETWORK_FEE_ANTS = 25000n;
  const L1_WINDOW = 72; // blocks the buyer has to claim (about 7 to 12 hours)
  const BSC_LOCK_S = 72 * 3600; // the buyer's BNB Chain timelock
  const MAX_LOCK_S = 73 * 3600; // never longer, whatever a quote asks (the API registers locks up to 73 hours)
  const ACCEPT_WINDOW_S = 36 * 3600; // the seller locks only while this much BNB Chain time is left
  const DEADLINE_MARGIN_S = 12 * 3600; // Layer 1 takes no claim this close to the BNB Chain timelock
  const CLAIM_MARGIN_MS = 10 * 60 * 1000; // the secret is revealed only this long before the lock's deadline
  // Offered for new trades: USDC, which the contract also takes, is upgradeable by its issuer (final security review M3).
  const ASSETS = ['USDT', 'WANET'];
  const LABEL = { USDT: 'USDT', USDC: 'USDC', WANET: 'wANET (BNB Chain)' };
  const ASSET_ICON = { USDT: 'assets/img/tokens/usdt.png', USDC: 'assets/img/tokens/usdc.png', WANET: 'assets/img/tokens/anet.png' };
  const assetChipHtml = (a) => {
    const src = ASSET_ICON[a];
    if (!src) return esc(LABEL[a] || a);
    return `<span class="dex-tok-chip"><span class="tm-logo" style="width:16px;height:16px"><img src="${src}" width="16" height="16" alt=""><img class="tm-chain-badge" src="assets/img/chains/bnb.png" width="9" height="9" alt="BNB Chain"></span><span>${esc(LABEL[a] || a)}</span></span>`;
  };
  const SEL = {
    lock: '0x56764e14', claim: '0x84cc9dfb', refund: '0x7249fbb6', getLock: '0xd6f27b58', feeOf: '0xaf9e3a36',
    approve: '0x095ea7b3', allowance: '0xdd62ed3e', balanceOf: '0x70a08231',
  };
  const LOCKED_TOPIC = '0xf9b754496073b383de747c0af2dc6f65322f6aa6f55c39282298a74e52a94552';
  const SECRETS_KEY = 'anet:p2p:secrets';
  const PAGE = 50;

  /* ── Pure helpers (also used by tests/frontend/dex-p2p.test.mjs) ── */

  /**
   * When Layer 1 should seal block `target`: the blocks left after `tip` times the average block time from
   * `past` to `tip` (sealed blocks as { height, ms }, ms from their epoch_end), counted from `nowMs`. Only an
   * estimate, since blocks come when there is work. Null once `target` is reached or when the sample is bad.
   */
  function blockEta(target, tip, past, nowMs) {
    const blocks = target - tip.height;
    const msPerBlock = (tip.ms - past.ms) / (tip.height - past.height);
    if (!(blocks > 0) || !(tip.height > past.height) || !(msPerBlock > 0) || !Number.isFinite(msPerBlock) || !Number.isFinite(nowMs)) return null;
    return { blocks, msPerBlock, at: nowMs + blocks * msPerBlock };
  }

  /** What the buyer locks for a payment: the seller's amount plus the contract's fee (feeOf, floored). */
  const withFee = (units) => units + units * FEE_BPS / 10000n;

  /**
   * Whether a lock of `ants` leaves the seller's spendable (unlocked) ANET (L1) enough for the ANET Core Wallet fee: the
   * lock and its network fee, then the fee transfer and its own. A lock spends unlocked coins first, and ANET still
   * vesting cannot reach the fee address (it has no 1,000 sessions, AIP-2), so a lock of vesting coins pays only the
   * network fee.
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
      counter: { chain: 'bnb-56', contract, lock: `0x${trade.bsc_lock_id}`, trade: String(trade.id) },
    };
  }

  /** The lock's 32-byte ref: the buyer's L1 wallet (18 bytes) and the offer id (14 bytes); same rule as the backend. */
  const swapRef = (wallet, offerId) => `${String(wallet).slice(4).toLowerCase()}${BigInt(offerId).toString(16).padStart(28, '0')}`;

  /**
   * The BNB Chain timelock to lock `quote` with, once every field matches what this page knows itself: the
   * pinned contract and token, the public offer's payout address, the payment computed here and the
   * buyer's own wallet. A quote may move the timelock past 72 hours (the server's clock), never past 73.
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
   * Whether the buyer may reveal the secret for `htlc` now. Only for a sealed, open Layer 1 lock paying the
   * wallet and the ANET (L1) this browser saved when it paid, under its hash, for the BNB Chain lock it
   * saved, and not too close to the lock's expiry or deadline. False while the lock is not sealed and open;
   * throws when it does not match.
   */
  function claimable(record, trade, htlc, height, nowMs) {
    if (!htlc || htlc.status !== 'open' || htlc.pending) return false;
    if (!record.wallet || htlc.recipient !== record.wallet || String(htlc.amount_ants) !== String(record.ants)
      || htlc.hashlock !== record.hashlock || trade.hashlock !== record.hashlock
      || !record.bsc_lock_id || trade.bsc_lock_id !== record.bsc_lock_id
      || String(trade.payout_address).toLowerCase() !== String(record.recipient).toLowerCase()) {
      throw new Error('The Layer 1 lock does not match the trade this browser paid for.');
    }
    if (height + 1 >= Number(htlc.expiry_height)) throw new Error('The Layer 1 lock has expired; your payment refunds after its timelock.');
    // Layer 1 refuses a claim from the lock's deadline: revealing the secret then would pay the seller only.
    if (htlc.deadline && nowMs >= Date.parse(htlc.deadline) - CLAIM_MARGIN_MS) {
      throw new Error('The Layer 1 lock is too close to its deadline to claim safely; your payment refunds after its timelock.');
    }
    return true;
  }

  /**
   * The seller's check of the buyer's lock as BNB Chain shows it (`lock` from the pinned contract): open,
   * paying this trade's payout address its amount in its asset's token under its hash, with the accept
   * window still open by the lock's own timelock, which it returns.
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
   * Whether the follower (`theirs`, null until it has verified that block) shows the producer's sealed lock
   * (`mine`) exactly. False while it has not; throws when it shows the same lock differently.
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

  root.AnetP2P = {
    SWAP_CONTRACT, TOKENS, WALLET_FEE_ADDRESS, toUnits, fromUnits, payment, withFee, walletFeeDue, lockCall, lockIdOf, decodeLock,
    htlcPayload, swapRef, quoteTimelock, claimable, sameLock, followersAgree, acceptTimelock, revealedSecret, blockEta, open: () => {},
  };

  const doc = root.document;
  if (!doc || !doc.getElementById('p2p-mount')) return;

  /* ── Page ── */

  const $ = (id) => doc.getElementById(id);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const short = (a) => (a && a.length > 14 ? `${a.slice(0, 8)}…${a.slice(-4)}` : a || '');
  const nowS = () => Math.floor(Date.now() / 1000);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const anet = (ants, shown = 8) => fromUnits(ants, 8, shown);
  const notify = (m, t, d) => { if (typeof toast === 'function') toast(m, t, d); };
  const auth = () => root.AnetAuth && root.AnetAuth.session();
  const when = (s) => new Date(s * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const tip = (id, label) => `<button type="button" class="tip-btn" aria-label="${esc(label)}" aria-expanded="false" aria-controls="${id}"></button>`;

  const ui = {
    mounted: false, offers: [], trading: null, height: 0, price: null, me: null, trades: [],
    wallets: [], walletsTotal: 0, buying: null, busy: false, tried: new Set(), timer: null,
    eta: null, etaLoad: null, // the estimated opening date (blockEta), read once per page
    l1Secrets: {}, // seller: trade id → the secret its Layer 1 lock published, before the API shows the claim
  };

  function setStatus(id, text, kind) {
    const el = $(id);
    if (!el) return;
    el.className = `swap-status${text ? ` show ${kind || 'loading'}` : ''}`;
    el.textContent = text || '';
  }

  async function l1Get(path, base = L1) {
    const res = await fetch(base + path, { headers: { accept: 'application/json' } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Layer 1 is not answering. Try again in a minute.');
    return res.json();
  }

  function api(path, body) {
    if (!auth()) throw new Error('Continue with A Network first.');
    return root.AnetAuth.api(`/p2p${path}`, body ? { body } : undefined);
  }

  // A payment registers once its BNB Chain block is final (usually seconds); until then the API answers lock_not_final.
  const FINALITY_TRIES = 40, FINALITY_WAIT_MS = 3000;
  async function registerTrade(body) {
    for (let i = 1; ; i++) {
      try {
        return await api('/trades', body);
      } catch (err) {
        const transient = err && err.body && (err.body.error === 'lock_not_final' || err.body.error === 'bnb_chain_inconsistent');
        if (!transient || i >= FINALITY_TRIES) throw err;
        setStatus('p2p-buy-status', 'Waiting for BNB Chain to finalize your payment…');
        await new Promise((resolve) => setTimeout(resolve, FINALITY_WAIT_MS));
      }
    }
  }

  const live = () => Boolean(ui.trading && ui.trading.open && !ui.trading.suspended)
    && String(ui.trading.swap_contract).toLowerCase() === SWAP_CONTRACT && ui.height + 1 >= AIP5_HEIGHT;

  /* ── Secrets: kept in this browser until the claim ── */

  function secrets() {
    try { return JSON.parse(localStorage.getItem(SECRETS_KEY) || '{}') || {}; } catch (_) { return {}; }
  }
  function saveSecret(hashlock, fields) {
    const all = secrets();
    all[hashlock] = { ...(all[hashlock] || {}), ...fields, hashlock };
    localStorage.setItem(SECRETS_KEY, JSON.stringify(all));
  }
  async function newSecret() {
    const bytes = root.crypto.getRandomValues(new Uint8Array(32));
    const hashlock = hexOf(new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes)));
    return { secret: hexOf(bytes), hashlock };
  }
  function downloadSecret(hashlock) {
    const record = secrets()[hashlock];
    if (!record) return;
    const blob = new Blob([JSON.stringify({ kind: 'anet-p2p-secret', ...record }, null, 2)], { type: 'application/json' });
    const a = doc.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `anet-p2p-secret-${hashlock.slice(0, 8)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function importSecret(file) {
    const record = JSON.parse(await file.text());
    const secret = String((record && record.secret) || '');
    if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error('This is not a P2P secret file.');
    const bytes = new Uint8Array(secret.match(/../g).map((h) => parseInt(h, 16)));
    const hashlock = hexOf(new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes)));
    if (hashlock !== record.hashlock) throw new Error('This secret file is damaged.');
    saveSecret(hashlock, record);
  }

  /* ── BNB Chain (the buyer's wallet: ANET Core Wallet or another browser wallet, see evm-wallets.js) ── */

  const rpc = (method, params) => root.AnetRpc.call(56, method, params);

  const evmProvider = () => (root.AnetEvmWallets ? root.AnetEvmWallets.provider() : root.ethereum) || null;

  async function evmConnect() {
    const eth = evmProvider();
    if (!eth) throw new Error('Connect ANET Core Wallet (or another BNB Chain wallet) to use BNB Chain.');
    const [from] = await eth.request({ method: 'eth_requestAccounts' });
    if ((await eth.request({ method: 'eth_chainId' })) !== '0x38') {
      await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x38' }] });
    }
    return String(from).toLowerCase();
  }

  async function sendTx(from, to, data) {
    await rpc('eth_call', [{ from, to, data }, 'latest']); // refuses a transaction that would revert
    const hash = await evmProvider().request({ method: 'eth_sendTransaction', params: [{ from, to, data }] });
    for (let i = 0; i < 100; i++) {
      const receipt = await rpc('eth_getTransactionReceipt', [hash]).catch(() => null);
      if (receipt) {
        if (receipt.status !== '0x1') throw new Error('The transaction failed on BNB Chain.');
        return receipt;
      }
      await sleep(3000);
    }
    throw new Error('BNB Chain has not confirmed the transaction yet. Check your wallet, then refresh.');
  }

  async function getLock(id) {
    return decodeLock(await rpc('eth_call', [{ to: SWAP_CONTRACT, data: SEL.getLock + word(id) }, 'latest']));
  }

  /* ── Layout ── */

  function mount() {
    ui.mounted = true;
    $('p2p-mount').innerHTML = `
      <div class="token-studio-heading">
        <div>
          <h2>P2P ${tip('tip-p2p', 'About P2P')}</h2>
          <p>Mined ANET (L1) for USDT or wANET (BNB Chain). <a href="guide/#p2p">Guide</a></p>
        </div>
        <div class="p2p-open">
          <span class="pill amber" id="p2p-state">Not open yet</span>
          <span class="stat-sub" id="p2p-eta" hidden><span id="p2p-eta-date"></span> ${tip('tip-p2p-eta', 'About the estimated date')}</span>
        </div>
      </div>
      <div class="stat-grid p2p-stats">
        <div class="stat"><div class="stat-lbl">Reference price ${tip('tip-p2p-price', 'About the reference price')}</div><div class="stat-val" id="p2p-ref">—</div><div class="stat-sub">wANET (BNB Chain)</div></div>
        <div class="stat"><div class="stat-lbl">Miners at 1,000 sessions</div><div class="stat-val" id="p2p-eligible">—</div><div class="stat-sub">Can buy vesting ANET (L1)</div></div>
        <div class="stat"><div class="stat-lbl">Open offers</div><div class="stat-val" id="p2p-count">—</div></div>
        <div class="stat"><div class="stat-lbl">Layer 1 block</div><div class="stat-val" id="p2p-height">—</div><div class="stat-sub">AIP-5 at 60,000</div></div>
      </div>

      <section class="card" aria-labelledby="p2p-offers-title">
        <div class="card-header">
          <h2 class="card-title" id="p2p-offers-title">Offers</h2>
          <button class="btn btn-ghost btn-sm" type="button" id="p2p-refresh" title="Refresh" aria-label="Refresh offers">↻</button>
        </div>
        <div class="markets-table-wrap">
          <table class="markets-table" aria-label="P2P offers">
            <thead><tr><th>Seller</th><th>ANET (L1)</th><th>Price</th><th>Pay with</th><th></th></tr></thead>
            <tbody id="p2p-offers"><tr><td colspan="5" class="table-empty">Loading offers…</td></tr></tbody>
          </table>
        </div>
        <form class="card-body token-form" id="p2p-buy" hidden>
          <div class="card-header p2p-buy-head"><h3 class="card-title" id="p2p-buy-title">Buy ANET (L1)</h3><button class="btn btn-ghost btn-sm" type="button" id="p2p-buy-close">Close</button></div>
          <div class="token-form-row">
            <label class="form-group"><span class="form-label">ANET (L1)</span><input class="form-input" id="p2p-buy-amount" inputmode="decimal" autocomplete="off" required></label>
            <label class="form-group"><span class="form-label">Pay with</span><select class="form-input" id="p2p-buy-asset"></select></label>
          </div>
          <p class="token-form-note"><span id="p2p-buy-total">—</span> ${tip('tip-p2p-fee', 'About the P2P fee')}</p>
          <div class="swap-status" id="p2p-buy-status" role="status" aria-live="polite"></div>
          <button class="btn btn-primary btn-full" type="submit" id="p2p-buy-btn">Lock payment</button>
          <p class="token-form-note">Atomic swap ${tip('tip-p2p-swap', 'How the swap settles')}</p>
        </form>
      </section>

      <div class="token-studio-grid">
        <section class="card" aria-labelledby="p2p-sell-title">
          <div class="card-header"><h2 class="card-title" id="p2p-sell-title">Sell ANET (L1) ${tip('tip-p2p-sell', 'About selling')}</h2></div>
          <form class="card-body token-form" id="p2p-sell">
            <p class="token-form-note" id="p2p-sell-note">Continue with A Network to sell.</p>
            <div class="token-form-row">
              <label class="form-group"><span class="form-label">ANET (L1)</span><input class="form-input" id="p2p-sell-amount" inputmode="decimal" autocomplete="off" required></label>
              <label class="form-group"><span class="form-label">Minimum per trade</span><input class="form-input" id="p2p-sell-min" inputmode="decimal" autocomplete="off" placeholder="1"></label>
            </div>
            <div class="token-form-row">
              <label class="form-group"><span class="form-label">USD per ANET</span><input class="form-input" id="p2p-sell-usd" inputmode="decimal" autocomplete="off"></label>
              <label class="form-group"><span class="form-label">wANET per ANET</span><input class="form-input" id="p2p-sell-wanet" inputmode="decimal" autocomplete="off" value="1"></label>
            </div>
            <div class="p2p-assets" role="group" aria-label="Accepted payment">
              ${ASSETS.map((a) => `<label class="token-mintable-option"><input type="checkbox" name="p2p-asset" value="${a}" checked>${assetChipHtml(a)}</label>`).join('')}
            </div>
            <label class="form-group"><span class="form-label">Receive on (BNB Chain)</span><select class="form-input" id="p2p-sell-payout"><option value="">Link an EVM wallet first</option></select></label>
            <div class="swap-status" id="p2p-sell-status" role="status" aria-live="polite"></div>
            <button class="btn btn-primary btn-full" type="submit" id="p2p-sell-btn">Post offer</button>
            <button class="btn btn-outline btn-full" type="button" id="p2p-sell-close" hidden>Close my offer</button>
          </form>
        </section>

        <section class="card" aria-labelledby="p2p-trades-title">
          <div class="card-header">
            <h2 class="card-title" id="p2p-trades-title">My trades</h2>
            <label class="btn btn-ghost btn-sm p2p-import">Import secret<input type="file" id="p2p-import" accept="application/json" hidden></label>
          </div>
          <div class="card-body"><ul class="p2p-trades" id="p2p-trades"><li class="table-empty">Continue with A Network to see your trades.</li></ul></div>
        </section>
      </div>

      <section class="card" aria-labelledby="p2p-wallets-title">
        <div class="card-header"><h2 class="card-title" id="p2p-wallets-title">Wallets with 1,000 sessions ${tip('tip-p2p-wallets', 'About these wallets')}</h2></div>
        <div class="markets-table-wrap">
          <table class="markets-table" aria-label="Wallets with 1,000 sessions">
            <thead><tr><th>Wallet</th><th>Sessions</th><th>ANET (L1)</th><th>Unlocked</th><th>Offer</th></tr></thead>
            <tbody id="p2p-wallets"><tr><td colspan="5" class="table-empty">Loading…</td></tr></tbody>
          </table>
        </div>
        <div class="card-footer"><span id="p2p-wallets-count"></span><button class="btn btn-outline btn-sm" type="button" id="p2p-wallets-more" hidden>Show more</button></div>
      </section>`;

    $('p2p-refresh').addEventListener('click', () => refresh());
    $('p2p-buy-close').addEventListener('click', () => { ui.buying = null; $('p2p-buy').hidden = true; });
    $('p2p-buy-amount').addEventListener('input', renderTotal);
    $('p2p-buy-asset').addEventListener('change', renderTotal);
    $('p2p-buy').addEventListener('submit', buy);
    $('p2p-sell').addEventListener('submit', sell);
    $('p2p-sell-close').addEventListener('click', closeOffer);
    $('p2p-wallets-more').addEventListener('click', () => loadWallets(false));
    $('p2p-import').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try { await importSecret(file); notify('Secret imported', 'success'); renderTrades(); } catch (err) { notify(err.message, 'error', 6000); }
    });
    $('p2p-offers').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-buy]');
      if (btn) startBuy(btn.dataset.buy);
    });
    $('p2p-trades').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (btn) act(btn.dataset.act, btn.dataset.id, btn);
    });
  }

  /* ── Loading ── */

  async function loadMarket() {
    const [offers, health, price] = await Promise.allSettled([
      fetch(`${P2P_API}/offers`).then((r) => (r.ok ? r.json() : Promise.reject(new Error('offers')))),
      l1Get('/health'),
      root.AnetWanet
        ? fetch(`https://api.dexscreener.com/latest/dex/pairs/bsc/${root.AnetWanet.PAIR}`).then((r) => r.json()).then((j) => root.AnetWanet.pairStats(j))
        : Promise.resolve(null),
    ]);
    if (offers.status === 'fulfilled') {
      ui.offers = offers.value.offers || [];
      ui.trading = offers.value.trading || null;
    }
    if (health.status === 'fulfilled' && health.value) ui.height = Number(health.value.latest_block_height) || 0;
    if (price.status === 'fulfilled' && price.value) ui.price = price.value;
    if (!ui.etaLoad && ui.height && ui.height + 1 < AIP5_HEIGHT) ui.etaLoad = loadEta().then(renderStatus, () => { ui.etaLoad = null; });
    renderStatus();
    renderOffers(offers.status === 'fulfilled');
  }

  /** The estimated opening date from two one-block reads: the tip and the block ETA_WINDOW below it. */
  async function loadEta() {
    const block = async (height) => {
      const list = await l1Get(`/blocks?from=${height}&to=${height}`);
      const b = Array.isArray(list) ? list[list.length - 1] : null;
      return { height: Number(b && b.block_height), ms: Date.parse(b && b.epoch_end) };
    };
    const [tip, past] = await Promise.all([block(ui.height), block(Math.max(0, ui.height - ETA_WINDOW))]);
    ui.eta = blockEta(AIP5_HEIGHT, tip, past, Date.now());
  }

  async function loadWallets(reset) {
    const offset = reset ? 0 : ui.wallets.length;
    try {
      let page = await l1Get(`/accounts/eligible?offset=${offset}&limit=${PAGE}`);
      if (!page) {
        // Nodes before AIP-5 list the same wallets as validators (1,000 sessions), up to 2,100.
        const v = await l1Get('/validators');
        const rows = ((v && v.validators) || []).map((x) => ({ address: x.address, sessions: x.sessions, ants_balance: x.ants_balance, unlocked_ants: null, is_bootstrap: x.is_bootstrap }));
        page = { total: Number(v && v.total_eligible) || rows.length, accounts: reset ? rows : [] };
      }
      ui.wallets = reset ? page.accounts || [] : ui.wallets.concat(page.accounts || []);
      ui.walletsTotal = Number(page.total) || ui.wallets.length;
    } catch (_) {
      if (reset) ui.wallets = [];
    }
    renderWallets();
  }

  async function loadMine() {
    if (!auth()) {
      ui.me = null;
      ui.trades = [];
      renderSell();
      renderTrades();
      return;
    }
    try {
      const [me, trades] = await Promise.all([api('/me'), api('/trades/mine')]);
      ui.me = me;
      ui.trades = trades.trades || [];
      await readL1Secrets();
    } catch (err) {
      notify(err.message || 'Could not load your P2P account.', 'error', 5000);
    }
    renderSell();
    renderTrades();
    autoClaim();
  }

  /**
   * Seller: the secret of each of my locked trades whose Layer 1 lock the buyer has claimed, read from
   * Layer 1 itself (the follower if the producer is down), so the payment can be collected here even before the API
   * shows the claim.
   */
  async function readL1Secrets() {
    const waiting = ui.trades.filter((t) => t.role === 'seller' && t.status === 'locked' && t.l1_lock_id
      && nowS() < t.bsc_timelock && !ui.l1Secrets[t.id]);
    await Promise.all(waiting.map(async (t) => {
      const path = `/htlc/${encodeURIComponent(t.l1_lock_id)}`;
      let secret = null;
      for (const base of [L1, ...L1_FOLLOWERS]) {
        secret = await revealedSecret(await l1Get(path, base).catch(() => null), t.hashlock);
        if (secret) break;
      }
      if (secret) ui.l1Secrets[t.id] = secret;
    }));
  }

  async function refresh() {
    await Promise.allSettled([loadMarket(), loadMine()]);
  }

  /* ── Rendering ── */

  function renderStatus() {
    const pill = $('p2p-state');
    if (live()) {
      pill.textContent = 'Live';
      pill.className = 'pill live green';
    } else if (ui.trading && ui.trading.open && ui.trading.suspended) {
      pill.textContent = 'New trades paused';
      pill.className = 'pill amber';
    } else {
      // Owner amendment (28 Dec 2026): it opens by itself at block 60,000 once its readiness review has passed.
      const review = Boolean(ui.trading && ui.trading.review), reached = ui.height + 1 >= AIP5_HEIGHT;
      pill.textContent = review ? (reached ? 'Opens after its readiness review' : 'Opens at block 60,000 after review') : reached ? 'Opening at block 60,000' : 'Opens at block 60,000';
      pill.className = 'pill amber';
    }
    $('p2p-height').textContent = ui.height ? ui.height.toLocaleString('en-US') : '—';
    const eta = ui.height + 1 < AIP5_HEIGHT ? ui.eta : null;
    $('p2p-eta').hidden = !eta;
    if (eta) {
      $('p2p-eta-date').textContent = `Estimated ${new Date(eta.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`;
      const detail = $('p2p-eta-detail'); // in the tip, dex.html
      if (detail) detail.textContent = `${eta.blocks.toLocaleString('en-US')} blocks to go × ${(eta.msPerBlock / 60000).toFixed(1)} minutes, the average block time of the last ${ETA_WINDOW.toLocaleString('en-US')} blocks.`;
    }
    $('p2p-ref').textContent = ui.price && root.AnetWanet ? root.AnetWanet.fmtUsd(ui.price.priceUsd) : '—';
    $('p2p-count').textContent = String(ui.offers.length);
    // Sellers type their own price: wANET's price is never filled in as the price of native ANET.
  }

  function priceText(offer) {
    const parts = [];
    const usd = Number(offer.price_usd);
    if (offer.price_usd != null) parts.push(`$${esc(usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 }))}`);
    if (offer.price_wanet != null && offer.assets.includes('WANET')) parts.push(`${esc(offer.price_wanet)} wANET`);
    let text = parts.join(' · ');
    if (offer.price_usd != null && ui.price) {
      const diff = (Number(offer.price_usd) / ui.price.priceUsd - 1) * 100;
      if (Number.isFinite(diff)) text += ` <span class="stat-sub">${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)}%</span>`;
    }
    return text;
  }

  function renderOffers(ok) {
    const body = $('p2p-offers');
    if (!ok && !ui.offers.length) {
      body.innerHTML = '<tr><td colspan="5" class="table-empty">Offers are unavailable right now.</td></tr>';
      return;
    }
    if (!ui.offers.length) {
      body.innerHTML = '<tr><td colspan="5" class="table-empty">No open offers yet.</td></tr>';
      return;
    }
    const mine = ui.me && ui.me.wallet;
    body.innerHTML = ui.offers.map((o) => `
      <tr>
        <td><a class="mono" href="${L1}/explorer/accounts/${encodeURIComponent(o.seller_wallet)}" target="_blank" rel="noopener">${esc(short(o.seller_wallet))}</a><div class="stat-sub">${Number(o.sessions).toLocaleString('en-US')} sessions</div></td>
        <td class="mono">${esc(anet(o.amount_ants, 4))}<div class="stat-sub">min ${esc(anet(o.min_ants, 4))}</div></td>
        <td>${priceText(o)}</td>
        <td><div class="p2p-asset-chips">${o.assets.map((a) => assetChipHtml(a)).join('')}</div></td>
        <td>${o.seller_wallet === mine ? '<span class="pill">Yours</span>' : `<button class="btn btn-primary btn-sm" type="button" data-buy="${esc(o.id)}"${live() ? '' : ' disabled'}>Buy</button>`}</td>
      </tr>`).join('');
  }

  function startBuy(id) {
    const offer = ui.offers.find((o) => o.id === id);
    if (!offer) return;
    if (!auth()) { if (typeof continueWithAnetwork === 'function') continueWithAnetwork(); return; }
    ui.buying = offer;
    $('p2p-buy-title').textContent = `Buy ANET (L1) from ${short(offer.seller_wallet)}`;
    $('p2p-buy-asset').innerHTML = offer.assets.filter((a) => ASSETS.includes(a)).map((a) => `<option value="${a}">${esc(LABEL[a])}</option>`).join('');
    $('p2p-buy-amount').value = anet(offer.min_ants).replace(/,/g, '');
    setStatus('p2p-buy-status', '');
    $('p2p-buy').hidden = false;
    renderTotal();
    $('p2p-buy-amount').focus();
  }

  function renderTotal() {
    const offer = ui.buying;
    if (!offer) return;
    const ants = toUnits($('p2p-buy-amount').value, 8);
    const asset = $('p2p-buy-asset').value;
    const units = ants ? payment(offer, asset, ants) : null;
    const inRange = ants && ants >= BigInt(offer.min_ants) && ants <= BigInt(offer.amount_ants);
    $('p2p-buy-total').textContent = units == null
      ? 'Enter an amount.'
      : `You pay ${fromUnits(withFee(units), 18, 6)} ${LABEL[asset]} · incl. 0.25% fee${inRange ? '' : ` · between ${anet(offer.min_ants, 4)} and ${anet(offer.amount_ants, 4)} ANET (L1)`}`;
    $('p2p-buy-btn').disabled = !inRange || !live() || ui.busy;
  }

  function renderSell() {
    const note = $('p2p-sell-note');
    const button = $('p2p-sell-btn');
    const me = ui.me;
    if (!me) {
      note.textContent = 'Continue with A Network to sell.';
      button.textContent = 'Continue with A Network';
      button.disabled = false;
      $('p2p-sell-close').hidden = true;
      return;
    }
    const payout = $('p2p-sell-payout');
    payout.innerHTML = me.payout_addresses.length
      ? me.payout_addresses.map((a) => `<option value="${esc(a)}">${esc(short(a))}</option>`).join('')
      : '<option value="">Link an EVM wallet in the Member Portal</option>';
    if (me.offer && me.offer.payout_address) payout.value = me.offer.payout_address;
    if (!me.can_sell) {
      note.textContent = me.wallet ? 'This wallet has no ANET (L1) to sell yet.' : 'Create your ANET wallet in the A Network app first.';
    } else if (!me.payout_addresses.length) {
      note.innerHTML = 'Link the EVM wallet that receives payments in the <a href="/portal.html">Member Portal</a>.';
    } else {
      note.textContent = me.offer ? `Your offer: ${anet(me.offer.amount_ants, 4)} ANET (L1) left.` : 'Payment goes straight to your linked EVM wallet.';
    }
    button.textContent = me.offer ? 'Update offer' : 'Post offer';
    button.disabled = !me.can_sell || !me.payout_addresses.length;
    $('p2p-sell-close').hidden = !me.offer;
  }

  const STATUS = {
    paid: { buyer: ['Waiting for the seller', 'amber'], seller: ['Payment locked · accept', 'amber'] },
    locked: { buyer: ['Ready to claim', 'green'], seller: ['Waiting for the buyer', 'amber'] },
    claimed: { buyer: ['Received', 'green'], seller: ['Paying you', 'green'] },
    done: { buyer: ['Completed', 'green'], seller: ['Completed', 'green'] },
    cancelled: { buyer: ['Cancelled · refund', 'red'], seller: ['Cancelled', ''] },
    refunded: { buyer: ['Refunded', ''], seller: ['Cancelled', ''] },
  };

  function actionFor(t) {
    const btn = (act, text, primary) => `<button class="btn ${primary ? 'btn-primary' : 'btn-outline'} btn-sm" type="button" data-act="${act}" data-id="${esc(t.id)}">${text}</button>`;
    const hasSecret = Boolean(secrets()[t.hashlock]);
    if (t.role === 'buyer') {
      if (t.status === 'paid') return hasSecret ? btn('backup', 'Save secret') : '';
      if (t.status === 'locked') return hasSecret ? btn('claim', 'Claim ANET (L1)', true) : '<span class="stat-sub">Import your secret</span>';
      if (t.status === 'cancelled') return nowS() >= t.bsc_timelock ? btn('refund', 'Refund', true) : `<span class="stat-sub">Refund from ${esc(when(t.bsc_timelock))}</span>`;
      return '';
    }
    if (t.status === 'paid') return t.bsc_timelock - nowS() >= ACCEPT_WINDOW_S ? btn('accept', 'Accept', true) : '';
    if (t.status === 'claimed' || ui.l1Secrets[t.id]) return btn('collect', 'Collect payment', true);
    return '';
  }

  function renderTrades() {
    const list = $('p2p-trades');
    if (!auth()) {
      list.innerHTML = '<li class="table-empty">Continue with A Network to see your trades.</li>';
      return;
    }
    if (!ui.trades.length) {
      list.innerHTML = '<li class="table-empty">No trades yet.</li>';
      return;
    }
    list.innerHTML = ui.trades.map((t) => {
      const [label, tone] = (STATUS[t.status] || {})[t.role] || [t.status, ''];
      const counterpart = t.role === 'buyer' ? `from ${short(t.seller_wallet)}` : `to ${short(t.buyer_wallet)}`;
      return `
        <li class="p2p-trade">
          <div class="p2p-trade-main">
            <strong>${t.role === 'buyer' ? 'Buy' : 'Sell'} ${esc(anet(t.ants, 4))} ANET (L1)</strong>
            <div class="stat-sub">${esc(fromUnits(t.token_amount, 18, 4))} ${esc(LABEL[t.asset] || t.asset)} · ${esc(counterpart)}</div>
          </div>
          <span class="pill ${tone}">${esc(label)}</span>
          ${actionFor(t)}
        </li>`;
    }).join('');
  }

  function renderWallets() {
    const body = $('p2p-wallets');
    const offers = new Map(ui.offers.map((o) => [o.seller_wallet, o]));
    $('p2p-eligible').textContent = ui.walletsTotal ? ui.walletsTotal.toLocaleString('en-US') : '—';
    if (!ui.wallets.length) {
      body.innerHTML = '<tr><td colspan="5" class="table-empty">No wallets have 1,000 sessions yet.</td></tr>';
    } else {
      body.innerHTML = ui.wallets.map((w) => {
        const offer = offers.get(w.address);
        return `
          <tr>
            <td><a class="mono" href="${L1}/explorer/accounts/${encodeURIComponent(w.address)}" target="_blank" rel="noopener">${esc(short(w.address))}</a>${w.is_bootstrap ? ' <span class="pill">Bootstrap</span>' : ''}</td>
            <td class="mono">${Number(w.sessions).toLocaleString('en-US')}</td>
            <td class="mono">${esc(anet(w.ants_balance || 0, 4))}</td>
            <td class="mono">${w.unlocked_ants == null ? '—' : esc(anet(w.unlocked_ants, 4))}</td>
            <td>${offer ? priceText(offer) : '—'}</td>
          </tr>`;
      }).join('');
    }
    $('p2p-wallets-count').textContent = ui.walletsTotal ? `${ui.wallets.length.toLocaleString('en-US')} of ${ui.walletsTotal.toLocaleString('en-US')}` : '';
    $('p2p-wallets-more').hidden = ui.wallets.length >= ui.walletsTotal;
  }

  /* ── Buyer: lock the payment on BNB Chain ── */

  async function buy(event) {
    event.preventDefault();
    const offer = ui.buying;
    if (!offer || ui.busy) return;
    const ants = toUnits($('p2p-buy-amount').value, 8);
    const asset = $('p2p-buy-asset').value;
    ui.busy = true;
    $('p2p-buy-btn').disabled = true;
    try {
      setStatus('p2p-buy-status', 'Checking the offer…');
      const { quote } = await api('/quote', { offer_id: offer.id, ants: String(ants), asset });
      const wallet = ui.me && ui.me.wallet;
      if (!wallet) throw new Error('Your ANET wallet did not load. Refresh the page and try again.');
      quoteTimelock(quote, offer, asset, ants, wallet, nowS());
      if (quote.vesting && !root.confirm('Part of this ANET (L1) is still vesting (AIP-2). It stays locked in your wallet until its unlock dates, which the seller\'s Layer 1 lock will show. Pay for it?')) {
        setStatus('p2p-buy-status', 'Not paid.');
        return;
      }
      const contract = SWAP_CONTRACT;
      const amount = BigInt(quote.amount);
      const total = withFee(amount);
      const fee = BigInt(await rpc('eth_call', [{ to: contract, data: SEL.feeOf + uint(amount) }, 'latest']));
      if (amount + fee !== total) throw new Error('The swap contract\'s fee differs from the published 0.25%. Nothing was sent.');
      const from = await evmConnect();
      const balance = BigInt(await rpc('eth_call', [{ to: quote.token, data: SEL.balanceOf + word(from) }, 'latest']));
      if (balance < total) throw new Error(`This wallet has ${fromUnits(balance, 18, 4)} ${LABEL[asset]}; the payment with its 0.25% fee is ${fromUnits(total, 18, 6)}.`);
      const { secret, hashlock } = await newSecret();
      const timelock = quoteTimelock(quote, offer, asset, ants, wallet, nowS());
      // Saved before any transaction, so the secret survives a closed tab; claims are checked against it.
      saveSecret(hashlock, { secret, offer_id: offer.id, ants: String(ants), asset, amount: quote.amount, token: quote.token, recipient: quote.recipient, ref: quote.ref, contract, timelock, from, wallet, created_at: Date.now() });
      const allowance = BigInt(await rpc('eth_call', [{ to: quote.token, data: SEL.allowance + word(from) + word(contract) }, 'latest']));
      if (allowance < total) {
        setStatus('p2p-buy-status', `Approve ${fromUnits(total, 18, 6)} ${LABEL[asset]} in your wallet…`);
        await sendTx(from, quote.token, SEL.approve + word(contract) + uint(total));
      }
      setStatus('p2p-buy-status', 'Lock the payment in your wallet…');
      const receipt = await sendTx(from, contract, lockCall(quote, hashlock, timelock));
      const lockId = lockIdOf(receipt, contract);
      if (!lockId) throw new Error('The payment is locked, but its id was not found. Refresh this page.');
      saveSecret(hashlock, { bsc_lock_id: lockId });
      setStatus('p2p-buy-status', 'Registering the trade…');
      await registerTrade({ offer_id: offer.id, ants: String(ants), asset, bsc_lock_id: lockId });
      setStatus('p2p-buy-status', 'Payment locked. Keep the secret file; this page claims your ANET (L1) once the seller locks it.', 'success');
      downloadSecret(hashlock);
      await refresh();
    } catch (err) {
      setStatus('p2p-buy-status', err.message || 'The payment was not locked.', 'error');
    } finally {
      ui.busy = false;
      renderTotal();
    }
  }

  /* ── Seller: post an offer, accept a locked payment ── */

  async function sell(event) {
    event.preventDefault();
    if (!ui.me) { if (typeof continueWithAnetwork === 'function') continueWithAnetwork(); return; }
    const amount = toUnits($('p2p-sell-amount').value, 8);
    const minText = $('p2p-sell-min').value.trim();
    const min = minText ? toUnits(minText, 8) : 100000000n;
    const assets = Array.from(doc.querySelectorAll('input[name="p2p-asset"]:checked'), (i) => i.value);
    if (!amount || !min) { setStatus('p2p-sell-status', 'Enter the ANET (L1) to sell.', 'error'); return; }
    $('p2p-sell-btn').disabled = true;
    try {
      setStatus('p2p-sell-status', 'Posting your offer…');
      await api('/offers', {
        amount_ants: String(amount),
        min_ants: String(min > amount ? amount : min),
        price_usd: $('p2p-sell-usd').value.trim() || null,
        price_wanet: $('p2p-sell-wanet').value.trim() || null,
        assets,
        payout_address: $('p2p-sell-payout').value,
      });
      setStatus('p2p-sell-status', 'Your offer is live.', 'success');
      await refresh();
    } catch (err) {
      setStatus('p2p-sell-status', err.message || 'The offer was not posted.', 'error');
    } finally {
      renderSell();
    }
  }

  async function closeOffer() {
    try {
      await api('/offers/close', {});
      setStatus('p2p-sell-status', 'Your offer is closed.', 'success');
      await refresh();
    } catch (err) {
      setStatus('p2p-sell-status', err.message || 'The offer was not closed.', 'error');
    }
  }

  async function accept(trade) {
    if (typeof ensureAnetSigner === 'function' && !ensureAnetSigner()) return false;
    // The buyer's lock as BNB Chain shows it: its token and timelock, not the API's copy, set the Layer 1 lock.
    const timelock = acceptTimelock(trade, await getLock(trade.bsc_lock_id), nowS());
    const [health, account] = await Promise.all([l1Get('/health'), l1Get(`/accounts/${encodeURIComponent(ui.me.wallet)}`)]);
    const payload = htlcPayload(ui.me.wallet, { ...trade, bsc_timelock: timelock }, Number(health.latest_block_height), SWAP_CONTRACT);
    const signed = await anetSignAction('htlc_lock', payload);
    // Signed with the lock, sent only once Layer 1 accepts it: a refused lock never pays the wallet fee.
    const walletFee = walletFeeDue(root.AnetUI.balances(account).spendable, trade.ants)
      ? await anetSignTransfer({
        to: WALLET_FEE_ADDRESS,
        amountAnts: Number(WALLET_FEE_ANTS),
        feeAnts: Number(NETWORK_FEE_ANTS),
        payload: { memo: `ANET Core Wallet fee for P2P trade ${String(trade.id).slice(0, 100)}` },
      })
      : null;
    // Approving can take minutes: lock only if the trade still waits for this lock and the window is still open.
    const fresh = ((await api('/trades/mine')).trades || []).find((t) => t.id === trade.id);
    if (!fresh || fresh.status !== 'paid' || timelock - nowS() < ACCEPT_WINDOW_S) {
      throw new Error('This trade no longer takes your lock: it was cancelled or too little time is left on the buyer\'s lock. Nothing was locked.');
    }
    const { route, ...body } = payload;
    const view = await apiFetch('/htlc/lock', { method: 'POST', body: JSON.stringify({ ...body, auth: signed }) });
    if (walletFee) {
      // The lock stands whatever happens to the fee.
      await apiFetch('/transactions', { method: 'POST', body: JSON.stringify(walletFee) })
        .catch((err) => notify(`ANET (L1) locked. The ANET Core Wallet fee was not sent: ${err.message}`, 'info', 6000));
    }
    await api(`/trades/${encodeURIComponent(trade.id)}/l1-lock`, { l1_lock_id: (view && view.id) || signed.action_hash });
    return true;
  }

  /* ── Buyer: claim the ANET (L1) with the secret ── */

  /** `manual`: the buyer clicked Claim, so coins still vesting may be accepted after a confirmation. */
  async function claim(trade, manual = false) {
    const record = secrets()[trade.hashlock];
    if (!record || !record.secret) throw new Error('This browser does not have the secret. Import your secret file.');
    const path = `/htlc/${encodeURIComponent(trade.l1_lock_id)}`;
    const [htlc, health, theirs] = await Promise.all([l1Get(path), l1Get('/health'), Promise.all(L1_FOLLOWERS.map((base) => l1Get(path, base).catch(() => null)))]);
    // The secret is revealed only for a sealed lock that pays this browser's wallet exactly what it paid for, and
    // that an independent node also shows sealed: otherwise it waits (a few minutes at most while it catches up).
    if (!claimable(record, trade, htlc, Number(health.latest_block_height), Date.now()) || !followersAgree(htlc, theirs)) return false;
    const unlocks = Array.isArray(htlc.unlocks) ? htlc.unlocks : [];
    if (unlocks.length) {
      const dates = unlocks.map((u) => `${anet(u.ants, 4)} on ${new Date(Number(u.unlock_ms)).toISOString().slice(0, 10)}`).join(', ');
      if (!manual) throw new Error(`This lock holds ANET (L1) still vesting (${dates}). Open the trade and press Claim to accept it.`);
      if (!root.confirm(`This ANET (L1) is still vesting and keeps its unlock dates: ${dates}. Claim it?`)) return false;
    }
    await apiFetch('/htlc/claim', { method: 'POST', body: JSON.stringify({ id: trade.l1_lock_id, preimage: record.secret }) });
    return true;
  }

  async function autoClaim() {
    for (const t of ui.trades) {
      if (t.role !== 'buyer' || t.status !== 'locked' || ui.tried.has(t.id) || !secrets()[t.hashlock]) continue;
      ui.tried.add(t.id);
      try {
        if (await claim(t)) notify(`Claimed ${anet(t.ants, 4)} ANET (L1)`, 'success');
        else ui.tried.delete(t.id); // not sealed yet: try again on the next refresh
      } catch (err) {
        notify(err.message, 'error', 6000);
      }
    }
  }

  async function act(action, id, button) {
    const trade = ui.trades.find((t) => t.id === id);
    if (!trade) return;
    if (action === 'backup') { downloadSecret(trade.hashlock); return; }
    button.disabled = true;
    try {
      if (action === 'accept') {
        if (await accept(trade)) notify('ANET (L1) locked for the buyer', 'success');
      } else if (action === 'claim') {
        notify((await claim(trade, true)) ? 'ANET (L1) claimed' : 'Not claimed. Try again in a minute if the seller\'s lock is not sealed yet.', 'info');
      } else if (action === 'collect') {
        // The secret from the API's claimed trade or straight from Layer 1, checked against the trade's hash.
        const secret = (await revealedSecret({ status: 'claimed', preimage: trade.preimage }, trade.hashlock)) || ui.l1Secrets[trade.id];
        if (!secret) throw new Error('The buyer has not claimed the ANET (L1) yet.');
        const from = await evmConnect();
        await sendTx(from, SWAP_CONTRACT, SEL.claim + word(trade.bsc_lock_id) + word(secret));
        notify('Payment collected', 'success');
      } else if (action === 'refund') {
        const from = await evmConnect();
        await sendTx(from, SWAP_CONTRACT, SEL.refund + word(trade.bsc_lock_id));
        notify('Payment refunded', 'success');
      }
      await refresh();
    } catch (err) {
      notify(err.message || 'That did not work. Try again.', 'error', 6000);
    } finally {
      button.disabled = false;
    }
  }

  /* ── Tab ── */

  async function open() {
    if (!ui.mounted) mount();
    await Promise.allSettled([loadMarket(), loadWallets(true), loadMine()]);
    renderWallets();
    if (!ui.timer) {
      ui.timer = setInterval(() => {
        if (typeof state !== 'undefined' && state.activeTab === 'p2p' && !doc.hidden) refresh();
      }, 30000);
    }
  }

  root.AnetP2P.open = open;
})(typeof window !== 'undefined' ? window : globalThis);
