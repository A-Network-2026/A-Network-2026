/**
 * identity-portal.js — A Network NFT Identity portal (https://a-network.net/identity/).
 *
 * Sign-in is ANET Auth (assets/js/anet-auth.js, client "anet-nft-portal"); this page never holds a
 * wallet key. The owner claim (action-v1 "nft_identity_claim") is signed by the ANET Wallet extension
 * when it holds the account wallet, otherwise approved in the A Network app, before an order is created.
 * Orders (NFT Identity 20 PI once; Premium (Blue) 5 PI and Business (Gold) 10 PI per 30 days) are paid by
 * a plain PI transfer on Pi Mainnet, from any wallet or exchange, to A Network's wallet with the order's
 * 10-digit memo; the server matches the payment on Pi Mainnet. Network data is rendered with textContent
 * or as an <img> source, never as HTML. Pure helpers are exported as window.AnetIdentityPortal
 * (tests/frontend/identity-portal.test.mjs).
 */
(function (global) {
  'use strict';

  const API = 'https://api.a-network.net';
  const NODE = 'https://explorer.a-network.net';
  const PORTAL_URL = 'https://a-network.net/identity/';
  const CLIENT_ID = 'anet-nft-portal';
  const SCOPE = 'openid profile wallet nft';
  const PRICE_PI = 20;
  // Published prices in PI: NFT Identity once, badges per 30 days. Orders for other amounts are never shown.
  const PRICES = { nft: '20', blue: '5', gold: '10' };
  const BADGE_LABELS = { blue: 'Premium (Blue)', gold: 'Business (Gold)' };
  const PERMANENT_SESSIONS = 1000;
  const RECEIVING_WALLET = 'GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5';
  const CLAIM_ACTION = 'nft_identity_claim';
  const CLAIM_SUMMARY = 'Claim your A Network NFT Identity';
  const THEMES = ['sapphire', 'emerald', 'ruby', 'pearl'];
  const FRAMES = ['classic', 'hex', 'circle'];
  const POLICY_VERSIONS = { terms: 'nft-terms-2026-12-02b', payment: 'nft-payment-2026-12-02b', privacy: 'privacy-2026-12-02b', badge: 'badge-2026-12-02b' };
  const CLOSED_MESSAGE = 'Checkout is not open yet — no payment can be made.';
  const ORDER_INVALID = 'The payment details could not be verified. Do not pay; reload the page or contact support.';
  const REVOKED_TEXT = 'Revoked by A Network support — the badge was removed; the Layer 1 record remains for history';
  const WALLET_RE = /^ANET[0-9A-F]{36}$/;
  const IDENTITY_RE = /^ANID-[0-9A-F]{20}$/;
  const HASH_RE = /^[0-9a-f]{64}$/;
  const ORDER_RE = /^[A-Za-z0-9._:-]{1,128}$/;
  const MEMO_RE = /^[1-9][0-9]{9}$/;
  const PI_RE = /^(\d{1,12})(?:\.(\d{1,7}))?$/;
  const STROOPS = 10000000n; // 1 PI = 10^7 stroops; amounts are never floats
  const POLL_ORDER_MS = 10000;
  const POLL_SEALING_MS = 60000;
  const MAINNET_CHAIN_ID = 'anet-private-mainnet-1';
  // Same display-name rules as the server's renderer: letters, marks, digits, space, dot, underscore, hyphen.
  const NAME_RE = /^[\p{L}\p{M}\p{Nd} ._-]+$/u;
  const RFC3339_RE = /^(\d{4}-\d{2}-\d{2})[Tt](\d{2}:\d{2}:\d{2})(?:\.(\d+))?([Zz]|[+-]\d{2}:\d{2})$/;

  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const str = (value) => (value == null ? '' : String(value));
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

  // NFT status from GET /nft-identity/status → the portal's views. Anything else is "unknown", which
  // never offers checkout.
  const STATUS_KEYS = {
    none: 'none',
    awaiting_payment: 'awaiting_payment',
    paid_pending_issuance: 'processing',
    issued: 'issued',
    payment_review: 'review',
    revoked: 'revoked',
  };
  const VIEWS = {
    none: { tone: 'info', title: 'No NFT Identity yet', message: 'NFT Identity is optional. Design yours below.' },
    awaiting_payment: { tone: 'warn', title: 'Awaiting payment', message: 'Send the payment below to finish.' },
    processing: { tone: 'good', title: 'Paid ✓', message: '' },
    issued: { tone: 'good', title: 'NFT Identity issued', message: 'Sealed on A Network Layer 1.' },
    review: { tone: 'warn', title: 'Payment under review', message: 'Do not pay again. We are checking your payment; contact support if you need help.' },
    revoked: { tone: 'bad', title: 'NFT Identity revoked', message: 'It was revoked by A Network support and shows no badge. Contact support if you think this is a mistake.' },
    unknown: { tone: 'warn', title: 'Status unavailable', message: 'Refresh in a moment. Do not pay again while the status is unavailable.' },
  };
  // OrderView status → Pay panel state ("underpaid" and "confirming" are derived from received).
  const ORDER_KEYS = { awaiting_payment: 'awaiting', paid: 'paid', issued: 'paid', payment_review: 'review', expired: 'expired', cancelled: 'cancelled' };

  // ── Pure helpers (window.AnetIdentityPortal) ──

  async function sha256Hex(text) {
    const digest = await global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return hex(new Uint8Array(digest));
  }

  function walletAddress(value) {
    const wallet = str(value).trim().toUpperCase();
    if (!WALLET_RE.test(wallet)) throw new Error('Enter a valid ANET wallet address (ANET followed by 36 characters 0–9, A–F).');
    return wallet;
  }

  function normalizeDisplayName(input) {
    const name = str(input).normalize('NFC').trim().replace(/ {2,}/g, ' ');
    const length = Array.from(name).length;
    if (length < 1 || length > 32) throw new Error('Display name: use 1–32 characters.');
    if (!NAME_RE.test(name) || !/[\p{L}\p{Nd}]/u.test(name)) {
      throw new Error('Display name: use letters, digits, spaces, dots, underscores or hyphens, with at least one letter or digit.');
    }
    return name;
  }

  function designFrom(fields) {
    const f = fields || {};
    const theme = str(f.theme);
    const frame = str(f.frame);
    if (THEMES.indexOf(theme) < 0) throw new Error('Choose one of the themes.');
    if (FRAMES.indexOf(frame) < 0) throw new Error('Choose one of the frames.');
    return { display_name: normalizeDisplayName(f.displayName), theme, frame };
  }

  // identity_id = "ANID-" + first 20 uppercase hex of sha256("anet-nft-identity-v1|" + OWNER).
  async function identityIdFor(owner) {
    return 'ANID-' + (await sha256Hex('anet-nft-identity-v1|' + walletAddress(owner))).slice(0, 20).toUpperCase();
  }

  // The exact owner-claim payload the node verifies; the hashes come from the server's preview.
  function buildClaimPayload(fields) {
    const f = fields || {};
    const identityId = str(f.identityId);
    const metadataHash = str(f.metadataHash);
    const artworkHash = str(f.artworkHash);
    if (!IDENTITY_RE.test(identityId)) throw new Error('The identity id from the server is not valid.');
    if (!HASH_RE.test(metadataHash) || !HASH_RE.test(artworkHash)) throw new Error('The design hashes from the server are not valid.');
    return { route: CLAIM_ACTION, identity_id: identityId, owner: walletAddress(f.owner), metadata_hash: metadataHash, artwork_hash: artworkHash };
  }

  // Canonical JSON as in the A Network SDK: sorted keys, no whitespace, numbers verbatim.
  function canonicalJson(value) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error('Invalid number in payload.');
      return String(value);
    }
    if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
    if (typeof value === 'object') {
      return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
    }
    throw new Error('Unsupported value in payload.');
  }

  // Milliseconds of an RFC 3339 time, truncating sub-millisecond digits exactly like the server and node.
  function timestampMs(value) {
    const match = RFC3339_RE.exec(str(value).trim());
    if (!match) return NaN;
    const millis = (match[3] || '').padEnd(3, '0').slice(0, 3);
    return Date.parse(match[1] + 'T' + match[2] + '.' + millis + match[4].toUpperCase());
  }

  // Checks a signed action-v1 envelope before it is sent: the account wallet, mainnet, the exact claim
  // payload and an action_hash that matches the preimage. The server and node verify the signature itself.
  async function checkClaimAuth(result, payload) {
    const auth = isObject(result) && isObject(result.auth) ? result.auth : result;
    if (!isObject(auth)) throw new Error('The wallet did not return a signed claim.');
    const wallet = str(auth.wallet).trim().toUpperCase();
    if (wallet !== payload.owner) throw new Error('The claim was signed by a different wallet. Sign with your account wallet ' + payload.owner + '.');
    if (str(auth.chain_id).trim() !== MAINNET_CHAIN_ID) throw new Error('The claim was signed for a different network. Use your A Network mainnet wallet.');
    if (!isObject(auth.payload) || canonicalJson(auth.payload) !== canonicalJson(payload)) {
      throw new Error('The signed claim does not match your design. Please sign again.');
    }
    const nonce = typeof auth.nonce === 'string' && /^\d{1,16}$/.test(auth.nonce) ? Number(auth.nonce) : auth.nonce;
    const ms = timestampMs(auth.timestamp);
    if (!Number.isSafeInteger(nonce) || nonce <= 0 || !Number.isFinite(ms) || !/^[0-9a-f]{130}$/i.test(str(auth.signature))) {
      throw new Error('The wallet returned an incomplete signature. Please sign again.');
    }
    const preimage = ['action-v1', CLAIM_ACTION, wallet, nonce, ms, MAINNET_CHAIN_ID, canonicalJson(payload)].join('|');
    if (str(auth.action_hash).trim().toLowerCase() !== await sha256Hex(preimage)) {
      throw new Error('The signed claim failed its integrity check. Please sign again.');
    }
    return { wallet, nonce, timestamp: auth.timestamp, chain_id: MAINNET_CHAIN_ID, payload: auth.payload, signature: auth.signature, action_hash: auth.action_hash };
  }

  // anet-auth.js keeps one session per browser tab for every client; only a token issued to this portal
  // with the nft scope may be used here (a DEX session could lack the scope or have proved another wallet).
  function isPortalSession(session) {
    return isObject(session) && session.clientId === CLIENT_ID && /(^|\s)nft(\s|$)/.test(str(session.scope));
  }

  // Fail closed: payments need payments_enabled === true and must match the published amount and wallet.
  function paymentsOpen(config) {
    if (!isObject(config) || config.payments_enabled !== true) return false;
    if (config.receiving_wallet != null && config.receiving_wallet !== RECEIVING_WALLET) return false;
    if (config.currency != null && config.currency !== 'PI') return false;
    const price = config.price != null ? config.price : config.price_pi;
    return price == null || Number(price) === PRICE_PI;
  }

  // "Continue" (approve the claim, then create the order) needs open checkout, a checked preview and all
  // three boxes ticked.
  function createGate(s) {
    const reasons = [];
    if (!s.paymentsOpen) {
      reasons.push(CLOSED_MESSAGE);
    } else {
      if (!s.previewReady) reasons.push('Enter a display name and wait for the preview.');
      if (!(s.terms === true && s.privacy === true && s.nftAck === true)) reasons.push('Tick the three boxes.');
    }
    return { enabled: reasons.length === 0 && !s.busy, reasons };
  }

  function policyVersionsFrom(config) {
    const v = isObject(config) ? config.policy_versions : null;
    if (isObject(v) && ['terms', 'payment', 'privacy', 'badge'].every((k) => typeof v[k] === 'string' && v[k])) {
      const out = {};
      Object.keys(v).forEach((k) => { if (typeof v[k] === 'string') out[k] = v[k]; });
      return out;
    }
    return Object.assign({}, POLICY_VERSIONS);
  }

  function buildCheckoutBody(input) {
    const i = input || {};
    const accept = i.accept || {};
    if (!(accept.terms === true && accept.privacy === true && accept.nft_ack === true)) throw new Error('Tick all three boxes before checkout.');
    if (!isObject(i.claimAuth)) throw new Error('Sign the claim before checkout.');
    const design = designFrom(i);
    return {
      display_name: design.display_name,
      theme: design.theme,
      frame: design.frame,
      accept: { terms: true, privacy: true, nft_ack: true },
      policy_versions: policyVersionsFrom(i.config),
      locale: str(i.locale || 'en').slice(0, 35),
      claim_auth: i.claimAuth,
    };
  }

  function buildBadgeCheckoutBody(input) {
    const i = input || {};
    if (!has(BADGE_LABELS, str(i.tier))) throw new Error('Choose a badge.');
    if (i.accept !== true) throw new Error('Accept the Badge Policy and the Payment Policy first.');
    return { tier: i.tier, accept: { badge: true, payment: true }, policy_versions: policyVersionsFrom(i.config), locale: str(i.locale || 'en').slice(0, 35) };
  }

  function txidOf(input) {
    const txid = str(input).trim().toLowerCase();
    if (!HASH_RE.test(txid)) throw new Error('A transaction hash has 64 characters: 0–9 and a–f.');
    return txid;
  }

  // "19.9" → 199000000n stroops; null unless a plain decimal with at most 7 decimals.
  function stroopsOf(value) {
    const match = PI_RE.exec(str(value).trim());
    return match ? BigInt(match[1]) * STROOPS + BigInt((match[2] || '').padEnd(7, '0')) : null;
  }

  function formatPi(stroops) {
    const fraction = String(stroops % STROOPS).padStart(7, '0').replace(/0+$/, '');
    return String(stroops / STROOPS) + (fraction ? '.' + fraction : '');
  }

  // An OrderView from the API → what the Pay panel shows. Fails closed (null) unless the order pays the
  // published price in PI to A Network's wallet with a valid memo.
  function orderView(raw) {
    const o = isObject(raw) ? raw : {};
    const kind = o.kind === 'nft' || o.kind === 'badge' ? o.kind : '';
    const tier = kind === 'badge' && has(BADGE_LABELS, str(o.tier)) ? o.tier : '';
    const id = str(o.order_id);
    const memo = str(o.memo).trim();
    const amount = stroopsOf(o.amount);
    const received = o.received == null ? 0n : stroopsOf(o.received);
    if (!kind || (kind === 'badge' && !tier) || !ORDER_RE.test(id) || !MEMO_RE.test(memo) || received == null) return null;
    if (amount == null || amount !== stroopsOf(PRICES[tier || kind])) return null;
    if (o.to_address !== RECEIVING_WALLET || (o.currency != null && o.currency !== 'PI')) return null;
    const status = str(o.status).trim().toLowerCase();
    let key = has(ORDER_KEYS, status) ? ORDER_KEYS[status] : 'unknown';
    if (key === 'awaiting' && received > 0n) key = received < amount ? 'underpaid' : 'confirming';
    const a = formatPi(amount);
    const r = formatPi(received);
    const [tone, title, text] = {
      awaiting: ['info', 'Awaiting payment', 'This page checks for it every 10 seconds.'],
      underpaid: ['warn', 'Received ' + r + ' of ' + a + ' PI — send the rest with the same memo', ''],
      confirming: ['info', 'Received ' + r + ' PI — confirming…', ''],
      paid: ['good', 'Paid ✓', ''],
      review: ['warn', 'Payment under review', 'Do not pay again. Contact support if you need help.'],
      expired: ['warn', 'Order expired', 'Already sent PI with this memo? It is still credited — tap “I’ve paid — confirm”.'],
      cancelled: ['bad', 'Order cancelled', 'Do not send PI with this memo.'],
      unknown: ['warn', 'Status unavailable', 'Refresh in a moment. Do not pay twice.'],
    }[key];
    return {
      id,
      kind,
      tier,
      memo,
      key,
      open: key === 'awaiting' || key === 'underpaid' || key === 'confirming',
      label: kind === 'nft' ? 'NFT Identity · one time' : BADGE_LABELS[tier] + ' · 30 days',
      amount: a,
      received: r,
      due: formatPi(key === 'underpaid' ? amount - received : amount),
      tone,
      title,
      text,
      expiresAt: Number.isFinite(Date.parse(str(o.expires_at))) ? str(o.expires_at) : '',
    };
  }

  function countOf(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function heightOf(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }

  function normalizeBadge(value) {
    const badge = str(value).trim().toLowerCase();
    if (badge === 'regular') return 'none';
    return badge === 'none' || badge === 'blue' || badge === 'gold' ? badge : '';
  }

  // A permanent badge counts as active; active_until is only kept for a time-limited one.
  function tierOf(raw) {
    const t = isObject(raw) ? raw : {};
    const permanent = t.permanent === true;
    const active = permanent || t.active === true;
    const until = str(t.active_until);
    return { active, permanent, activeUntil: active && !permanent && Number.isFinite(Date.parse(until)) ? until : '' };
  }

  function issuanceOf(raw) {
    const activationHeight = isObject(raw) ? heightOf(raw.activation_height) : null;
    if (activationHeight == null) return null;
    const next = heightOf(raw.next_block_height);
    return { activationHeight, currentHeight: next ? next - 1 : null, active: raw.active === true };
  }

  function sealingMessage(issuance) {
    if (!issuance) return 'Your NFT Identity is sealed automatically on A Network Layer 1. No further payment is needed.';
    if (issuance.active) return 'Your NFT Identity is being sealed on A Network Layer 1 now. No further payment is needed.';
    return 'Your NFT Identity is sealed automatically at Layer 1 block ' + fmt(issuance.activationHeight) + '.' +
      (issuance.currentHeight != null ? ' Current block: ' + fmt(issuance.currentHeight) + '.' : '');
  }

  function statusView(raw) {
    const data = isObject(raw) ? raw : {};
    const nft = isObject(data.nft) ? data.nft : {};
    const pick = (key) => (nft[key] != null ? nft[key] : data[key]);
    const status = str(pick('status')).trim().toLowerCase();
    const key = has(STATUS_KEYS, status) ? STATUS_KEYS[status] : 'unknown';
    const view = VIEWS[key];
    const orders = (Array.isArray(data.open_orders) ? data.open_orders : []).map(orderView).filter(Boolean);
    const tiers = isObject(data.badges) ? data.badges : {};
    const badges = { blue: tierOf(tiers.blue), gold: tierOf(tiers.gold) };
    const issuance = issuanceOf(data.issuance);
    const identityId = str(pick('identity_id')).toUpperCase();
    const fallbackBadge = badges.gold.active ? 'gold' : badges.blue.active ? 'blue' : 'none';
    return {
      key,
      status,
      tone: view.tone,
      title: view.title,
      message: key === 'processing' ? sealingMessage(issuance) : view.message,
      identityId: IDENTITY_RE.test(identityId) ? identityId : '',
      blockHeight: heightOf(pick('block_height')),
      orders,
      nftOrder: orders.find((o) => o.kind === 'nft') || null,
      badge: key === 'revoked' ? 'none' : (normalizeBadge(data.badge) || fallbackBadge),
      badges,
      sessions: countOf(data.verified_sessions),
      permanentSessions: countOf(data.permanent_sessions) || PERMANENT_SESSIONS,
      issuance,
      canCreate: key === 'none',
      showBadges: key === 'processing' || key === 'issued',
      poll: orders.some((o) => o.open) ? POLL_ORDER_MS : key === 'processing' ? POLL_SEALING_MS : 0,
      reason: str(pick('reason') || data.failure_reason || data.revoked_reason).slice(0, 300),
    };
  }

  // Badges need a paid or issued NFT Identity; Gold also needs an active (or permanent) Blue badge, and a
  // permanent badge is never sold again. An open order of the same tier is paid, not bought twice.
  function badgeOptions(view) {
    const v = isObject(view) ? view : {};
    const tiers = isObject(v.badges) ? v.badges : {};
    const blueOn = Boolean(tiers.blue && tiers.blue.active);
    return ['blue', 'gold'].map((tier) => {
      const t = isObject(tiers[tier]) ? tiers[tier] : tierOf(null);
      const pending = (Array.isArray(v.orders) ? v.orders : []).find((o) => o.kind === 'badge' && o.tier === tier && o.open) || null;
      let hint = '';
      if (!v.showBadges) hint = 'Requires an NFT Identity';
      else if (tier === 'gold' && !blueOn && !t.permanent) hint = 'Requires an active Blue badge';
      return {
        tier,
        label: BADGE_LABELS[tier],
        price: PRICES[tier],
        state: t.permanent ? 'permanent' : t.active ? 'active' : 'off',
        activeUntil: t.activeUntil,
        pending,
        canBuy: !pending && !hint && !t.permanent,
        action: pending ? 'Show payment details' : t.active ? 'Add 30 days' : 'Buy',
        hint,
      };
    });
  }

  // Error codes returned by the NFT Identity service (rmp-site routes/nftIdentity.js).
  const ERROR_TEXT = {
    payments_disabled: CLOSED_MESSAGE,
    policy_outdated: 'The policies were updated. Reload this page, review them and accept again.',
    acceptance_required: 'Tick the boxes to accept the policies first.',
    account_not_eligible: 'This account cannot make purchases here. Contact support if you think this is a mistake.',
    no_wallet: 'Your account has no wallet that can sign yet. Set up or migrate your wallet in the A Network app, then try again.',
    wallet_mismatch: 'The claim must be signed by the wallet of this account.',
    invalid_claim: 'The signed claim was not accepted. Tap Continue and approve it again.',
    already_issued: 'This account already has an NFT Identity.',
    already_paid: 'Your NFT Identity is already paid. Do not pay again.',
    support_required: 'Your NFT Identity needs a support review. Do not pay; contact support.',
    identity_taken: 'This wallet already has an NFT Identity.',
    nft_required: 'Badges need an NFT Identity first.',
    blue_required: 'Business (Gold) needs an active Premium (Blue) badge first.',
    already_permanent: 'This badge is already permanent.',
    not_found: 'Not found. Reload the page and try again.',
    order_not_found: 'This order was not found. Reload the page.',
    invalid_txid: 'Check the transaction hash: 64 characters, 0–9 and a–f.',
    too_many_pending_requests: 'Too many signing requests are waiting in the A Network app. Approve or reject them there, then try again.',
  };

  function errorText(e, fallback) {
    const code = str(e && e.body && e.body.error);
    if (code === 'wallet_restore_required') {
      return str(e.body.message).slice(0, 300) || 'Your wallet must be restored in the A Network app before it can sign. Restore it in the app, then try again.';
    }
    if (has(ERROR_TEXT, code)) return ERROR_TEXT[code];
    const status = e && e.status;
    if (status === 401) return 'Your sign-in has expired. Continue with A Network again.';
    if (status === 404) return 'The NFT Identity service is not available yet. Please try again later.';
    if (status === 429) return 'Too many requests. Wait a moment and try again.';
    if (status >= 500) return 'The A Network service had a problem (HTTP ' + status + '). Please try again later.';
    const message = str(e && e.message);
    if (!status && /failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
      return 'Could not reach A Network. Check your connection and try again.';
    }
    return message ? message.slice(0, 300) : (fallback || 'Something went wrong. Please try again.');
  }

  // The preview SVG becomes an <img> data URL (an image cannot run scripts), never markup in the page.
  function svgDataUrl(svg) {
    const text = str(svg).trim();
    if (!/<svg[\s>]/i.test(text.slice(0, 2048)) || text.length > 500000) throw new Error('The preview is not a valid SVG image.');
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return 'data:image/svg+xml;base64,' + global.btoa(binary);
  }

  function previewFrom(resp) {
    const r = isObject(resp) ? resp : {};
    const svg = [r.svg, r.artwork_svg].find((v) => typeof v === 'string' && v) || '';
    let imageSrc = svg ? svgDataUrl(svg) : '';
    if (!svg && typeof r.svg_base64 === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(r.svg_base64)) imageSrc = 'data:image/svg+xml;base64,' + r.svg_base64;
    const metadataHash = str(r.metadata_hash);
    const artworkHash = str(r.artwork_hash);
    const identityId = str(r.identity_id).toUpperCase();
    return {
      imageSrc,
      svg,
      metadata: isObject(r.metadata) ? r.metadata : null,
      identityId: IDENTITY_RE.test(identityId) ? identityId : '',
      metadataHash,
      artworkHash,
      claimReady: HASH_RE.test(metadataHash) && HASH_RE.test(artworkHash),
    };
  }

  // Before anything is signed, the hashes must match the artwork and metadata the server returned, and
  // the metadata must describe this wallet and design (artwork_hash = sha256(svg), metadata_hash =
  // sha256(canonical metadata)). Throws on any mismatch.
  async function checkPreview(preview, expected) {
    if (preview.svg && await sha256Hex(preview.svg) !== preview.artworkHash) throw new Error('The artwork does not match its hash.');
    const m = preview.metadata;
    if (!m) return;
    if (await sha256Hex(canonicalJson(m)) !== preview.metadataHash) throw new Error('The metadata does not match its hash.');
    const fields = { identity_id: expected.identityId, owner: expected.owner, name: expected.design.display_name, theme: expected.design.theme, frame: expected.design.frame };
    Object.keys(fields).forEach((k) => {
      if (m[k] !== fields[k]) throw new Error('The metadata does not match your design (' + k + ').');
    });
  }

  // Only the app's own scheme is ever used as a link target.
  function appDeepLink(created) {
    const c = isObject(created) ? created : {};
    const link = str(c.deep_link);
    if (/^anetwork:\/\/sign\?request=[A-Za-z0-9._~%-]{1,200}$/.test(link)) return link;
    const id = str(c.id);
    return /^[A-Za-z0-9._~-]{1,200}$/.test(id) ? 'anetwork://sign?request=' + encodeURIComponent(id) : '';
  }

  function lookupQuery(input) {
    const value = str(input).trim().toUpperCase();
    if (IDENTITY_RE.test(value)) return { kind: 'id', value, path: '/identity/nft/id/' + value };
    if (WALLET_RE.test(value)) return { kind: 'owner', value, path: '/identity/nft/owner/' + value };
    throw new Error('Enter an identity id (ANID- followed by 20 characters) or an ANET wallet address (ANET followed by 36 characters).');
  }

  // A node record is only shown if it answers the query, and is only "authentic" when it is sealed and
  // its identity id is the one derived from its owner wallet.
  async function verifyRecord(body, query) {
    const r = Array.isArray(body) ? body[0] : body;
    if (!isObject(r)) return null;
    const identityId = str(r.identity_id).toUpperCase();
    const owner = str(r.owner).toUpperCase();
    if (!IDENTITY_RE.test(identityId) || !WALLET_RE.test(owner)) return null;
    if ((query.kind === 'id' && identityId !== query.value) || (query.kind === 'owner' && owner !== query.value)) return null;
    const derived = (await identityIdFor(owner)) === identityId;
    const status = str(r.status).trim().toLowerCase();
    return {
      identityId,
      owner,
      status,
      derived,
      sealed: status === 'sealed' && derived,
      standard: str(r.standard).slice(0, 64),
      metadataHash: str(r.metadata_hash).slice(0, 128),
      artworkHash: str(r.artwork_hash).slice(0, 128),
      blockHeight: heightOf(r.block_height),
      blockHash: str(r.block_hash).slice(0, 128),
      sealedAt: str(r.sealed_at).slice(0, 64),
      reason: str(r.reason).slice(0, 300),
    };
  }

  // The API's metadata response for a sealed identity. 410 means A Network support revoked it (the Layer 1
  // record stays for history); a 200 body is the canonical JSON whose sha256 is the sealed metadata_hash.
  // Anything else (404, network error) leaves the on-chain result standing with metadata "unavailable".
  async function metadataCheck(httpStatus, bodyText, record) {
    if (httpStatus === 410) return { state: 'revoked', matches: null };
    if (httpStatus !== 200 || typeof bodyText !== 'string') return { state: 'unavailable', matches: null };
    return { state: 'ok', matches: (await sha256Hex(bodyText)) === str(record && record.metadataHash).toLowerCase() };
  }

  function verdictFor(record, meta) {
    const metaState = (meta && meta.state) || 'unavailable';
    if (record.sealed && metaState === 'revoked') return { tone: 'bad', text: REVOKED_TEXT };
    if (record.sealed) {
      return { tone: 'good', text: 'Authentic: sealed on A Network Layer 1' + (record.blockHeight != null ? ' at block #' + fmt(record.blockHeight) : '') + '.' };
    }
    if (!record.derived) return { tone: 'bad', text: 'Not valid: this identity id does not belong to the owner wallet.' };
    if (record.status === 'pending') return { tone: 'warn', text: 'Pending: recorded, but not sealed in a block yet. Not final.' };
    if (record.status === 'rejected') return { tone: 'bad', text: 'Rejected: the claim was not accepted on Layer 1' + (record.reason ? ' (' + record.reason + ')' : '') + '.' };
    return { tone: 'warn', text: 'Unrecognised status “' + record.status + '”. Not confirmed.' };
  }

  global.AnetIdentityPortal = {
    CLIENT_ID, SCOPE, PRICE_PI, PRICES, RECEIVING_WALLET, POLICY_VERSIONS, CLOSED_MESSAGE, REVOKED_TEXT,
    normalizeDisplayName, designFrom, identityIdFor, buildClaimPayload, canonicalJson, checkClaimAuth,
    isPortalSession, paymentsOpen, createGate, buildCheckoutBody, buildBadgeCheckoutBody, txidOf,
    stroopsOf, formatPi, orderView, statusView, badgeOptions, errorText,
    previewFrom, checkPreview, svgDataUrl, appDeepLink, lookupQuery, verifyRecord, metadataCheck, verdictFor,
  };

  // ── Page ──
  const document = global.document;
  if (!document || !document.getElementById('nid-account')) return;

  const Auth = global.AnetAuth;
  const $ = (id) => document.getElementById(id);
  const state = {
    config: null, open: false, wallet: '', view: null, statusSeq: 0, order: null, name: '', nameFor: '',
    preview: null, previewSeq: 0, previewTimer: 0,
    claim: null, signSeq: 0, runSeq: 0, signing: false, ordering: false, paying: false,
    pollTimer: 0, verifySeq: 0, toastTimer: 0, tip: null,
  };
  const AGREEMENT_IDS = ['nid-accept-terms', 'nid-accept-privacy', 'nid-accept-nft'];
  const THEME_LABELS = { sapphire: 'Sapphire', emerald: 'Emerald', ruby: 'Ruby', pearl: 'Pearl' };
  const FRAME_LABELS = { classic: 'Classic', hex: 'Hexagon', circle: 'Circle' };
  const artworkUrl = (identityId) => API + '/nft-identity/artwork/' + encodeURIComponent(identityId) + '.svg';
  const locale = () => (global.navigator && global.navigator.language) || 'en';

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  // Live regions are re-rendered by polling; unchanged text is not written again, so it is not re-announced.
  function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
  }

  function toast(message, tone) {
    const el = $('nid-status');
    clearTimeout(state.toastTimer);
    el.className = 'toast' + (tone ? ' ' + tone : '');
    el.textContent = str(message).slice(0, 300);
    if (message) state.toastTimer = setTimeout(() => { el.textContent = ''; el.className = 'toast'; }, tone === 'bad' ? 15000 : 6000);
  }

  function setMsg(id, message, tone) {
    const el = $(id);
    el.className = 'msg' + (tone ? ' ' + tone : '');
    el.textContent = str(message).slice(0, 400);
  }

  const signedIn = () => Boolean(Auth) && isPortalSession(Auth.session());

  async function call(path, opts) {
    try {
      return await Auth.api(path, opts);
    } catch (e) {
      if (e && e.status === 401) showSignedOut();
      throw e;
    }
  }

  // Public endpoints (no bearer token needed).
  async function publicPost(path, body) {
    const res = await fetch(API + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(str(data.message || data.error) || 'Request failed (' + res.status + ')');
      err.status = res.status;
      err.body = data;
      throw err;
    }
    return data;
  }

  function setBadgeIcon(img, badge) {
    img.hidden = badge !== 'blue' && badge !== 'gold';
    if (img.hidden) return;
    img.src = '../assets/img/badge-' + badge + '.svg';
    img.alt = badge === 'gold' ? 'Gold badge' : 'Blue badge';
  }

  function addRow(dl, label, value, asCode) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    if (asCode) {
      const code = document.createElement('code');
      code.textContent = value;
      dd.appendChild(code);
    } else {
      dd.textContent = value;
    }
    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  function formatTime(value) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : value;
  }

  function formatDate(value) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toLocaleDateString([], { dateStyle: 'medium' }) : value;
  }

  // ── (i) popovers: a bottom sheet on phones, anchored to their button from 600px ──

  function openTip(btn) {
    const tip = $(btn.getAttribute('aria-controls'));
    if (!tip) return;
    state.tip = { btn, tip };
    btn.setAttribute('aria-expanded', 'true');
    tip.hidden = false;
    $('nid-tip-backdrop').hidden = false;
    placeTip();
    tip.focus();
  }

  function closeTip(restoreFocus) {
    const t = state.tip;
    if (!t) return;
    state.tip = null;
    t.tip.hidden = true;
    $('nid-tip-backdrop').hidden = true;
    t.btn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) t.btn.focus();
  }

  function placeTip() {
    const t = state.tip;
    if (!t) return;
    const style = t.tip.style;
    style.left = '';
    style.top = '';
    if (!global.matchMedia('(min-width: 600px)').matches) return;
    const r = t.btn.getBoundingClientRect();
    const w = t.tip.offsetWidth;
    const h = t.tip.offsetHeight;
    const below = r.bottom + 8;
    style.left = Math.round(Math.max(12, Math.min(r.left + r.width / 2 - w / 2, document.documentElement.clientWidth - w - 12))) + 'px';
    style.top = Math.round(below + h <= global.innerHeight - 12 ? below : Math.max(12, r.top - h - 8)) + 'px';
  }

  async function copyFrom(btn) {
    const source = $(btn.dataset.copy);
    const text = source ? source.textContent.trim() : '';
    if (!text || btn.textContent === 'Copied') return;
    try {
      await global.navigator.clipboard.writeText(text);
      const label = btn.getAttribute('aria-label');
      btn.textContent = 'Copied';
      btn.setAttribute('aria-label', 'Copied');
      setTimeout(() => {
        btn.textContent = 'Copy';
        btn.setAttribute('aria-label', label);
      }, 1600);
    } catch (_) {
      const range = document.createRange();
      range.selectNodeContents(source);
      const selection = global.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      toast('Copying is blocked here. The text is selected; copy it manually.');
    }
  }

  // ── Checkout availability ──

  async function loadConfig() {
    try {
      const res = await fetch(API + '/nft-identity/config', { headers: { accept: 'application/json' }, cache: 'no-store' });
      state.config = res.ok ? await res.json() : null;
    } catch (_) {
      state.config = null;
    }
    state.open = paymentsOpen(state.config);
    $('nid-checkout-state').hidden = state.open;
    updateGate();
    renderPay();
    if (state.view) renderBadges(state.view);
  }

  // ── Account and status ──

  function showSignedOut() {
    stopPolling();
    resetClaim();
    Object.assign(state, { wallet: '', view: null, order: null, preview: null, name: '', nameFor: '' });
    document.body.classList.remove('signed-in');
    $('nid-signed-out').hidden = false;
    $('nid-signed-in').hidden = true;
    ['nid-create', 'nid-pay', 'nid-badges'].forEach((id) => { $(id).hidden = true; });
    $('nid-login').disabled = !Auth;
  }

  function setState(view) {
    $('nid-state').className = 'state ' + (view.tone || 'info');
    setText($('nid-state-title'), view.title);
    setText($('nid-state-msg'), view.message);
  }

  async function loadAccount() {
    if (!signedIn()) return showSignedOut();
    document.body.classList.add('signed-in');
    $('nid-signed-out').hidden = true;
    $('nid-signed-in').hidden = false;
    $('nid-state').hidden = false;
    setState({ tone: 'info', title: 'Loading your NFT Identity…', message: '' });
    let user;
    try {
      user = (await call('/oauth/userinfo')) || {};
    } catch (e) {
      if (signedIn()) setState({ tone: 'warn', title: 'Account unavailable', message: errorText(e) });
      else toast(errorText(e), 'bad');
      return;
    }
    const wallet = str(user.wallet_address).trim().toUpperCase();
    state.wallet = WALLET_RE.test(wallet) ? wallet : '';
    $('nid-wallet').textContent = state.wallet ? state.wallet.slice(0, 8) + '…' + state.wallet.slice(-6) : 'No wallet that can sign yet';
    $('nid-wallet').title = state.wallet;
    setBadgeIcon($('nid-user-badge'), normalizeBadge(user.badge));
    await refreshStatus();
  }

  // quiet: a background poll keeps what is shown when the status cannot be read, and tries again later.
  async function refreshStatus(quiet) {
    if (!signedIn()) return showSignedOut();
    const seq = ++state.statusSeq;
    let view;
    try {
      view = statusView(await call('/nft-identity/status'));
    } catch (e) {
      if (!signedIn()) return toast(errorText(e), 'bad');
      if (seq !== state.statusSeq) return;
      if (quiet === true && state.view) return schedulePoll();
      view = Object.assign(statusView(null), { message: errorText(e) + ' Do not pay again while the status is unavailable.' });
    }
    if (seq === state.statusSeq) render(view);
  }

  function stopPolling() {
    clearTimeout(state.pollTimer);
    state.pollTimer = 0;
  }

  // Every 10 s while an order is open (every 60 s while a paid identity waits to be sealed), only while
  // the page is visible.
  function schedulePoll() {
    stopPolling();
    const ms = state.view ? state.view.poll : 0;
    if (ms && !document.hidden) state.pollTimer = setTimeout(() => refreshStatus(true), ms);
  }

  function paidNow(order, view) {
    if (order.kind === 'nft') return view.key === 'processing' || view.key === 'issued';
    return Boolean(view.badges[order.tier] && view.badges[order.tier].active);
  }

  function render(view) {
    const shown = state.order;
    const listed = shown ? view.orders.find((o) => o.id === shown.id) : null;
    if (shown && shown.open && !listed && paidNow(shown, view)) toast('Payment received ✓', 'good');
    state.view = view;
    state.order = listed || view.nftOrder || view.orders[0] || null;
    renderHeader(view);
    renderState(view);
    renderIdentity(view);
    renderCreate(view);
    renderPay();
    renderBadges(view);
    schedulePoll();
  }

  function renderHeader(view) {
    setBadgeIcon($('nid-user-badge'), view.badge);
    const issued = view.key === 'issued' && Boolean(view.identityId);
    const img = $('nid-avatar-img');
    const src = issued ? artworkUrl(view.identityId) : '';
    img.hidden = !src || img.dataset.failed === src;
    if (!img.hidden && img.getAttribute('src') !== src) img.src = src;
    if (issued && state.nameFor !== view.identityId) loadName(view.identityId);
    $('nid-user').textContent = (issued && state.name) || 'Your account';
  }

  // The display name is public metadata of an issued identity.
  async function loadName(identityId) {
    state.nameFor = identityId;
    state.name = '';
    try {
      const res = await fetch(API + '/nft-identity/metadata/' + encodeURIComponent(identityId), { headers: { accept: 'application/json' } });
      const meta = res.ok ? await res.json() : null;
      if (state.nameFor !== identityId || !isObject(meta) || typeof meta.name !== 'string') return;
      state.name = meta.name.slice(0, 64);
      if (state.view && state.view.key === 'issued' && state.name) $('nid-user').textContent = state.name;
    } catch (_) {
      // The name is optional.
    }
  }

  function renderState(view) {
    let message = view.message;
    if (view.canCreate && !state.wallet) message = 'Your account has no wallet that can sign yet. Set up or migrate your wallet in the A Network app, then come back.';
    if (view.key === 'awaiting_payment' && !view.nftOrder) message = 'Your payment details could not be loaded. Refresh in a moment or contact support. Do not pay again.';
    setState({ tone: view.tone, title: view.title, message });
    $('nid-state').hidden = (view.canCreate && Boolean(state.wallet)) || (view.key === 'awaiting_payment' && Boolean(view.nftOrder));
    $('nid-state-support').hidden = ['review', 'revoked', 'unknown', 'awaiting_payment'].indexOf(view.key) < 0 || (view.key === 'awaiting_payment' && Boolean(view.nftOrder));
    $('nid-reason').hidden = !view.reason;
    $('nid-reason').textContent = view.reason ? 'Details: ' + view.reason : '';
  }

  function renderIdentity(view) {
    const show = Boolean(view.identityId) && ['issued', 'processing', 'review', 'revoked'].indexOf(view.key) >= 0;
    $('nid-identity').hidden = !show;
    if (!show) return;
    const art = $('nid-art');
    const src = view.key === 'issued' ? artworkUrl(view.identityId) : '';
    art.hidden = !src || art.dataset.failed === src;
    if (!art.hidden && art.getAttribute('src') !== src) {
      art.src = src;
      art.alt = 'Artwork of NFT Identity ' + view.identityId;
    }
    $('nid-identity-id').textContent = view.identityId;
    $('nid-identity-block').textContent = view.blockHeight != null ? fmt(view.blockHeight) : 'Not sealed yet';
    $('nid-identity-actions').hidden = view.key !== 'issued';
  }

  function renderCreate(view) {
    const canCreate = view.canCreate && Boolean(state.wallet);
    const opening = canCreate && $('nid-create').hidden;
    $('nid-create').hidden = !canCreate;
    if (!canCreate) resetClaim();
    if (opening) {
      state.preview = null;
      AGREEMENT_IDS.forEach((id) => { $(id).checked = false; });
      schedulePreview(0);
    }
    updateGate();
  }

  function renderPay() {
    const o = state.order;
    $('nid-pay').hidden = !o;
    if (!o) return;
    const payable = o.open || o.key === 'expired';
    $('nid-pay-title').textContent = 'Pay ' + o.amount + ' PI';
    $('nid-pay-for').textContent = o.label;
    $('nid-pay-status').className = 'pay-status ' + o.tone;
    setText($('nid-pay-status-title'), o.title);
    setText($('nid-pay-status-text'), o.text);
    $('nid-pay-details').hidden = !payable || !state.open;
    $('nid-memo-warn').hidden = !payable || !state.open;
    $('nid-pay-paused').hidden = !payable || state.open;
    $('nid-pay-address').textContent = RECEIVING_WALLET;
    $('nid-pay-amount-label').textContent = o.key === 'underpaid' ? 'Amount still due' : 'Amount';
    $('nid-pay-amount').textContent = o.due;
    $('nid-pay-fee-note').textContent = 'If your exchange deducts a withdrawal fee, add it so at least ' + o.due + ' PI arrives.';
    $('nid-pay-memo').textContent = o.memo;
    $('nid-confirm').hidden = !payable;
    $('nid-confirm').disabled = state.paying;
    $('nid-txid-box').hidden = !payable;
    $('nid-pay-expiry').textContent = o.open && o.expiresAt ? 'Order open until ' + formatTime(o.expiresAt) + '.' : '';
  }

  // ── Create: design and live preview ──

  function choice(name) {
    const input = document.querySelector('input[name="' + name + '"]:checked');
    return input ? input.value : '';
  }

  function readDesign() {
    return designFrom({ displayName: $('nid-name').value, theme: choice('nid-theme'), frame: choice('nid-frame') });
  }

  function onDesignInput() {
    resetClaim();
    state.preview = null;
    schedulePreview(450);
    updateGate();
  }

  function schedulePreview(delay) {
    clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(runPreview, delay);
  }

  function showPreviewImage(src, alt, emptyText) {
    const img = $('nid-preview-img');
    img.hidden = !src;
    if (src) {
      img.src = src;
      img.alt = alt;
    }
    const empty = $('nid-preview-empty');
    empty.hidden = Boolean(src);
    empty.textContent = emptyText || 'Enter a display name to see a live preview.';
  }

  async function runPreview() {
    const seq = ++state.previewSeq;
    const input = $('nid-name');
    let design;
    try {
      design = readDesign();
      input.removeAttribute('aria-invalid');
      setMsg('nid-name-error', '');
    } catch (e) {
      const empty = !input.value.trim();
      if (empty) input.removeAttribute('aria-invalid');
      else input.setAttribute('aria-invalid', 'true');
      setMsg('nid-name-error', empty ? '' : e.message, 'bad');
      showPreviewImage('');
      setMsg('nid-preview-msg', '');
      return;
    }
    setMsg('nid-preview-msg', 'Updating preview…');
    try {
      const preview = previewFrom(await publicPost('/nft-identity/preview', Object.assign({ owner: state.wallet }, design)));
      const expectedId = await identityIdFor(state.wallet);
      if (seq !== state.previewSeq) return;
      if (preview.identityId && preview.identityId !== expectedId) throw new Error('The preview was made for a different wallet. Reload the page and try again.');
      preview.identityId = expectedId;
      preview.design = design;
      if (preview.claimReady) await checkPreview(preview, { identityId: expectedId, owner: state.wallet, design });
      if (seq !== state.previewSeq) return;
      state.preview = preview;
      showPreviewImage(
        preview.imageSrc,
        'Preview of your NFT Identity: “' + design.display_name + '”, ' + THEME_LABELS[design.theme] + ' theme, ' + FRAME_LABELS[design.frame] + ' frame',
        'The preview image is not available right now.',
      );
      if (preview.claimReady) setMsg('nid-preview-msg', expectedId);
      else setMsg('nid-preview-msg', 'The preview did not include the claim details, so you cannot continue yet.', 'warn');
    } catch (e) {
      if (seq !== state.previewSeq) return;
      state.preview = null;
      setMsg('nid-preview-msg', 'Preview unavailable: ' + errorText(e), 'bad');
    }
    updateGate();
  }

  // ── Create: wallet claim, then the order ──

  function resetClaim() {
    state.signSeq++;
    state.signing = false;
    state.claim = null;
    hideAppRequest();
  }

  function claimSigned() {
    return Boolean(state.claim && state.preview && state.claim.preview === state.preview);
  }

  function hideAppRequest() {
    $('nid-app-request').hidden = true;
  }

  function showAppRequest(created) {
    const link = appDeepLink(created);
    const a = $('nid-app-link');
    a.hidden = !link;
    if (link) a.href = link;
    const expires = Date.parse(str(created && created.expires_at));
    $('nid-app-expiry').textContent = Number.isFinite(expires)
      ? 'The request expires at ' + new Date(expires).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.'
      : '';
    $('nid-app-request').hidden = false;
    $('nid-app-title').focus();
  }

  // Resolves with the extension's signed claim, or null to fall back to the A Network app.
  async function signWithExtension(payload) {
    const ext = global.anet;
    if (!ext || !ext.isAnet || typeof ext.signAction !== 'function') return null;
    let address = '';
    try {
      address = await ext.getAddress();
      if (!address) {
        setMsg('nid-claim-msg', 'Approve the connection in the ANET Wallet extension…');
        const res = await ext.connect();
        address = (res && res.address) || (await ext.getAddress());
      }
    } catch (_) {
      toast('The ANET Wallet extension did not connect, so the request was sent to the A Network app.');
      return null;
    }
    if (str(address).toUpperCase() !== payload.owner) {
      toast('The ANET Wallet extension holds a different wallet, so the request was sent to the A Network app.');
      return null;
    }
    setMsg('nid-claim-msg', 'Approve the signature in the ANET Wallet extension window…');
    return ext.signAction(CLAIM_ACTION, payload);
  }

  // Resolves with the checked claim, or null when it was cancelled or the design changed meanwhile.
  async function signClaim(preview) {
    const payload = buildClaimPayload({ identityId: preview.identityId, owner: state.wallet, metadataHash: preview.metadataHash, artworkHash: preview.artworkHash });
    resetClaim();
    const seq = state.signSeq;
    state.signing = true;
    updateGate();
    try {
      let result = await signWithExtension(payload);
      if (seq !== state.signSeq) return null;
      if (!result) {
        setMsg('nid-claim-msg', 'Waiting for approval in the A Network app…');
        result = await Auth.requestAppSignature(
          { kind: 'action', action_type: CLAIM_ACTION, payload, summary: CLAIM_SUMMARY },
          { onCreated: (created) => { if (seq === state.signSeq) showAppRequest(created); } },
        );
      }
      if (seq !== state.signSeq) return null;
      const auth = await checkClaimAuth(result, payload);
      if (seq !== state.signSeq || state.preview !== preview) return null;
      state.claim = { preview, auth };
      return auth;
    } finally {
      if (seq === state.signSeq) {
        state.signing = false;
        hideAppRequest();
        updateGate();
      }
    }
  }

  async function onContinue() {
    const preview = state.preview;
    if ($('nid-continue').disabled || !preview) return;
    const run = ++state.runSeq;
    try {
      if (!claimSigned()) {
        setMsg('nid-claim-msg', '');
        if (!(await signClaim(preview)) || run !== state.runSeq) return;
      }
      const claim = state.claim;
      const body = buildCheckoutBody({
        displayName: claim.preview.design.display_name,
        theme: claim.preview.design.theme,
        frame: claim.preview.design.frame,
        accept: { terms: $('nid-accept-terms').checked, privacy: $('nid-accept-privacy').checked, nft_ack: $('nid-accept-nft').checked },
        config: state.config,
        locale: locale(),
        claimAuth: claim.auth,
      });
      state.ordering = true;
      updateGate();
      setMsg('nid-claim-msg', 'Creating your order…');
      const order = orderView(await call('/nft-identity/checkout', { body }));
      if (!order) throw new Error(ORDER_INVALID);
      state.order = order;
      setMsg('nid-claim-msg', '');
      await refreshStatus();
      if (!$('nid-pay').hidden) $('nid-pay-title').focus();
    } catch (e) {
      if (run === state.runSeq) setMsg('nid-claim-msg', errorText(e, 'Could not create your order. Please try again.'), 'bad');
    } finally {
      if (run === state.runSeq) {
        state.ordering = false;
        updateGate();
      }
    }
  }

  function updateGate() {
    const gate = createGate({
      paymentsOpen: state.open,
      previewReady: Boolean(state.preview && state.preview.claimReady),
      terms: $('nid-accept-terms').checked,
      privacy: $('nid-accept-privacy').checked,
      nftAck: $('nid-accept-nft').checked,
      busy: state.signing || state.ordering,
    });
    const btn = $('nid-continue');
    btn.disabled = !gate.enabled;
    btn.textContent = state.signing ? 'Waiting for approval…' : state.ordering ? 'Creating your order…' : 'Continue';
    const reasons = $('nid-reasons');
    clear(reasons);
    gate.reasons.forEach((reason) => {
      const li = document.createElement('li');
      li.textContent = reason;
      reasons.appendChild(li);
    });
    $('nid-closed').hidden = state.open;
  }

  // ── Pay: order status, confirmation and transaction hash ──

  async function confirmPayment(txid) {
    const o = state.order;
    if (!o || state.paying) return;
    state.paying = true;
    renderPay();
    setMsg('nid-pay-msg', txid ? 'Checking that transaction on Pi Mainnet…' : 'Checking for your payment…');
    try {
      const res = await call('/nft-identity/pay/confirm', { body: txid ? { order_id: o.id, txid } : { order_id: o.id } });
      const order = orderView(res && res.order);
      if (order && state.order && state.order.id === order.id) state.order = order;
      if (order && order.key === 'paid') {
        setMsg('nid-pay-msg', '');
        toast('Payment received ✓', 'good');
      } else if (order && (order.key === 'awaiting' || order.key === 'expired')) {
        setMsg('nid-pay-msg', 'No payment found yet. It can take a minute after you send it; this page keeps checking.', 'warn');
      } else {
        setMsg('nid-pay-msg', '');
      }
      if (txid && order && order.key !== 'awaiting') $('nid-txid').value = '';
    } catch (e) {
      setMsg('nid-pay-msg', errorText(e, 'Could not check your payment. Please try again.'), 'bad');
    } finally {
      state.paying = false;
      renderPay();
    }
    refreshStatus(true);
  }

  // ── Badges ──

  function tierInput(tier) {
    return document.querySelector('input[name="nid-tier"][value="' + tier + '"]');
  }

  function renderBadges(view) {
    const show = Boolean(view && view.showBadges);
    $('nid-badges').hidden = !show;
    if (!show) return;
    badgeOptions(view).forEach((opt) => {
      const label = $('nid-' + opt.tier + '-state');
      label.className = 'opt-state ' + opt.state;
      label.textContent = opt.state === 'permanent' ? 'Permanent'
        : opt.state === 'active' ? (opt.activeUntil ? 'Active until ' + formatDate(opt.activeUntil) : 'Active') : 'Not active';
      $('nid-' + opt.tier + '-hint').textContent = opt.pending ? 'Payment pending' : opt.hint;
      const input = tierInput(opt.tier);
      input.disabled = !(opt.pending || opt.canBuy);
      if (input.disabled) input.checked = false;
    });
    $('nid-sessions').textContent = view.sessions >= view.permanentSessions
      ? fmt(view.sessions) + ' ✓'
      : fmt(view.sessions) + ' / ' + fmt(view.permanentSessions);
    updateBadgeGate();
  }

  function selectedBadge() {
    const tier = choice('nid-tier');
    return tier && state.view ? badgeOptions(state.view).find((o) => o.tier === tier) || null : null;
  }

  function updateBadgeGate() {
    const opt = selectedBadge();
    const btn = $('nid-badge-continue');
    btn.textContent = !opt ? 'Choose a badge' : opt.pending ? opt.action : opt.action + ' · ' + opt.price + ' PI';
    btn.disabled = !opt || state.ordering || (!opt.pending && !(opt.canBuy && state.open && $('nid-accept-badge').checked));
  }

  async function onBadgeContinue() {
    const opt = selectedBadge();
    if (!opt || $('nid-badge-continue').disabled) return;
    if (opt.pending) {
      state.order = opt.pending;
      renderPay();
      $('nid-pay-title').focus();
      return;
    }
    state.ordering = true;
    updateBadgeGate();
    setMsg('nid-badge-msg', 'Creating your order…');
    try {
      const body = buildBadgeCheckoutBody({ tier: opt.tier, accept: $('nid-accept-badge').checked, config: state.config, locale: locale() });
      const order = orderView(await call('/nft-identity/badge/checkout', { body }));
      if (!order) throw new Error(ORDER_INVALID);
      state.order = order;
      tierInput(opt.tier).checked = false;
      $('nid-accept-badge').checked = false;
      setMsg('nid-badge-msg', '');
      await refreshStatus();
      if (!$('nid-pay').hidden) $('nid-pay-title').focus();
    } catch (e) {
      setMsg('nid-badge-msg', errorText(e, 'Could not create your order. Please try again.'), 'bad');
    } finally {
      state.ordering = false;
      updateBadgeGate();
    }
  }

  async function shareIdentity() {
    const id = state.view && state.view.identityId;
    if (!id) return;
    const url = PORTAL_URL + '?id=' + encodeURIComponent(id);
    if (typeof global.navigator.share === 'function') {
      try {
        await global.navigator.share({ title: 'A Network NFT Identity', url });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    try {
      await global.navigator.clipboard.writeText(url);
      toast('Link copied.', 'good');
    } catch (_) {
      toast(url);
    }
  }

  // ── Public authenticity check ──

  const METADATA_TEXT = {
    match: 'Matches the metadata hash sealed on Layer 1',
    mismatch: 'Does not match the metadata hash sealed on Layer 1 — please contact support',
    revoked: 'Withdrawn: revoked by A Network support',
    unavailable: 'Unavailable right now — the Layer 1 result above still applies',
  };

  async function verify(input) {
    const seq = ++state.verifySeq;
    const field = $('nid-verify-input');
    $('nid-verify-result').hidden = true;
    let query;
    try {
      query = lookupQuery(input);
    } catch (e) {
      field.setAttribute('aria-invalid', 'true');
      return setMsg('nid-verify-msg', e.message, 'bad');
    }
    field.removeAttribute('aria-invalid');
    field.value = query.value;
    setMsg('nid-verify-msg', 'Checking A Network Layer 1…');
    let res;
    try {
      res = await fetch(NODE + query.path, { headers: { accept: 'application/json' }, cache: 'no-store' });
    } catch (_) {
      if (seq === state.verifySeq) setMsg('nid-verify-msg', 'Could not reach A Network Layer 1. Check your connection and try again.', 'bad');
      return;
    }
    if (seq !== state.verifySeq) return;
    if (!res.ok && [404, 405, 410, 501].indexOf(res.status) < 0) {
      return setMsg('nid-verify-msg', 'A Network Layer 1 did not answer (HTTP ' + res.status + '). Try again later.', 'bad');
    }
    const body = res.ok ? await res.json().catch(() => null) : null;
    const record = body ? await verifyRecord(body, query) : null;
    if (seq !== state.verifySeq) return;
    if (!record) return setMsg('nid-verify-msg', 'Not found on A Network Layer 1.', 'bad');
    const meta = record.sealed ? await fetchMetadata(record) : null;
    if (seq !== state.verifySeq) return;
    setMsg('nid-verify-msg', '');
    renderRecord(record, meta, seq);
  }

  async function fetchMetadata(record) {
    try {
      const res = await fetch(API + '/nft-identity/metadata/' + encodeURIComponent(record.identityId), { headers: { accept: 'application/json' }, cache: 'no-store' });
      return await metadataCheck(res.status, res.status === 200 ? await res.text() : null, record);
    } catch (_) {
      return { state: 'unavailable', matches: null };
    }
  }

  function renderRecord(r, meta, seq) {
    const verdict = verdictFor(r, meta);
    const revoked = Boolean(meta && meta.state === 'revoked');
    $('nid-verdict').className = 'verdict ' + verdict.tone;
    $('nid-verdict').textContent = verdict.text;

    const dl = $('nid-verify-record');
    clear(dl);
    addRow(dl, 'Identity id', r.identityId, true);
    addRow(dl, 'Owner wallet', r.owner, true);
    addRow(dl, 'Status', r.status || '—');
    addRow(dl, 'Block height', r.blockHeight != null ? '#' + fmt(r.blockHeight) : '—');
    addRow(dl, 'Block hash', r.blockHash || '—', Boolean(r.blockHash));
    addRow(dl, 'Sealed at', r.sealedAt ? formatTime(r.sealedAt) : '—');
    addRow(dl, 'Metadata hash', r.metadataHash || '—', Boolean(r.metadataHash));
    addRow(dl, 'Artwork hash', r.artworkHash || '—', Boolean(r.artworkHash));
    addRow(dl, 'Standard', r.standard || '—');
    addRow(dl, 'Identity id check', r.derived ? 'Matches the owner wallet' : 'Does not match the owner wallet');
    if (r.sealed) addRow(dl, 'Metadata', METADATA_TEXT[meta.state === 'ok' ? (meta.matches ? 'match' : 'mismatch') : meta.state]);

    const art = $('nid-verify-art');
    const artSrc = artworkUrl(r.identityId);
    art.hidden = !r.sealed || revoked || art.dataset.failed === artSrc;
    if (!art.hidden) {
      art.src = artSrc;
      art.alt = 'Artwork of NFT Identity ' + r.identityId;
    }
    $('nid-verify-result').hidden = false;

    if (!r.sealed) return;
    fetch(API + '/public/badge/' + encodeURIComponent(r.owner), { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const badge = normalizeBadge(data && data.badge);
        if (badge && seq === state.verifySeq) addRow(dl, 'Current badge', badge === 'gold' ? 'Business (Gold)' : badge === 'blue' ? 'Premium (Blue)' : 'None');
      })
      .catch(() => {});
  }

  // ── Wiring ──

  if (!Auth) {
    toast('Sign-in could not load. Reload the page.', 'bad');
    $('nid-login').disabled = true;
  }

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const trigger = target.closest('button[aria-controls^="tip-"]');
    if (trigger) {
      const same = Boolean(state.tip) && state.tip.btn === trigger;
      closeTip(same);
      if (!same) openTip(trigger);
      return;
    }
    if (target.closest('.tip-close')) return closeTip(true);
    if (state.tip && !state.tip.tip.contains(target)) closeTip(false);
    const copy = target.closest('button[data-copy]');
    if (copy) copyFrom(copy);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.tip) {
      event.preventDefault();
      closeTip(true);
    }
  });
  document.addEventListener('focusin', (event) => {
    if (state.tip && !state.tip.tip.contains(event.target) && event.target !== state.tip.btn) closeTip(false);
  });
  global.addEventListener('resize', placeTip);
  global.addEventListener('scroll', placeTip, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPolling();
    else if (state.view && state.view.poll && signedIn()) refreshStatus(true);
  });

  $('nid-login').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    try {
      await Auth.beginLogin({ clientId: CLIENT_ID, redirectUri: global.location.origin + '/identity/', scope: SCOPE });
    } catch (e) {
      btn.disabled = false;
      toast(errorText(e, 'Could not start sign-in.'), 'bad');
    }
  });
  $('nid-logout').addEventListener('click', async () => {
    await Auth.logout();
    showSignedOut();
    toast('Signed out.', 'good');
    $('nid-account-title').focus();
  });
  $('nid-refresh').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    try { await refreshStatus(); } finally { btn.disabled = false; }
  });
  $('nid-name').addEventListener('input', onDesignInput);
  document.querySelectorAll('input[name="nid-theme"], input[name="nid-frame"]').forEach((input) => input.addEventListener('change', onDesignInput));
  AGREEMENT_IDS.forEach((id) => $(id).addEventListener('change', updateGate));
  global.addEventListener('pageshow', () => { $('nid-login').disabled = !Auth; });
  $('nid-continue').addEventListener('click', onContinue);
  $('nid-app-cancel').addEventListener('click', () => {
    state.runSeq++;
    resetClaim();
    updateGate();
    setMsg('nid-claim-msg', 'Request cancelled on this page. If it is still open in the app, it expires by itself.');
    $('nid-continue').focus();
  });
  $('nid-confirm').addEventListener('click', () => confirmPayment(''));
  $('nid-txid-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const field = $('nid-txid');
    let txid;
    try {
      txid = txidOf(field.value);
    } catch (e) {
      field.setAttribute('aria-invalid', 'true');
      return setMsg('nid-pay-msg', e.message, 'bad');
    }
    field.removeAttribute('aria-invalid');
    confirmPayment(txid);
  });
  document.querySelectorAll('input[name="nid-tier"], #nid-accept-badge').forEach((input) => input.addEventListener('change', updateBadgeGate));
  $('nid-badge-continue').addEventListener('click', onBadgeContinue);
  $('nid-verify-form').addEventListener('submit', (event) => {
    event.preventDefault();
    verify($('nid-verify-input').value);
  });
  $('nid-identity-verify').addEventListener('click', () => {
    if (!state.view || !state.view.identityId) return;
    $('nid-verify-input').value = state.view.identityId;
    $('nid-verify-title').focus();
    verify(state.view.identityId);
  });
  $('nid-share').addEventListener('click', shareIdentity);
  ['nid-art', 'nid-verify-art', 'nid-avatar-img'].forEach((id) => $(id).addEventListener('error', (event) => {
    const img = event.currentTarget;
    img.dataset.failed = img.getAttribute('src') || '';
    img.hidden = true;
  }));

  updateGate();
  loadConfig();
  if (Auth) {
    if (typeof Auth.configure === 'function') Auth.configure({ clientId: CLIENT_ID });
    (async () => {
      let redirected = false;
      try {
        redirected = Boolean(await Auth.handleRedirect());
        if (redirected) toast('Signed in with A Network.', 'good');
      } catch (e) {
        toast(errorText(e, 'Sign-in failed. Please try again.'), 'bad');
      }
      await loadAccount();
      if (redirected && signedIn()) $('nid-user-title').focus();
    })();
  }
  // Metadata external_url points at ?id=ANID-…; ?verify= is accepted too.
  const params = new URLSearchParams(global.location.search);
  const verifyParam = str(params.get('id') || params.get('verify')).slice(0, 64);
  if (verifyParam) {
    $('nid-verify-input').value = verifyParam;
    $('nid-verify-title').focus();
    verify(verifyParam);
  }
})(typeof window !== 'undefined' ? window : globalThis);
