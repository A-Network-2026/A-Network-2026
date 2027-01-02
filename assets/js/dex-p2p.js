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
 * toast, continueWithAnetwork, ensureAnetSigner, connectAnetExtension.
 * Two ways in: an A Network account (AnetAuth), or ANET Core Wallet alone. The wallet signs anet_auth_wallet_proof
 * for a challenge of the P2P API and gets a wallet session (its token stays in this tab, sessionStorage); its BNB
 * Chain account, from the EVM provider, is the seller's payout address and the buyer's paying account.
 * Mainnet or Testnet (the switch, remembered in this browser): the testnet runs the same trades with test tokens of no
 * value, against its own API (api.a-network.net/p2p-testnet), Layer 1 node, BNB Chain testnet (97) contract and tokens,
 * pinned here like mainnet's; ANET Core Wallet alone signs there, for the testnet's chain id.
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
  const assetChipHtml = (a, label = LABEL) => {
    const src = ASSET_ICON[a];
    if (!src) return esc(label[a] || a);
    return `<span class="dex-tok-chip"><span class="tm-logo" style="width:16px;height:16px"><img src="${src}" width="16" height="16" alt=""><img class="tm-chain-badge" src="assets/img/chains/bnb.png" width="9" height="9" alt="BNB Chain"></span><span>${esc(label[a] || a)}</span></span>`;
  };
  const SEL = {
    lock: '0x56764e14', claim: '0x84cc9dfb', refund: '0x7249fbb6', getLock: '0xd6f27b58', feeOf: '0xaf9e3a36',
    approve: '0x095ea7b3', allowance: '0xdd62ed3e', balanceOf: '0x70a08231',
  };
  const LOCKED_TOPIC = '0xf9b754496073b383de747c0af2dc6f65322f6aa6f55c39282298a74e52a94552';
  const SECRETS_KEY = 'anet:p2p:secrets';
  const WALLET_KEY = 'anet:p2p:wallet-session';
  const TESTNET_L1 = 'https://testnet.a-network.net';
  // Mainnet, and the public testnet to practise on (test ANET (L1) on anet-testnet-1, tUSDT and tBNB on BNB Chain testnet,
  // none of any value). Each pins its own Layer 1, P2P API, contract and tokens, and keeps its own sessions and secrets.
  const NETWORKS = Object.freeze({
    mainnet: Object.freeze({
      id: 'mainnet', l1: L1, followers: L1_FOLLOWERS, chainId: 'anet-private-mainnet-1', api: P2P_API, aip5: AIP5_HEIGHT, bsc: 56,
      swap: SWAP_CONTRACT, tokens: TOKENS, assets: ASSETS, label: LABEL, secretsKey: SECRETS_KEY, sessionKey: WALLET_KEY,
      account: (wallet) => `${L1}/explorer/accounts/${encodeURIComponent(wallet)}`,
    }),
    testnet: Object.freeze({
      // The testnet has no independent follower: its own node stands in (test tokens only). AIP-5 runs there from block 1.
      id: 'testnet', l1: TESTNET_L1, followers: Object.freeze([TESTNET_L1]), chainId: 'anet-testnet-1', api: 'https://api.a-network.net/p2p-testnet', aip5: 0, bsc: 97,
      // AnetAtomicSwap on BNB Chain testnet (the public testnet rehearsal of 28 December 2026) and its test USDT.
      swap: '0x0313fd9a10eb3accf835dbe2c432e131e4a8251c',
      tokens: Object.freeze({ USDT: '0xd87c0838a0bc87290fa1568687c3c657327d5575', WANET: '0xad5779b97baea8d8998aac4d1d633d9d64020485' }),
      assets: Object.freeze(['USDT', 'WANET']), label: Object.freeze({ USDT: 'tUSDT', WANET: 'twANET' }),
      secretsKey: 'anet:p2p:testnet:secrets', sessionKey: 'anet:p2p:testnet:wallet-session',
      account: (wallet) => `scan.html?net=testnet#/address/${encodeURIComponent(wallet)}`,
      // Test ANET (L1) once a year per wallet (the wallet's faucet); tUSDT and a little tBNB once a day.
      faucets: Object.freeze({ l1: 'https://api.a-network.net/faucet/testnet', bsc: 'https://api.a-network.net/p2p-testnet/faucet' }),
      // What a browser wallet that does not know BNB Chain testnet yet is asked to add (EIP-3085).
      evmChain: Object.freeze({
        chainId: '0x61', chainName: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
        rpcUrls: ['https://bsc-testnet-rpc.publicnode.com'], blockExplorerUrls: ['https://testnet.bscscan.com'],
      }),
    }),
  });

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

  /** The lock's 32-byte ref: the buyer's L1 wallet (18 bytes) and the offer id (14 bytes); same rule as the backend. */
  const swapRef = (wallet, offerId) => `${String(wallet).slice(4).toLowerCase()}${BigInt(offerId).toString(16).padStart(28, '0')}`;

  /** The rules bound to a network: its BNB Chain, pinned contract and tokens. */
  function rulesOf(net) {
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
        counter: { chain: `bnb-${net.bsc}`, contract, lock: `0x${trade.bsc_lock_id}`, trade: String(trade.id) },
      };
    }

    /**
     * The BNB Chain timelock to lock `quote` with, once every field matches what this page knows itself: the
     * pinned contract and token, the public offer's payout address, the payment computed here and the
     * buyer's own wallet. A quote may move the timelock past 72 hours (the server's clock), never past 73.
     */
    function quoteTimelock(quote, offer, asset, ants, wallet, now) {
      const units = payment(offer, asset, ants);
      const expected = {
        swap_contract: net.swap,
        offer_id: String(offer.id),
        asset,
        ants: String(ants),
        token: net.tokens[asset],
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
     * The seller's check of the buyer's lock as BNB Chain shows it (`lock` from the pinned contract): open,
     * paying this trade's payout address its amount in its asset's token under its hash, with the accept
     * window still open by the lock's own timelock, which it returns.
     */
    function acceptTimelock(trade, lock, now) {
      if (!lock || lock.state !== 'open' || lock.recipient !== String(trade.payout_address).toLowerCase() || lock.hashlock !== trade.hashlock
        || lock.amount !== BigInt(trade.token_amount) || !net.tokens[trade.asset] || lock.token !== net.tokens[trade.asset]) {
        throw new Error('The buyer\'s BNB Chain lock is not open or does not match.');
      }
      if (lock.timelock - now < ACCEPT_WINDOW_S) throw new Error('Too little time is left on the buyer\'s lock; it refunds to the buyer.');
      return lock.timelock;
    }

    return Object.freeze({ htlcPayload, quoteTimelock, acceptTimelock });
  }
  const RULES = Object.freeze({ mainnet: rulesOf(NETWORKS.mainnet), testnet: rulesOf(NETWORKS.testnet) });
  const { htlcPayload, quoteTimelock, acceptTimelock } = RULES.mainnet;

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
    NETWORKS, testnet: RULES.testnet,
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
  // The chosen network and its rules (Mainnet unless Testnet was picked in this browser).
  const NET_KEY = 'anet:p2p:net';
  let NET = NETWORKS.mainnet;
  let R = RULES.mainnet;
  const testnet = () => NET.id === 'testnet';
  // An A Network account signs in on mainnet only; on the testnet ANET Core Wallet alone does.
  const auth = () => !testnet() && root.AnetAuth && root.AnetAuth.session();
  const when = (s) => new Date(s * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  /* ── Language: anet-extension/lib/p2p-i18n.js (dex.html), and the chosen language's words, loaded when chosen ── */

  const LANG_KEY = 'anet:p2p:lang';
  const LANG_WAIT_MS = 8000;
  const I18N = () => root.AnetP2PI18n || null;
  let tr = null; // the chosen language's translator; null: English, without the dictionary
  const fill = (s, params) => String(s).replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (m, name) => (params && params[name] != null ? String(params[name]) : m));
  /** Plain text in the chosen language: English `s` (a template with `params`, or a message already filled in). */
  const T = (s, params) => (tr ? tr.text(s, params) : fill(s, params));
  /** The same as HTML; a safety message keeps its English original under it. */
  const H = (s, params) => (tr ? tr.html(s, params) : esc(fill(s, params)));
  /** English markup of this page (a link in a sentence), translated. */
  const HM = (html) => (tr ? tr.markup(html) : html);
  /** A value written left to right (an amount and its symbol) in a right-to-left language: kept whole. */
  const ltr = (html) => (tr && tr.rtl ? `<bdi dir="ltr">${html}</bdi>` : html);
  /** What window.confirm() asks: a safety question keeps its English original. */
  const ask = (m) => { const p = tr ? tr.parts(m) : null; return p ? (p.safe ? `${p.text}\n\n${p.english}` : p.text) : m; };
  const notify = (m, t, d) => {
    if (typeof toast !== 'function') return;
    const p = tr ? tr.parts(m) : null;
    toast(p ? p.text : m, t, d);
    if (p && tr.lang !== 'en') dressToast(p);
  };
  // The toast dex.js has just shown: its language and direction, and the English original under a safety message.
  function dressToast(p) {
    const box = doc.getElementById('toast-container');
    const last = box && box.lastElementChild;
    if (!last || typeof last.setAttribute !== 'function') return;
    last.setAttribute('lang', tr.lang);
    last.setAttribute('dir', tr.dir);
    const line = last.lastElementChild;
    if (!p.safe || !line || typeof doc.createElement !== 'function') return;
    const en = doc.createElement('span');
    en.className = 'p2p-en';
    en.setAttribute('lang', 'en');
    en.setAttribute('dir', 'ltr');
    en.textContent = p.english;
    line.appendChild(en);
  }
  const tip = (id, label) => `<button type="button" class="tip-btn" aria-label="${esc(T(label))}" data-p2p-aria="${esc(label)}" aria-expanded="false" aria-controls="${id}"></button>`;
  // A fixed label of the tab, translated again when the language changes.
  const fixed = (s) => ` data-p2p-t="${esc(s)}"`;

  /** Resolves true once `code`'s words are here (English needs none), false when they do not load in time. */
  function loadLanguage(code) {
    const lib = I18N();
    if (!lib) return Promise.resolve(code === 'en');
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), LANG_WAIT_MS);
      lib.load(code).then((ok) => { clearTimeout(timer); resolve(ok); }, () => { clearTimeout(timer); resolve(false); });
    });
  }
  /** The saved language, else the device's when it is offered, else English. */
  async function startLanguage() {
    const lib = I18N();
    if (!lib) return;
    let saved = null;
    try { saved = root.localStorage.getItem(LANG_KEY); } catch (_) { /* storage blocked: the device's language */ }
    const nav = root.navigator || {};
    const code = lib.pick(saved, nav.languages && nav.languages.length ? Array.from(nav.languages) : [nav.language]);
    tr = lib.translator((await loadLanguage(code)) ? code : 'en');
    applyLanguage();
  }
  /** The picker: loads the language, remembers it in this browser, and says everything again in it. */
  async function changeLanguage(code) {
    const lib = I18N();
    const pick = $('p2p-lang');
    if (!lib || !lib.has(code) || (tr && tr.lang === code)) return;
    if (pick) pick.disabled = true;
    const ok = await loadLanguage(code);
    if (pick) pick.disabled = false;
    if (!ok) {
      if (pick) pick.value = tr ? tr.lang : 'en';
      notify('This language could not be loaded. Try again.', 'error', 5000);
      return;
    }
    tr = lib.translator(code);
    try { root.localStorage.setItem(LANG_KEY, code); } catch (_) { /* not remembered */ }
    applyLanguage();
    lib.apply($('p2p-mount'), tr);
    renderNetwork();
    renderStatus();
    renderOffers();
    renderMine();
    renderPriceUnit();
    if (ui.buying) { renderBuyHead(); renderTotal(); }
    for (const [id, [text, kind]] of Object.entries(shown)) setStatus(id, text, kind);
  }
  // The tab and its tips (dex.html) in the language, right to left for Arabic and Urdu.
  function applyLanguage() {
    const lib = I18N();
    if (!lib || !tr) return;
    lib.setLang($('tab-p2p'), tr);
    if (typeof doc.querySelectorAll === 'function') doc.querySelectorAll('.p2p-tip').forEach((el) => { lib.apply(el, tr); lib.setLang(el, tr); });
  }
  function langPicker() {
    const lib = I18N();
    if (!lib) return '';
    const current = tr ? tr.lang : 'en';
    const options = lib.LANGS.map((l) => `<option value="${esc(l.code)}" lang="${esc(l.code)}"${l.code === current ? ' selected' : ''}>${esc(l.name)}</option>`).join('');
    return `<span class="p2p-lang"><span class="p2p-globe" aria-hidden="true">🌐</span><select class="p2p-lang-select" id="p2p-lang" aria-label="${esc(T('Language'))}" data-p2p-aria="Language">${options}</select>${tip('tip-lang', 'Other languages')}</span>`;
  }

  const ui = {
    mounted: false, offers: [], offersOk: false, marketLoaded: false, trading: null, height: 0, price: null, me: null, trades: [],
    buying: null, busy: false, tried: new Set(), timer: null, starting: null,
    evm: null, // the BNB Chain account connected here: the seller's payout address, the buyer's paying account
    spendable: null, // wallet mode: the wallet's spendable ANTS on Layer 1
    connecting: false, sellFilled: null, anetBound: false, evmBound: false,
    eta: null, etaLoad: null, // the estimated opening date (blockEta), read once per page
    l1Secrets: {}, // seller: trade id → the secret its Layer 1 lock published, before the API shows the claim
    filter: { amount: '', asset: '', sort: 'price' }, // the offers list: an amount to buy, a payment token, an order
  };

  // Each status line's message (English), said again when the language changes.
  const shown = {};
  function setStatus(id, text, kind) {
    const el = $(id);
    if (!el) return;
    if (text) shown[id] = [text, kind]; else delete shown[id];
    el.className = `swap-status${text ? ` show ${kind || 'loading'}` : ''}`;
    // A safety message keeps its English original under the translation.
    const p = text && tr ? tr.parts(text) : null;
    if (p && p.safe) el.innerHTML = tr.html(text);
    else el.textContent = p ? p.text : text || '';
  }

  async function l1Get(path, base = NET.l1) {
    const res = await fetch(base + path, { headers: { accept: 'application/json' } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Layer 1 is not answering. Try again in a minute.');
    return res.json();
  }

  /** A Layer 1 write: mainnet's through dex.js (apiFetch), the testnet's to its node. */
  async function l1Post(path, body) {
    if (!testnet()) return apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
    const res = await fetch(NET.l1 + path, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || `Request failed (${res.status})`);
    return data;
  }

  /**
   * Testnet: ANET Core Wallet signs for the testnet's chain id, asked by name (its approval window shows that chain). A
   * signature for any other chain, from a wallet that cannot sign there yet, is refused before anything is sent.
   */
  async function signOnTestnet(method, params) {
    if (!root.anet || typeof root.anet.request !== 'function') throw new Error('Install ANET Core Wallet, then reload this page.');
    const signed = await root.anet.request({ method, params: { ...params, chainId: NET.chainId } });
    if (!signed || signed.chain_id !== NET.chainId) throw new Error('Update ANET Core Wallet to use the testnet.');
    return signed;
  }
  /** A Layer 1 action: mainnet's through dex.js; the testnet's with its own node's network fee, as the node checks it. */
  async function signL1Action(type, payload) {
    if (!testnet()) return anetSignAction(type, payload);
    const info = await l1Get('/network/fee').catch(() => null);
    const signedPayload = { ...payload };
    delete signedPayload.network_fee_ants;
    if (info && info.active && (info.fee_routes || []).includes(payload.route || type)) signedPayload.network_fee_ants = info.fixed_fee_ants;
    return signOnTestnet('signAction', { actionType: type, payload: signedPayload });
  }
  /** A Layer 1 transfer signed but not sent (the wallet fee, sent once the lock is accepted). */
  const signL1Transfer = (opts) => (testnet() ? signOnTestnet('signTransfer', { ...opts, broadcast: false }) : anetSignTransfer(opts));

  /* ── ANET Core Wallet alone: a P2P wallet session, no A Network account ── */

  const CORE_WALLET_STORE = 'https://chromewebstore.google.com/detail/anet-core-wallet/iphcabiclimmobjehlknfoommoiokbon';
  const ANET_ADDRESS = /^ANET[0-9A-F]{36}$/;

  function tabStore() {
    try { return root.sessionStorage || null; } catch (_) { return null; }
  }
  const expiresMs = (v) => {
    const n = /^\d+$/.test(String(v)) ? Number(v) * (Number(v) < 1e12 ? 1000 : 1) : Date.parse(v);
    return Number.isFinite(n) ? n : 0;
  };
  function walletSession() {
    let s = null;
    try { s = JSON.parse(tabStore().getItem(NET.sessionKey) || 'null'); } catch (_) { return null; }
    if (!s || typeof s.token !== 'string' || !s.token || !ANET_ADDRESS.test(String(s.wallet))) return null;
    const expires = expiresMs(s.expires_at);
    if (expires && expires <= Date.now() + 5000) { forgetWallet(); return null; }
    return s;
  }
  function forgetWallet() {
    try { tabStore().removeItem(NET.sessionKey); } catch (_) { /* nothing stored */ }
  }
  // An A Network account session, when there is one, is used instead of a wallet session.
  const walletMode = () => !auth() && Boolean(walletSession());
  const signedIn = () => Boolean(auth() || walletSession());

  async function p2pFetch(path, body, token) {
    const headers = { accept: 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body) headers['content-type'] = 'application/json';
    const res = await fetch(NET.api + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error_description || data.message || data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.body = data;
      throw err;
    }
    return data;
  }

  // The P2P API's error codes in plain words (401 is handled by mode below).
  const API_ERRORS = Object.freeze({
    invalid_signature: 'ANET Core Wallet’s signature was refused. Try again.',
    payload_mismatch: 'The sign-in did not match. Try again.',
    challenge_expired: 'The sign-in expired. Try again.',
    invalid_payout_address: 'This BNB Chain account cannot receive payments.',
    insufficient_unlocked: 'Not enough spendable ANET (L1).',
    insufficient_balance: 'Not enough ANET (L1).',
    temporarily_unavailable: 'P2P is busy. Try again in a minute.',
  });
  function plainError(err, wallet) {
    if (!err || typeof err !== 'object') return new Error(String(err || 'That did not work. Try again.'));
    const code = err.body ? err.body.error : '';
    if (err.status === 401 && (wallet || code === 'invalid_token')) {
      err.message = wallet ? 'Your wallet session ended. Connect ANET Core Wallet again.' : 'Your A Network session ended. Continue with A Network again.';
    } else if (API_ERRORS[code]) {
      err.message = API_ERRORS[code];
    } else if (err.status === 503) {
      err.message = API_ERRORS.temporarily_unavailable;
    }
    return err;
  }

  async function api(path, body) {
    if (auth()) {
      try {
        return await root.AnetAuth.api(`/p2p${path}`, body ? { body } : undefined);
      } catch (err) {
        throw plainError(err, false);
      }
    }
    const session = walletSession();
    if (!session) throw new Error('Connect ANET Core Wallet first.');
    const net = NET;
    try {
      return await p2pFetch(path, body, session.token);
    } catch (err) {
      if (err.status === 401 && net === NET) {
        forgetWallet();
        signedOut();
      }
      throw plainError(err, true);
    }
  }

  /** Signs in with ANET Core Wallet alone: it proves it holds the wallet, then its BNB Chain account connects. */
  async function connectWallet() {
    const wallet = root.anet;
    if (!wallet) { notify('Install ANET Core Wallet, then reload this page.', 'info', 6000); return false; }
    if (ui.connecting) return false;
    ui.connecting = true;
    renderAccount();
    try {
      setStatus('p2p-connect-status', 'Approve in ANET Core Wallet…');
      const connected = await wallet.connect();
      const address = String((connected && connected.address) || (await wallet.getAddress()) || '').toUpperCase();
      if (!ANET_ADDRESS.test(address)) throw new Error('ANET Core Wallet shared no wallet.');
      const challenge = await p2pFetch('/wallet/challenge');
      if (!challenge || challenge.action_type !== 'anet_auth_wallet_proof' || !challenge.payload || typeof challenge.payload !== 'object') {
        throw new Error('Wallet sign-in is unavailable right now. Try again later.');
      }
      setStatus('p2p-connect-status', 'Approve the sign-in in ANET Core Wallet…');
      const signed = testnet()
        ? await signOnTestnet('signAction', { actionType: 'anet_auth_wallet_proof', payload: challenge.payload })
        : await wallet.signAction('anet_auth_wallet_proof', challenge.payload);
      const session = await p2pFetch('/wallet/session', { auth: signed });
      if (!session || typeof session.token !== 'string' || !session.token || String(session.wallet || '').toUpperCase() !== address) {
        throw new Error('The P2P service signed in another wallet. Nothing was saved.');
      }
      const store = tabStore();
      if (!store) throw new Error('This browser blocks session storage for this site.');
      store.setItem(NET.sessionKey, JSON.stringify({ token: session.token, wallet: address, expires_at: session.expires_at == null ? null : session.expires_at }));
      setStatus('p2p-connect-status', '');
      await useCoreWallet(address).catch(() => {});
      await connectEvm(true);
      await loadMine();
      return true;
    } catch (err) {
      // No wallet sign-in at this API yet: on mainnet an A Network account still works; the testnet has no other way in.
      const text = err.status !== 404 ? plainError(err, true).message
        : testnet() ? 'Wallet sign-in is unavailable right now. Try again later.' : 'Wallet sign-in is not available yet. Continue with A Network instead.';
      setStatus('p2p-connect-status', text || 'ANET Core Wallet did not connect.', 'error');
      return false;
    } finally {
      ui.connecting = false;
      renderAccount();
    }
  }

  async function disconnectWallet() {
    const session = walletSession();
    forgetWallet();
    setStatus('p2p-connect-status', '');
    signedOut();
    if (session) await p2pFetch('/wallet/logout', {}, session.token).catch(() => {});
  }

  async function connectOrInstall() {
    if (signedIn()) return true;
    if (root.anet) return connectWallet();
    notify('Install ANET Core Wallet, then reload this page.', 'info', 6000);
    return false;
  }

  /**
   * Wallet mode: the lock and its fee must be signed by the session's wallet, so ANET Core Wallet must hold it,
   * and it becomes the DEX's signer (dex.js) instead of any other.
   */
  async function useCoreWallet(wallet) {
    const current = root.anet ? String((await root.anet.getAddress()) || '').toUpperCase() : '';
    if (current !== wallet) throw new Error(`Switch ANET Core Wallet to ${short(wallet)}, then try again.`);
    if (testnet() || typeof state === 'undefined' || !state.anetWallet) return; // the testnet's locks are signed here, not by dex.js
    if (!(state.anetWallet.viaExtension && state.anetWallet.address === wallet) && typeof connectAnetExtension === 'function') await connectAnetExtension();
    if (!(state.anetWallet.viaExtension && state.anetWallet.address === wallet)) throw new Error('Connect ANET Core Wallet as your DEX wallet, then try again.');
  }

  function signedOut() {
    ui.me = null;
    ui.trades = [];
    ui.spendable = null;
    renderMine();
    renderOffers();
  }

  function bindWallets() {
    if (root.anet && typeof root.anet.on === 'function' && !ui.anetBound) {
      ui.anetBound = true;
      root.anet.on('accountsChanged', (accounts) => {
        const session = walletMode() && walletSession();
        if (session && String((accounts && accounts[0]) || '').toUpperCase() !== session.wallet) {
          disconnectWallet();
          notify('ANET Core Wallet changed wallets. Connect again to trade.', 'info', 6000);
        }
      });
    }
    if (root.AnetEvmWallets && typeof root.AnetEvmWallets.on === 'function' && !ui.evmBound) {
      ui.evmBound = true;
      root.AnetEvmWallets.on('accountsChanged', (accounts) => {
        ui.evm = accounts && accounts[0] ? String(accounts[0]).toLowerCase() : null;
        renderMine();
      });
    }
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

  // Live only while the API's trading object names this network, its pinned contract and (when it lists them) its pinned
  // tokens; mainnet's names no network.
  const live = () => Boolean(ui.trading && ui.trading.open && !ui.trading.suspended)
    && String(ui.trading.swap_contract).toLowerCase() === NET.swap && String(ui.trading.network || 'mainnet') === NET.id
    && NET.assets.every((a) => !ui.trading.tokens || !ui.trading.tokens[a] || String(ui.trading.tokens[a]).toLowerCase() === NET.tokens[a])
    && ui.height + 1 >= NET.aip5;

  /* ── Secrets: kept in this browser until the claim ── */

  function secrets(key = NET.secretsKey) {
    try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (_) { return {}; }
  }
  function saveSecret(hashlock, fields, key = NET.secretsKey) {
    const all = secrets(key);
    all[hashlock] = { ...(all[hashlock] || {}), ...fields, hashlock };
    localStorage.setItem(key, JSON.stringify(all));
  }
  async function newSecret() {
    const bytes = root.crypto.getRandomValues(new Uint8Array(32));
    const hashlock = hexOf(new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes)));
    return { secret: hexOf(bytes), hashlock };
  }
  function downloadSecret(hashlock) {
    const record = secrets()[hashlock];
    if (!record) return;
    // A testnet secret file says so, and is imported back into the testnet's secrets.
    const network = testnet() ? { network: NET.id } : {};
    const blob = new Blob([JSON.stringify({ kind: 'anet-p2p-secret', ...record, ...network }, null, 2)], { type: 'application/json' });
    const a = doc.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `anet-p2p-${testnet() ? 'testnet-' : ''}secret-${hashlock.slice(0, 8)}.json`;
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
    saveSecret(hashlock, record, (record.network === 'testnet' ? NETWORKS.testnet : NETWORKS.mainnet).secretsKey);
  }

  /* ── BNB Chain (the buyer's wallet: ANET Core Wallet or another browser wallet, see evm-wallets.js) ── */

  const rpc = (method, params) => root.AnetRpc.call(NET.bsc, method, params);
  const bscHex = () => `0x${NET.bsc.toString(16)}`;

  const evmProvider = () => (root.AnetEvmWallets ? root.AnetEvmWallets.provider() : root.ethereum) || null;

  async function evmConnect() {
    const eth = evmProvider();
    if (!eth) throw new Error('Connect ANET Core Wallet (or another BNB Chain wallet) to use BNB Chain.');
    const [from] = await eth.request({ method: 'eth_requestAccounts' });
    const chainId = bscHex();
    if ((await eth.request({ method: 'eth_chainId' })) !== chainId) {
      try {
        await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
      } catch (err) {
        // A wallet that does not know BNB Chain testnet yet (4902) adds it, then switches to it.
        const unknown = err && (err.code === 4902 || (err.data && err.data.originalError && err.data.originalError.code === 4902));
        if (!NET.evmChain || !unknown) throw err;
        await eth.request({ method: 'wallet_addEthereumChain', params: [NET.evmChain] });
        if ((await eth.request({ method: 'eth_chainId' })) !== chainId) await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
      }
    }
    ui.evm = String(from).toLowerCase();
    return ui.evm;
  }

  /** The wallet's BNB Chain account, shown on the page: `quiet` keeps a refused connection silent. */
  async function connectEvm(quiet) {
    try {
      await evmConnect();
    } catch (err) {
      if (!quiet) throw err;
    }
    renderMine(); // the payout check of My trades depends on it too
    return ui.evm;
  }

  /** The BNB Chain account the wallet already shares with this site, without asking. */
  async function readEvm() {
    const eth = evmProvider();
    if (!eth || ui.evm) return;
    try {
      const [account] = await eth.request({ method: 'eth_accounts' });
      if (account) ui.evm = String(account).toLowerCase();
    } catch (_) { /* not shared yet */ }
    renderMine();
  }

  async function sendTx(from, to, data) {
    await rpc('eth_call', [{ from, to, data }, 'latest']); // refuses a transaction that would revert
    // On the testnet the transaction names its chain, so a wallet switched back to BNB Chain meanwhile refuses it.
    const hash = await evmProvider().request({ method: 'eth_sendTransaction', params: [{ from, to, data, ...(testnet() ? { chainId: bscHex() } : {}) }] });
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
    return decodeLock(await rpc('eth_call', [{ to: NET.swap, data: SEL.getLock + word(id) }, 'latest']));
  }

  /* ── Layout ── */

  function mount() {
    ui.mounted = true;
    $('p2p-mount').innerHTML = `
      <div class="token-studio-heading p2p-heading">
        <div class="p2p-heading-main">
          <div class="p2p-title">
            <h2>P2P ${tip('tip-p2p', 'About P2P')}</h2>
            ${langPicker()}
          </div>
          <p><span${fixed('ANET (L1) for USDT or wANET.')}>${H('ANET (L1) for USDT or wANET.')}</span> <a href="guide/#p2p"${fixed('Guide')}>${H('Guide')}</a></p>
        </div>
        <div class="p2p-open">
          ${netSwitch()}
          <span class="pill amber" id="p2p-state">${H('Not open yet')}</span>
          <span class="p2p-eta" id="p2p-eta" hidden><span id="p2p-eta-date"></span> ${tip('tip-p2p-eta', 'About the estimated date')}</span>
        </div>
      </div>

      <div class="p2p-testnet" id="p2p-testnet" role="note"${testnet() ? '' : ' hidden'}>
        <p class="p2p-testnet-text"><span${fixed('Testnet: practice only, tokens have no value')}>${H('Testnet: practice only, tokens have no value')}</span></p>
        <button class="btn btn-outline btn-sm" type="button" id="p2p-faucet" data-p2p="faucet"${fixed('Get test tokens')}>${H('Get test tokens')}</button>
        <div class="swap-status" id="p2p-faucet-status" role="status" aria-live="polite"></div>
      </div>

      <section class="card" aria-label="${esc(T('Your wallet'))}" data-p2p-aria="Your wallet">
        <div class="card-body">
          <div id="p2p-account"></div>
          <div class="swap-status" id="p2p-connect-status" role="status" aria-live="polite"></div>
        </div>
      </section>

      <div class="p2p-bar">
        <div class="p2p-tabs" role="tablist" aria-label="${esc(T('Buy or sell'))}" data-p2p-aria="Buy or sell">
          <button class="p2p-side active" type="button" role="tab" id="p2p-tab-buy" aria-selected="true" aria-controls="p2p-view-buy"${fixed('Buy')}>${H('Buy')}</button>
          <button class="p2p-side" type="button" role="tab" id="p2p-tab-sell" aria-selected="false" aria-controls="p2p-view-sell"${fixed('Sell')}>${H('Sell')}</button>
        </div>
        <div class="p2p-bar-end">
          <span class="p2p-coin"><img src="assets/img/tokens/anet.png" width="24" height="24" alt="">ANET (L1)</span>
          ${tip('tip-p2p-swap', 'How the swap settles')}
          <button class="btn btn-ghost btn-sm" type="button" id="p2p-refresh" title="${esc(T('Refresh'))}" aria-label="${esc(T('Refresh offers'))}" data-p2p-title="Refresh" data-p2p-aria="Refresh offers">↻</button>
        </div>
      </div>

      <section class="card p2p-market" id="p2p-view-buy" role="tabpanel" aria-labelledby="p2p-tab-buy">
        <div class="p2p-filters">
          <label class="p2p-filter p2p-filter-amount"><span class="form-label"${fixed('Amount (ANET)')}>${H('Amount (ANET)')}</span><input class="form-input" id="p2p-f-amount" inputmode="decimal" autocomplete="off" placeholder="0.00"></label>
          <label class="p2p-filter"><span class="form-label"${fixed('Pay with')}>${H('Pay with')}</span><select class="form-input" id="p2p-f-asset">${payOptions()}</select></label>
          <label class="p2p-filter"><span class="form-label"${fixed('Sort by')}>${H('Sort by')}</span><select class="form-input" id="p2p-f-sort">${sortOptions()}</select></label>
        </div>
        <div class="p2p-table">
          <div class="p2p-thead" aria-hidden="true"><span${fixed('Seller')}>${H('Seller')}</span><span${fixed('Price')}>${H('Price')}</span><span><span${fixed('Available')}>${H('Available')}</span> / <span${fixed('Limit')}>${H('Limit')}</span></span><span${fixed('Pay with')}>${H('Pay with')}</span><span></span></div>
          <ul class="p2p-list" id="p2p-offers"><li class="table-empty">${H('Loading offers…')}</li></ul>
        </div>
        <form class="token-form p2p-buy-form" id="p2p-buy" hidden>
            <div class="p2p-buy-head"><h3 class="card-title" id="p2p-buy-title">${H('Buy')}</h3><button class="btn btn-ghost btn-sm" type="button" id="p2p-buy-close"${fixed('Close')}>${H('Close')}</button></div>
            <div class="p2p-row">
              <label class="form-group"><span class="form-label">ANET (L1)</span><input class="form-input" id="p2p-buy-amount" inputmode="decimal" autocomplete="off" required><span class="p2p-sub" id="p2p-buy-range"></span></label>
              <label class="form-group"><span class="form-label"${fixed('Pay with')}>${H('Pay with')}</span><select class="form-input" id="p2p-buy-asset"></select></label>
            </div>
            <p class="p2p-total"><span${fixed('You pay')}>${H('You pay')}</span> <strong id="p2p-buy-total" dir="ltr">—</strong> ${tip('tip-p2p-fee', 'About the P2P fee')}</p>
            <p class="p2p-sub" id="p2p-buy-from" hidden></p>
            <div class="swap-status" id="p2p-buy-status" role="status" aria-live="polite"></div>
            <button class="btn btn-primary btn-full" type="submit" id="p2p-buy-btn"${fixed('Buy')}>${H('Buy')}</button>
        </form>
      </section>

      <section class="card" id="p2p-view-sell" role="tabpanel" aria-labelledby="p2p-tab-sell" hidden>
        <div class="card-header"><h2 class="card-title"><span${fixed('Sell ANET (L1)')}>${H('Sell ANET (L1)')}</span> ${tip('tip-p2p-sell', 'About selling')}</h2></div>
        <form class="card-body token-form" id="p2p-sell">
          <p class="token-form-note" id="p2p-sell-note" hidden></p>
          <div class="p2p-row">
            <label class="form-group"><span class="form-label">ANET (L1)</span><input class="form-input" id="p2p-sell-amount" inputmode="decimal" autocomplete="off" required></label>
            <label class="form-group"><span class="form-label"${fixed('Paid in')}>${H('Paid in')}</span><select class="form-input" id="p2p-sell-asset">${sellOptions()}</select></label>
          </div>
          <label class="form-group"><span class="form-label" id="p2p-sell-price-lbl">${H('USD per ANET')}</span><input class="form-input" id="p2p-sell-price" inputmode="decimal" autocomplete="off" required></label>
          <p class="p2p-sub"><span${fixed('wANET now')}>${H('wANET now')}</span> <span id="p2p-ref" dir="ltr">—</span> ${tip('tip-p2p-price', 'About the reference price')}</p>
          <div class="form-group">
            <span class="form-label"><span${fixed('Paid to')}>${H('Paid to')}</span> ${tip('tip-p2p-payout', 'About the payout account')}</span>
            <select class="form-input" id="p2p-sell-payout" aria-label="${esc(T('Paid to'))}" data-p2p-aria="Paid to" hidden></select>
            <div class="p2p-payto" id="p2p-sell-to"></div>
          </div>
          <div class="swap-status" id="p2p-sell-status" role="status" aria-live="polite"></div>
          <button class="btn btn-primary btn-full" type="submit" id="p2p-sell-btn">${H('Publish')}</button>
          <button class="btn btn-outline btn-full" type="button" id="p2p-sell-close"${fixed('Close my offer')} hidden>${H('Close my offer')}</button>
        </form>
      </section>

      <section class="card" id="p2p-trades-card" aria-labelledby="p2p-trades-title" hidden>
        <div class="card-header">
          <h2 class="card-title" id="p2p-trades-title"><span${fixed('My trades')}>${H('My trades')}</span> ${tip('tip-p2p-trades', 'About your trades')}</h2>
          <label class="btn btn-ghost btn-sm p2p-import"><span${fixed('Import secret')}>${H('Import secret')}</span><input type="file" id="p2p-import" accept="application/json" hidden></label>
        </div>
        <div class="card-body"><ul class="p2p-trades" id="p2p-trades"></ul></div>
      </section>`;

    const pick = $('p2p-lang');
    if (pick && typeof pick.addEventListener === 'function') pick.addEventListener('change', () => changeLanguage(pick.value));
    $('p2p-mount').addEventListener('click', (e) => {
      const el = e.target.closest('[data-p2p]');
      if (!el) return;
      const action = el.dataset.p2p;
      if (action === 'connect') connectWallet();
      else if (action === 'disconnect') disconnectWallet();
      else if (action === 'account') { if (typeof continueWithAnetwork === 'function') continueWithAnetwork(); }
      else if (action === 'evm') connectEvm(false).catch((err) => notify(err.message || 'BNB Chain did not connect.', 'error', 6000));
      else if (action === 'mainnet' || action === 'testnet') setNetwork(action);
      else if (action === 'faucet') getTestTokens();
    });
    $('p2p-tab-buy').addEventListener('click', () => setView('buy'));
    $('p2p-tab-sell').addEventListener('click', () => setView('sell'));
    $('p2p-refresh').addEventListener('click', () => refresh());
    $('p2p-f-amount').addEventListener('input', (e) => { ui.filter.amount = e.target.value; renderOffers(); });
    $('p2p-f-asset').addEventListener('change', (e) => { ui.filter.asset = e.target.value; renderOffers(); });
    $('p2p-f-sort').addEventListener('change', (e) => { ui.filter.sort = e.target.value; renderOffers(); });
    $('p2p-buy-close').addEventListener('click', closeBuy);
    $('p2p-buy-amount').addEventListener('input', renderTotal);
    $('p2p-buy-asset').addEventListener('change', renderTotal);
    $('p2p-buy').addEventListener('submit', buy);
    $('p2p-sell-asset').addEventListener('change', renderPriceUnit);
    $('p2p-sell').addEventListener('submit', sell);
    $('p2p-sell-close').addEventListener('click', closeOffer);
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
    bindWallets();
    // ANET Core Wallet may announce itself after this tab opened.
    if (typeof root.addEventListener === 'function') root.addEventListener('anet#initialized', () => { bindWallets(); renderAccount(); }, { once: true });
  }

  const sellOptions = () => NET.assets.map((a) => `<option value="${a}">${esc(NET.label[a])}</option>`).join('');
  // The offers list's filters: any payment token or one; the lowest price first, the most ANET, the newest.
  const shortLabel = (a) => String(NET.label[a] || a).replace(/ \(BNB Chain\)$/, '');
  const payOptions = () => `<option value=""${fixed('All')}>${H('All')}</option>${NET.assets.map((a) => `<option value="${a}">${esc(shortLabel(a))}</option>`).join('')}`;
  const sortOptions = () => [['price', 'Price'], ['amount', 'Available'], ['new', 'Newest']]
    .map(([v, s]) => `<option value="${v}"${ui.filter.sort === v ? ' selected' : ''}${fixed(s)}>${H(s)}</option>`).join('');
  const NET_NAMES = Object.freeze({ mainnet: 'Mainnet', testnet: 'Testnet' });
  function netSwitch() {
    const buttons = Object.keys(NETWORKS).map((id) => `<button class="p2p-net-btn" type="button" id="p2p-net-${id}" data-p2p="${id}" aria-pressed="${NET.id === id}"${fixed(NET_NAMES[id])}>${H(NET_NAMES[id])}</button>`);
    return `<span class="p2p-net"><span class="p2p-net-switch" role="group" aria-label="${esc(T('Network'))}" data-p2p-aria="Network">${buttons.join('')}</span>${tip('tip-p2p-net', 'About the testnet')}</span>`;
  }

  /* ── Network: Mainnet or Testnet, remembered in this browser ── */

  function startNetwork() {
    let saved = null;
    try { saved = root.localStorage.getItem(NET_KEY); } catch (_) { /* storage blocked: mainnet */ }
    NET = saved === 'testnet' ? NETWORKS.testnet : NETWORKS.mainnet;
    R = RULES[NET.id];
  }
  /** The switch, and the testnet's banner with its faucet while the testnet is chosen. */
  function renderNetwork() {
    for (const id of Object.keys(NETWORKS)) $(`p2p-net-${id}`).setAttribute('aria-pressed', String(NET.id === id));
    $('p2p-testnet').hidden = !testnet();
    $('p2p-faucet').disabled = Boolean(ui.faucetBusy);
  }
  /** Another network: nothing carries over (offers, wallet session, trades, secrets); each keeps its own. */
  function setNetwork(id) {
    const next = NETWORKS[id];
    if (!next || next === NET || ui.busy || ui.connecting || ui.faucetBusy) return;
    NET = next;
    R = RULES[next.id];
    try { root.localStorage.setItem(NET_KEY, next.id); } catch (_) { /* not remembered */ }
    Object.assign(ui, {
      offers: [], offersOk: false, marketLoaded: false, trading: null, height: 0, me: null, trades: [], buying: null, spendable: null,
      sellFilled: null, l1Secrets: {}, tried: new Set(),
    });
    for (const status of ['p2p-connect-status', 'p2p-buy-status', 'p2p-sell-status', 'p2p-faucet-status']) setStatus(status, '');
    $('p2p-buy').hidden = true;
    $('p2p-offers').hidden = false;
    $('p2p-view-buy').setAttribute('data-buying', 'false');
    $('p2p-offers').innerHTML = `<li class="table-empty">${H('Loading offers…')}</li>`;
    ui.filter.asset = '';
    $('p2p-f-asset').innerHTML = payOptions();
    $('p2p-sell-asset').innerHTML = sellOptions();
    $('p2p-sell-amount').value = '';
    $('p2p-sell-price').value = '';
    renderNetwork();
    renderStatus();
    renderPriceUnit();
    renderMine();
    return refresh();
  }

  /* ── Testnet: test tokens from the faucets, for the wallets connected here ── */

  /** 'sent', 'limit' (already given: Layer 1's once a year per wallet, BNB Chain's once a day) or 'down'. */
  async function askFaucet(url, body) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (res.ok) return 'sent';
      const data = await res.json().catch(() => ({}));
      return res.status === 429 || /limit|cap|already/.test(String(data.error || '')) ? 'limit' : 'down';
    } catch (_) {
      return 'down';
    }
  }
  /** Testnet: a buyer short of `need` of `token` or of tBNB for fees gets its test tokens first (once a day), then goes on. */
  async function ensureTestFunds(from, token, need) {
    const enough = async () => {
      const [units, wei] = await Promise.all([rpc('eth_call', [{ to: token, data: SEL.balanceOf + word(from) }, 'latest']), rpc('eth_getBalance', [from, 'latest'])]);
      return BigInt(units) >= need && BigInt(wei) >= 2n * 10n ** 14n; // 0.0002 tBNB: an approval and a lock
    };
    if (await enough()) return;
    setStatus('p2p-buy-status', 'Sending test tokens…');
    const got = await askFaucet(NET.faucets.bsc, { evm_address: from });
    if (got === 'down') throw new Error('The faucet is not available right now. Try again later.');
    for (let i = 0; i < 30; i++) {
      await sleep(3000);
      if (await enough()) return;
    }
    throw new Error(got === 'limit' ? 'You already got test tokens. Try again tomorrow.' : 'Test tokens sent. They arrive shortly.');
  }

  async function getTestTokens() {
    if (!testnet() || ui.faucetBusy) return;
    const net = NET;
    ui.faucetBusy = true;
    renderNetwork();
    try {
      setStatus('p2p-faucet-status', 'Sending test tokens…');
      const session = walletSession();
      let wallet = session ? session.wallet : '';
      if (!wallet) {
        if (!root.anet) throw new Error('Install ANET Core Wallet, then reload this page.');
        const connected = await root.anet.connect();
        wallet = String((connected && connected.address) || (await root.anet.getAddress()) || '').toUpperCase();
        if (!ANET_ADDRESS.test(wallet)) throw new Error('ANET Core Wallet shared no wallet.');
      }
      const evm = await evmConnect(); // BNB Chain testnet in the wallet, for its tUSDT and tBNB
      const got = await Promise.all([askFaucet(net.faucets.l1, { address: wallet }), askFaucet(net.faucets.bsc, { evm_address: evm })]);
      if (net !== NET) return;
      if (got.includes('sent')) setStatus('p2p-faucet-status', 'Test tokens sent. They arrive shortly.', 'success');
      else if (got.includes('limit')) setStatus('p2p-faucet-status', 'You already got test tokens. Try again tomorrow.');
      else setStatus('p2p-faucet-status', 'The faucet is not available right now. Try again later.', 'error');
      renderMine();
    } catch (err) {
      if (net === NET) setStatus('p2p-faucet-status', err.message || 'The faucet is not available right now. Try again later.', 'error');
    } finally {
      ui.faucetBusy = false;
      renderNetwork();
    }
  }

  function setView(view) {
    for (const v of ['buy', 'sell']) {
      const on = v === view;
      const tab = $(`p2p-tab-${v}`);
      tab.className = `p2p-side${on ? ' active' : ''}`;
      tab.setAttribute('aria-selected', String(on));
      $(`p2p-view-${v}`).hidden = !on;
    }
  }

  /* ── Loading ── */

  async function loadMarket() {
    const net = NET;
    const [offers, health, price] = await Promise.allSettled([
      fetch(`${net.api}/offers`).then((r) => (r.ok ? r.json() : Promise.reject(new Error('offers')))),
      l1Get('/health'),
      root.AnetWanet
        ? fetch(`https://api.dexscreener.com/latest/dex/pairs/bsc/${root.AnetWanet.PAIR}`).then((r) => r.json()).then((j) => root.AnetWanet.pairStats(j))
        : Promise.resolve(null),
    ]);
    if (net !== NET) return; // the network changed meanwhile
    if (offers.status === 'fulfilled') {
      ui.offers = offers.value.offers || [];
      ui.trading = offers.value.trading || null;
    }
    if (health.status === 'fulfilled' && health.value) ui.height = Number(health.value.latest_block_height) || 0;
    if (price.status === 'fulfilled' && price.value) ui.price = price.value;
    if (!ui.etaLoad && !testnet() && ui.height && ui.height + 1 < AIP5_HEIGHT) ui.etaLoad = loadEta().then(renderStatus, () => { ui.etaLoad = null; });
    ui.offersOk = offers.status === 'fulfilled';
    ui.marketLoaded = true;
    renderStatus();
    renderOffers();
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

  async function loadMine() {
    if (!signedIn()) {
      ui.me = null;
      ui.trades = [];
      ui.spendable = null;
      renderMine();
      return;
    }
    const net = NET;
    try {
      const [me, trades] = await Promise.all([api('/me'), api('/trades/mine')]);
      if (net !== NET) return; // the network changed meanwhile
      ui.me = me;
      ui.trades = trades.trades || [];
      if (walletMode() && me.wallet && root.AnetUI) {
        // Wallet mode sells spendable (unlocked) ANET (L1) only: read from Layer 1, not from the API.
        const account = await l1Get(`/accounts/${encodeURIComponent(me.wallet)}`).catch(() => null);
        ui.spendable = account ? Math.max(0, Math.floor(Number(root.AnetUI.balances(account).spendable) || 0)) : null;
      }
      await readL1Secrets();
    } catch (err) {
      if (net !== NET) return;
      notify(err.message || 'Could not load your P2P account.', 'error', 5000);
    }
    renderMine();
    renderOffers();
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
      for (const base of [NET.l1, ...NET.followers]) {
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
      pill.textContent = T('Live');
      pill.className = 'pill live green';
    } else if (ui.trading && ui.trading.open && ui.trading.suspended) {
      pill.textContent = T('New trades paused');
      pill.className = 'pill amber';
    } else if (testnet()) {
      pill.textContent = T('Not open yet'); // the testnet's API is not answering, or not open
      pill.className = 'pill amber';
    } else {
      // Owner amendment (28 Dec 2026): it opens by itself at block 60,000 once its readiness review has passed.
      const review = Boolean(ui.trading && ui.trading.review), reached = ui.height + 1 >= AIP5_HEIGHT;
      pill.textContent = T(review ? (reached ? 'Opens after its readiness review' : 'Opens at block 60,000 after review') : reached ? 'Opening at block 60,000' : 'Opens at block 60,000');
      pill.className = 'pill amber';
    }
    const eta = !testnet() && ui.height + 1 < AIP5_HEIGHT ? ui.eta : null;
    $('p2p-eta').hidden = !eta;
    if (eta) {
      $('p2p-eta-date').textContent = T('Estimated {date}', { date: new Date(eta.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) });
      const detail = $('p2p-eta-detail'); // in the tip, dex.html
      if (detail) {
        detail.textContent = T('{blocks} blocks to go × {minutes} minutes, the average block time of the last {window} blocks.', {
          blocks: eta.blocks.toLocaleString('en-US'), minutes: (eta.msPerBlock / 60000).toFixed(1), window: ETA_WINDOW.toLocaleString('en-US'),
        });
      }
    }
    // Sellers type their own price: wANET's price is shown for comparison, never filled in as the price of native ANET.
    $('p2p-ref').textContent = ui.price && root.AnetWanet ? root.AnetWanet.fmtUsd(ui.price.priceUsd) : '—';
  }

  // The price per ANET (L1): USD (paid in USDT) first, else wANET; under it the wANET price of an offer taking both and,
  // on mainnet, how far the USD price is from wANET's market price.
  function priceText(offer) {
    const usd = offer.price_usd != null ? `$${esc(Number(offer.price_usd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 }))}` : '';
    const wanet = offer.price_wanet != null && offer.assets.includes('WANET') ? `${esc(offer.price_wanet)} ${esc(shortLabel('WANET'))}` : '';
    let sub = usd ? wanet : '';
    if (usd && ui.price && !testnet()) {
      const diff = (Number(offer.price_usd) / ui.price.priceUsd - 1) * 100;
      if (Number.isFinite(diff)) sub += `${sub ? ' ' : ''}<span class="p2p-diff">${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)}%</span>`;
    }
    return `<span class="p2p-price">${ltr(usd || wanet)}</span>${sub ? `<span class="p2p-sub">${ltr(sub)}</span>` : ''}`;
  }

  const bigCmp = (x, y) => { const a = BigInt(x), b = BigInt(y); return a > b ? 1 : a < b ? -1 : 0; };
  /** The offers the filters keep: an amount within the offer's limits, a payment token; then the chosen order. */
  function shownOffers() {
    const f = ui.filter;
    const ants = toUnits(f.amount, 8);
    const list = ui.offers.filter((o) => (!f.asset || (o.assets.includes(f.asset) && NET.assets.includes(f.asset)))
      && (!ants || (ants >= BigInt(o.min_ants) && ants <= BigInt(o.amount_ants))));
    if (f.sort === 'amount') list.sort((a, b) => bigCmp(b.amount_ants, a.amount_ants));
    else if (f.sort === 'new') list.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
    else if (f.asset === 'WANET') list.sort((a, b) => Number(a.price_wanet) - Number(b.price_wanet));
    return list; // else the API's order: the lowest USD price first
  }

  // A seller's mark: the wallet's last two characters on a colour of its own.
  const hueOf = (wallet) => parseInt(String(wallet).slice(-6), 16) % 360 || 0;

  function renderOffers() {
    const body = $('p2p-offers');
    if (!ui.marketLoaded) return;
    if (!ui.offersOk && !ui.offers.length) {
      body.innerHTML = `<li class="table-empty">${H('Offers are unavailable right now.')}</li>`;
      return;
    }
    if (!ui.offers.length) {
      body.innerHTML = `<li class="table-empty">${H('No open offers yet.')}</li>`;
      return;
    }
    const list = shownOffers();
    if (!list.length) {
      body.innerHTML = `<li class="table-empty">${H('No offers match.')}</li>`;
      return;
    }
    const mine = ui.me && ui.me.wallet;
    body.innerHTML = list.map((o) => {
      // An older offer listing USDC is bought in USDT or wANET only.
      const assets = o.assets.filter((a) => NET.assets.includes(a));
      const action = o.seller_wallet === mine
        ? `<span class="pill">${H('Yours')}</span>`
        : `<button class="btn btn-sm p2p-buy-btn" type="button" data-buy="${esc(o.id)}"${live() && assets.length ? '' : ' disabled'}>${H('Buy')}</button>`;
      const count = (n) => Number(n).toLocaleString('en-US');
      const record = [o.trades == null ? '' : H('Trades done: {count}', { count: count(o.trades) }), H('Sessions: {count}', { count: count(o.sessions || 0) })].filter(Boolean).join(' · ');
      return `
        <li class="p2p-offer">
          <div class="p2p-o-seller">
            <span class="p2p-avatar" style="--av-h:${hueOf(o.seller_wallet)}" aria-hidden="true">${esc(String(o.seller_wallet).slice(-2))}</span>
            <span class="p2p-o-who"><a class="p2p-o-name" href="${NET.account(o.seller_wallet)}" target="_blank" rel="noopener" title="${esc(o.seller_wallet)}" dir="ltr">${esc(short(o.seller_wallet))}</a><span class="p2p-sub">${record}</span></span>
          </div>
          <div class="p2p-o-price">${priceText(o)}</div>
          <div class="p2p-o-avail">
            <span><span class="p2p-o-k">${H('Available')}</span> <b dir="ltr">${esc(anet(o.amount_ants, 4))} ANET</b></span>
            <span class="p2p-sub"><span class="p2p-o-k">${H('Limit')}</span> ${H('{min} to {max} ANET', { min: anet(o.min_ants, 4), max: anet(o.amount_ants, 4) })}</span>
          </div>
          <div class="p2p-o-pay p2p-asset-chips">${assets.map((a) => assetChipHtml(a, NET.label)).join('')}</div>
          <div class="p2p-o-act">${action}</div>
        </li>`;
    }).join('');
  }

  async function startBuy(id) {
    const offer = ui.offers.find((o) => o.id === id);
    if (!offer) return;
    if (!signedIn() && !(await connectOrInstall())) return;
    ui.buying = offer;
    $('p2p-buy-asset').innerHTML = offer.assets.filter((a) => NET.assets.includes(a)).map((a) => `<option value="${a}">${esc(NET.label[a])}</option>`).join('');
    $('p2p-buy-amount').value = anet(offer.min_ants).replace(/,/g, '');
    renderBuyHead();
    setStatus('p2p-buy-status', '');
    $('p2p-offers').hidden = true;
    $('p2p-view-buy').setAttribute('data-buying', 'true');
    $('p2p-buy').hidden = false;
    renderTotal();
    $('p2p-buy-amount').focus();
  }

  // The offer being bought: its seller, its range and the paying account.
  function renderBuyHead() {
    const offer = ui.buying;
    if (!offer) return;
    $('p2p-buy-title').textContent = T('Buy from {seller}', { seller: short(offer.seller_wallet) });
    $('p2p-buy-range').textContent = T('{min} to {max}', { min: anet(offer.min_ants, 4), max: anet(offer.amount_ants, 4) });
    $('p2p-buy-from').textContent = ui.evm ? T('From {account} · BNB Chain', { account: short(ui.evm) }) : '';
    $('p2p-buy-from').hidden = !ui.evm;
  }

  function closeBuy() {
    ui.buying = null;
    $('p2p-buy').hidden = true;
    $('p2p-offers').hidden = false;
    $('p2p-view-buy').setAttribute('data-buying', 'false');
  }

  function renderTotal() {
    const offer = ui.buying;
    if (!offer) return;
    const ants = toUnits($('p2p-buy-amount').value, 8);
    const asset = $('p2p-buy-asset').value;
    const units = ants ? payment(offer, asset, ants) : null;
    const inRange = ants && ants >= BigInt(offer.min_ants) && ants <= BigInt(offer.amount_ants);
    $('p2p-buy-total').textContent = units == null ? '—' : `${fromUnits(withFee(units), 18, 6)} ${NET.label[asset]}`;
    $('p2p-buy-range').className = `p2p-sub${ants && !inRange ? ' p2p-warn' : ''}`;
    $('p2p-buy-btn').disabled = !inRange || !live() || ui.busy;
  }

  function renderMine() {
    renderAccount();
    renderSell();
    renderTrades();
  }

  /** The wallets in use, or the one way in: Connect ANET Core Wallet (Install when it is missing). */
  function renderAccount() {
    const box = $('p2p-account');
    const account = auth();
    const session = account ? null : walletSession();
    if (!account && !session) {
      const main = root.anet
        ? `<button class="btn btn-primary" type="button" data-p2p="connect"${ui.connecting ? ' disabled' : ''}>${H('Connect ANET Core Wallet')}</button>`
        : `<a class="btn btn-primary" href="${CORE_WALLET_STORE}" target="_blank" rel="noopener noreferrer">${H('Install ANET Core Wallet')}</a>`;
      box.innerHTML = `
        <div class="p2p-connect">${main}${tip('tip-p2p-connect', 'About ANET Core Wallet')}</div>
        ${testnet() ? '' : `<p class="p2p-alt">${H('or')} <button class="link-btn" type="button" data-p2p="account">${H('Continue with A Network')}</button></p>`}`;
      return;
    }
    const wallet = session ? session.wallet : ui.me ? ui.me.wallet || '' : null;
    const l1 = wallet
      ? `<a class="addr" href="${NET.account(wallet)}" target="_blank" rel="noopener" title="${esc(wallet)}" dir="ltr">${esc(short(wallet))}</a>`
      : `<span class="p2p-sub">${wallet == null ? '…' : H('No ANET wallet yet')}</span>`;
    const spendable = session && ui.spendable != null ? `<span class="p2p-sub">${H('{amount} spendable', { amount: anet(ui.spendable, 4) })}</span>` : '';
    const evm = ui.evm
      ? `<span class="addr" title="${esc(ui.evm)}" dir="ltr">${esc(short(ui.evm))}</span>`
      : `<button class="btn btn-outline btn-sm" type="button" data-p2p="evm">${H('Connect')}</button>`;
    box.innerHTML = `
      <div class="p2p-me">
        <dl class="p2p-me-rows">
          <div><dt>ANET (L1)</dt><dd>${l1}${spendable}</dd></div>
          <div><dt>BNB Chain</dt><dd>${evm}</dd></div>
        </dl>
        ${session ? `<button class="btn btn-ghost btn-sm" type="button" data-p2p="disconnect">${H('Disconnect')}</button>` : ''}
      </div>`;
  }

  function renderPriceUnit() {
    $('p2p-sell-price-lbl').textContent = T($('p2p-sell-asset').value === 'WANET' ? 'wANET per ANET' : 'USD per ANET');
  }

  /** Fills the form once with the seller's live offer, to update it. */
  function fillSell(offer) {
    if (!offer || ui.sellFilled === offer.id) return;
    ui.sellFilled = offer.id;
    const assets = Array.isArray(offer.assets) ? offer.assets : [];
    const asset = assets.includes('USDT') && offer.price_usd != null ? 'USDT' : 'WANET';
    $('p2p-sell-asset').value = asset;
    $('p2p-sell-amount').value = anet(offer.amount_ants).replace(/,/g, '');
    $('p2p-sell-price').value = String((asset === 'USDT' ? offer.price_usd : offer.price_wanet) ?? '');
    renderPriceUnit();
  }

  function renderSell() {
    const me = ui.me;
    const walletOnly = walletMode();
    const note = $('p2p-sell-note');
    const button = $('p2p-sell-btn');
    const payout = $('p2p-sell-payout');
    const to = $('p2p-sell-to');
    const say = (html) => { note.innerHTML = html; note.hidden = !html; };
    $('p2p-sell-close').hidden = !(me && me.offer);
    button.textContent = T(me && me.offer ? 'Update' : 'Publish');
    if (!me) {
      payout.hidden = true;
      to.hidden = false;
      to.innerHTML = `<span class="p2p-sub">${signedIn() ? '…' : H('Connect your wallet first')}</span>`;
      say('');
      button.disabled = false;
      return;
    }
    const linked = me.payout_addresses || [];
    payout.hidden = walletOnly;
    to.hidden = !walletOnly;
    if (walletOnly) {
      // Shown, never typed: the BNB Chain account connected in this browser.
      to.innerHTML = ui.evm
        ? `<span class="addr" title="${esc(ui.evm)}" dir="ltr">${esc(short(ui.evm))}</span>`
        : `<button class="btn btn-outline btn-sm" type="button" data-p2p="evm">${H('Connect BNB Chain')}</button>`;
    } else {
      // Keeps the seller's choice across refreshes; else the offer's address, else the first linked wallet.
      const chosen = payout.value;
      payout.innerHTML = linked.length
        ? linked.map((a) => `<option value="${esc(a)}">${esc(short(a))}</option>`).join('')
        : `<option value="">${H('Link one in the Member Portal')}</option>`;
      payout.value = linked.includes(chosen) ? chosen : me.offer && linked.includes(me.offer.payout_address) ? me.offer.payout_address : linked[0] || '';
    }
    if (!me.can_sell) say(H(!me.wallet ? 'Create your ANET wallet in the A Network app first.' : walletOnly ? 'No spendable ANET (L1) to sell.' : 'No ANET (L1) to sell yet.'));
    else if (!walletOnly && !linked.length) say(HM('Link a payout wallet in the <a href="/portal.html">Member Portal</a>.'));
    else if (me.offer) say(H('Your offer: {amount} ANET (L1) left', { amount: anet(me.offer.amount_ants, 4) }));
    else say('');
    button.disabled = !me.can_sell || (!walletOnly && !linked.length);
    fillSell(me.offer);
  }

  const OTHER_PAYOUT = 'This trade pays another address. Do not approve it.';

  /**
   * The seller's own payout addresses for `trade`, lower case: in wallet mode the BNB Chain account connected in this
   * browser (null until one is), in account mode the payout address of the trade's offer, or, once that offer is
   * gone, the account's linked payout wallets. Never the trade's own copy, which comes from the API.
   */
  function ownPayouts(trade) {
    if (walletMode()) return ui.evm ? [ui.evm] : null;
    const me = ui.me || {};
    const offer = (me.offer && String(me.offer.id) === String(trade.offer_id) && me.offer)
      || ui.offers.find((o) => String(o.id) === String(trade.offer_id));
    const list = offer && offer.payout_address ? [offer.payout_address] : me.payout_addresses || [];
    return list.map((a) => String(a).toLowerCase());
  }

  // Each trade's state for you; nextStep() says what it needs from you (tip-p2p-trades has the detail).
  const STATUS = {
    paid: { buyer: ['Waiting for seller', 'amber'], seller: ['Buyer paid', 'amber'] },
    locked: { buyer: ['Ready to claim', 'green'], seller: ['Waiting for buyer', 'amber'] },
    claimed: { buyer: ['Received', 'green'], seller: ['Paying you', 'green'] },
    done: { buyer: ['Completed', 'green'], seller: ['Completed', 'green'] },
    cancelled: { buyer: ['Cancelled', 'red'], seller: ['Cancelled', ''] },
    refunded: { buyer: ['Refunded', ''], seller: ['Cancelled', ''] },
  };

  /** What `t` needs from you now: [text, action, button, warn]; [] when nothing. */
  function nextStep(t) {
    const hasSecret = Boolean(secrets()[t.hashlock]);
    if (t.role === 'buyer') {
      if (t.status === 'paid') return hasSecret ? ['Keep your secret file', 'backup', 'Save secret'] : ['Import your secret file'];
      if (t.status === 'locked') return hasSecret ? ['Claim your ANET (L1)', 'claim', 'Claim'] : ['Import your secret file'];
      if (t.status === 'cancelled') return nowS() >= t.bsc_timelock ? ['Get your payment back', 'refund', 'Refund'] : [`Refund from ${when(t.bsc_timelock)}`];
      return [];
    }
    if (t.status === 'paid') {
      const own = ownPayouts(t);
      if (own && !own.includes(String(t.payout_address).toLowerCase())) return [OTHER_PAYOUT, '', '', true];
      return t.bsc_timelock - nowS() >= ACCEPT_WINDOW_S ? ['Approve the lock in your wallet', 'accept', 'Accept'] : ['Too late to accept'];
    }
    if (t.status === 'claimed' && t.keeper_tx) return ['Payment collected']; // the keeper claimed it for the seller
    if (t.status === 'claimed' || (t.status === 'locked' && ui.l1Secrets[t.id])) return ['Collect your payment', 'collect', 'Collect'];
    return [];
  }

  function renderTrades() {
    const card = $('p2p-trades-card');
    const list = $('p2p-trades');
    card.hidden = !signedIn();
    if (card.hidden) {
      list.innerHTML = '';
      return;
    }
    if (!ui.trades.length) {
      list.innerHTML = `<li class="table-empty">${H('No trades yet.')}</li>`;
      return;
    }
    list.innerHTML = ui.trades.map((t) => {
      const [label, tone] = (STATUS[t.status] || {})[t.role] || [t.status, ''];
      const [need, action, text, warn] = nextStep(t);
      const counterpart = t.role === 'buyer' ? H('from {wallet}', { wallet: short(t.seller_wallet) }) : H('to {wallet}', { wallet: short(t.buyer_wallet) });
      const button = action
        ? `<button class="btn ${action === 'backup' ? 'btn-outline' : 'btn-primary'} btn-sm" type="button" data-act="${action}" data-id="${esc(t.id)}">${H(text)}</button>`
        : '';
      return `
        <li class="p2p-trade">
          <div class="p2p-trade-main">
            <strong>${H(t.role === 'buyer' ? 'Buy {amount} ANET (L1)' : 'Sell {amount} ANET (L1)', { amount: anet(t.ants, 4) })}</strong>
            <div class="p2p-sub">${ltr(`${esc(fromUnits(t.token_amount, 18, 4))} ${esc(NET.label[t.asset] || t.asset)}`)} · <span class="nowrap">${counterpart}</span></div>
          </div>
          <span class="pill ${tone}">${H(label)}</span>
          ${need ? `<div class="p2p-next${warn ? ' p2p-warn' : ''}"><span>${H(need)}</span>${button}</div>` : ''}
        </li>`;
    }).join('');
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
      R.quoteTimelock(quote, offer, asset, ants, wallet, nowS());
      if (quote.vesting && !root.confirm(ask('Part of this ANET (L1) is still vesting (AIP-2). It stays locked in your wallet until its unlock dates, which the seller\'s Layer 1 lock will show. Pay for it?'))) {
        setStatus('p2p-buy-status', 'Not paid.');
        return;
      }
      const contract = NET.swap;
      const amount = BigInt(quote.amount);
      const total = withFee(amount);
      const fee = BigInt(await rpc('eth_call', [{ to: contract, data: SEL.feeOf + uint(amount) }, 'latest']));
      if (amount + fee !== total) throw new Error('The swap contract\'s fee differs from the published 0.25%. Nothing was sent.');
      const from = await evmConnect();
      if (testnet()) await ensureTestFunds(from, quote.token, total);
      const balance = BigInt(await rpc('eth_call', [{ to: quote.token, data: SEL.balanceOf + word(from) }, 'latest']));
      if (balance < total) throw new Error(`This wallet has ${fromUnits(balance, 18, 4)} ${NET.label[asset]}; the payment with its 0.25% fee is ${fromUnits(total, 18, 6)}.`);
      const { secret, hashlock } = await newSecret();
      const timelock = R.quoteTimelock(quote, offer, asset, ants, wallet, nowS());
      // Saved before any transaction, so the secret survives a closed tab; claims are checked against it.
      saveSecret(hashlock, { secret, offer_id: offer.id, ants: String(ants), asset, amount: quote.amount, token: quote.token, recipient: quote.recipient, ref: quote.ref, contract, timelock, from, wallet, created_at: Date.now() });
      const allowance = BigInt(await rpc('eth_call', [{ to: quote.token, data: SEL.allowance + word(from) + word(contract) }, 'latest']));
      if (allowance < total) {
        setStatus('p2p-buy-status', `Approve ${fromUnits(total, 18, 6)} ${NET.label[asset]} in your wallet…`);
        await sendTx(from, quote.token, SEL.approve + word(contract) + uint(total));
      }
      setStatus('p2p-buy-status', 'Lock the payment in your wallet…');
      const receipt = await sendTx(from, contract, lockCall(quote, hashlock, timelock));
      const lockId = lockIdOf(receipt, contract);
      if (!lockId) throw new Error('The payment is locked, but its id was not found. Refresh this page.');
      saveSecret(hashlock, { bsc_lock_id: lockId });
      setStatus('p2p-buy-status', 'Registering the trade…');
      await registerTrade({ offer_id: offer.id, ants: String(ants), asset, bsc_lock_id: lockId });
      setStatus('p2p-buy-status', 'Payment locked. Keep the secret file.', 'success');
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
    if (!ui.me) { await connectOrInstall(); return; }
    const walletOnly = walletMode();
    const amount = toUnits($('p2p-sell-amount').value, 8);
    const asset = $('p2p-sell-asset').value;
    const price = $('p2p-sell-price').value.trim();
    // Same decimals as payment(): 6 for a USD price, 8 for a wANET price.
    const priced = NET.assets.includes(asset) && toUnits(price, asset === 'WANET' ? 8 : 6);
    if (!amount) { setStatus('p2p-sell-status', 'Enter the ANET (L1) to sell.', 'error'); return; }
    if (!priced) { setStatus('p2p-sell-status', 'Enter your price.', 'error'); return; }
    if (walletOnly && ui.spendable != null && amount > BigInt(ui.spendable)) {
      setStatus('p2p-sell-status', `You have ${anet(ui.spendable, 4)} ANET (L1) spendable.`, 'error');
      return;
    }
    const min = 100000000n; // 1 ANET (L1) per trade, or the whole offer when smaller
    $('p2p-sell-btn').disabled = true;
    try {
      // Wallet mode: payments go to the BNB Chain account connected here, never to a typed address.
      const payoutAddress = walletOnly ? ui.evm || (await connectEvm(false)) : $('p2p-sell-payout').value;
      if (!payoutAddress) throw new Error(walletOnly ? 'Connect your BNB Chain account first.' : 'Link a payout wallet first.');
      setStatus('p2p-sell-status', 'Publishing…');
      await api('/offers', {
        amount_ants: String(amount),
        min_ants: String(min > amount ? amount : min),
        price_usd: asset === 'USDT' ? price : null,
        price_wanet: asset === 'WANET' ? price : null,
        assets: [asset],
        payout_address: payoutAddress,
      });
      setStatus('p2p-sell-status', 'Your offer is live.', 'success');
      await refresh();
    } catch (err) {
      setStatus('p2p-sell-status', err.message || 'The offer was not published.', 'error');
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
    // The buyer's lock as BNB Chain shows it: its token and timelock, not the API's copy, set the Layer 1 lock.
    const lock = await getLock(trade.bsc_lock_id);
    // And it must pay the seller's own payout address, not only the trade's copy: a wallet session used by someone
    // else could have published an offer paying their address. Then nothing is signed.
    const own = ownPayouts(trade) || [await evmConnect()];
    if (lock && lock.state === 'open' && !own.includes(String(lock.recipient).toLowerCase())) throw new Error(OTHER_PAYOUT);
    if (walletMode()) await useCoreWallet(ui.me.wallet);
    if (!testnet() && typeof ensureAnetSigner === 'function' && !ensureAnetSigner()) return false;
    const timelock = R.acceptTimelock(trade, lock, nowS());
    const [health, account] = await Promise.all([l1Get('/health'), l1Get(`/accounts/${encodeURIComponent(ui.me.wallet)}`)]);
    const payload = R.htlcPayload(ui.me.wallet, { ...trade, bsc_timelock: timelock }, Number(health.latest_block_height), NET.swap);
    const signed = await signL1Action('htlc_lock', payload);
    // Signed with the lock, sent only once Layer 1 accepts it: a refused lock never pays the wallet fee.
    const walletFee = walletFeeDue(root.AnetUI.balances(account).spendable, trade.ants)
      ? await signL1Transfer({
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
    const view = await l1Post('/htlc/lock', { ...body, auth: signed });
    if (walletFee) {
      // The lock stands whatever happens to the fee.
      await l1Post('/transactions', walletFee)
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
    const [htlc, health, theirs] = await Promise.all([l1Get(path), l1Get('/health'), Promise.all(NET.followers.map((base) => l1Get(path, base).catch(() => null)))]);
    // The secret is revealed only for a sealed lock that pays this browser's wallet exactly what it paid for, and
    // that an independent node also shows sealed: otherwise it waits (a few minutes at most while it catches up).
    if (!claimable(record, trade, htlc, Number(health.latest_block_height), Date.now()) || !followersAgree(htlc, theirs)) return false;
    const unlocks = Array.isArray(htlc.unlocks) ? htlc.unlocks : [];
    if (unlocks.length) {
      const dates = unlocks.map((u) => `${anet(u.ants, 4)} on ${new Date(Number(u.unlock_ms)).toISOString().slice(0, 10)}`).join(', ');
      if (!manual) throw new Error(`This lock holds ANET (L1) still vesting (${dates}). Open the trade and press Claim to accept it.`);
      if (!root.confirm(ask(`This ANET (L1) is still vesting and keeps its unlock dates: ${dates}. Claim it?`))) return false;
    }
    await l1Post('/htlc/claim', { id: trade.l1_lock_id, preimage: record.secret });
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
        // Never a transaction that would revert: the keeper may have collected it for you already.
        const lock = await getLock(trade.bsc_lock_id);
        if (lock && lock.state === 'claimed') { notify('Payment collected', 'success'); await refresh(); return; }
        if (!lock || lock.state !== 'open') throw new Error('The buyer\'s payment is not open on BNB Chain.');
        const from = await evmConnect();
        await sendTx(from, NET.swap, SEL.claim + word(trade.bsc_lock_id) + word(secret));
        notify('Payment collected', 'success');
      } else if (action === 'refund') {
        const from = await evmConnect();
        await sendTx(from, NET.swap, SEL.refund + word(trade.bsc_lock_id));
        notify('Payment refunded', 'success');
      }
      await refresh();
    } catch (err) {
      notify(err.message || 'That did not work. Try again.', 'error', 6000);
      renderTrades(); // e.g. the payout warning, once the BNB Chain account is known
    } finally {
      button.disabled = false;
    }
  }

  /* ── Tab ── */

  async function open() {
    // The language first (its words may have to load), once, however many times the tab opens meanwhile.
    if (!ui.starting) ui.starting = startLanguage().catch(() => {}).then(() => { startNetwork(); if (!ui.mounted) mount(); renderNetwork(); });
    await ui.starting;
    renderMine();
    await Promise.allSettled([loadMarket(), loadMine(), readEvm()]);
    if (!ui.timer) {
      ui.timer = setInterval(() => {
        if (typeof state !== 'undefined' && state.activeTab === 'p2p' && !doc.hidden) refresh();
      }, 30000);
    }
  }

  root.AnetP2P.open = open;
})(typeof window !== 'undefined' ? window : globalThis);
