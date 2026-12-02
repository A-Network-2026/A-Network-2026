/**
 * identity-portal.js — A Network NFT Identity portal (https://a-network.net/identity/).
 *
 * Sign-in is ANET Auth (assets/js/anet-auth.js, client "anet-nft-portal"); this page never holds a
 * wallet key. The owner claim (action-v1 "nft_identity_claim") is signed by the ANET Wallet extension
 * when it holds the account wallet, otherwise approved in the A Network app. The one-time 20 PI fee is
 * paid only in Pi Browser through the official Pi SDK, and only while the server reports
 * payments_enabled. Network data is rendered with textContent or as an <img> source, never as HTML.
 * Pure helpers are exported as window.AnetIdentityPortal (tests/frontend/identity-portal.test.mjs).
 */
(function (global) {
  'use strict';

  const API = 'https://api.a-network.net';
  const NODE = 'https://explorer.a-network.net';
  const PORTAL_URL = 'https://a-network.net/identity/';
  const CLIENT_ID = 'anet-nft-portal';
  const SCOPE = 'openid profile wallet nft';
  const PRICE_PI = 20;
  const GOLD_SESSIONS = 1000;
  const RECEIVING_WALLET = 'GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5';
  const PI_SDK_URL = 'https://sdk.minepi.com/pi-sdk.js';
  const PAYMENT_MEMO = 'A Network NFT Identity';
  const CLAIM_ACTION = 'nft_identity_claim';
  const CLAIM_SUMMARY = 'Claim your A Network NFT Identity';
  const THEMES = ['aurora', 'midnight', 'ember', 'forest', 'ocean'];
  const FRAMES = ['classic', 'hex', 'circle'];
  const POLICY_VERSIONS = { terms: 'nft-terms-2026-12-02', payment: 'nft-payment-2026-12-02', privacy: 'privacy-2026-12-02', badge: 'badge-2026-12-02' };
  const CLOSED_MESSAGE = 'Checkout is not open yet — no payment can be made.';
  const REVOKED_TEXT = 'Revoked by A Network support — the badge was removed; the Layer 1 record remains for history';
  const PI_BROWSER_MESSAGE = 'Payments are made only in Pi Browser: open ' + PORTAL_URL + ' in Pi Browser and continue with the same A Network account.';
  const BADGE_LABELS = { NONE: 'Regular (no badge)', BLUE: 'Blue badge', GOLD: 'Gold badge' };
  const WALLET_RE = /^ANET[0-9A-F]{36}$/;
  const IDENTITY_RE = /^ANID-[0-9A-F]{20}$/;
  const HASH_RE = /^[0-9a-f]{64}$/;
  const INVOICE_RE = /^[A-Za-z0-9._:-]{1,128}$/;
  const MAINNET_CHAIN_ID = 'anet-private-mainnet-1';
  // Same display-name rules as the server's renderer: letters, marks, digits, space, dot, underscore, hyphen.
  const NAME_RE = /^[\p{L}\p{M}\p{Nd} ._-]+$/u;
  const RFC3339_RE = /^(\d{4}-\d{2}-\d{2})[Tt](\d{2}:\d{2}:\d{2})(?:\.(\d+))?([Zz]|[+-]\d{2}:\d{2})$/;

  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const str = (value) => (value == null ? '' : String(value));
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

  // Server status strings (rmp-site loadNftIdentityState) → the portal's six views. Anything else is
  // "unknown", which never offers checkout.
  const STATUS_KEYS = {
    none: 'none',
    awaiting_payment: 'awaiting_payment',
    paid_pending_issuance: 'processing',
    payment_confirmed: 'processing',
    issued: 'issued',
    payment_review: 'review',
    under_review: 'review',
    revoked: 'revoked',
  };
  const VIEWS = {
    none: { tone: 'info', title: 'No NFT Identity yet', message: 'NFT Identity is optional. You can design and create yours below.' },
    awaiting_payment: { tone: 'warn', title: 'Awaiting payment', message: 'Your checkout is saved, but no payment has been confirmed yet.' },
    processing: { tone: 'info', title: 'Payment confirmed — issuance processing', message: 'Your payment is confirmed and your NFT Identity is being recorded on A Network Layer 1. No further payment is needed. This page refreshes by itself.' },
    issued: { tone: 'good', title: 'NFT Identity issued', message: 'Your NFT Identity is sealed on A Network Layer 1.' },
    review: { tone: 'warn', title: 'Payment under review', message: 'We are checking your payment against Pi Network records. Do not pay again. If you need help, contact support.' },
    revoked: { tone: 'bad', title: 'NFT Identity revoked', message: 'This NFT Identity has been revoked and shows no badge. If you think this is a mistake, contact support.' },
    unknown: { tone: 'warn', title: 'Status unavailable', message: 'We could not read your NFT Identity status. Refresh in a moment or contact support. Do not pay again.' },
  };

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

  function isPiBrowser(userAgent) {
    return /\bPiBrowser\//i.test(str(userAgent));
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

  function payGate(s) {
    const reasons = [];
    if (!s.paymentsOpen) {
      reasons.push(CLOSED_MESSAGE);
    } else {
      if (!s.claimSigned) reasons.push('Sign the claim with your wallet (step 2).');
      if (!(s.terms === true && s.privacy === true && s.nftAck === true)) reasons.push('Tick all three boxes (step 3).');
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

  function countOf(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function badgeFor(issued, sessions) {
    if (!issued) return 'NONE';
    return countOf(sessions) >= GOLD_SESSIONS ? 'GOLD' : 'BLUE';
  }

  function normalizeBadge(value) {
    const badge = str(value).trim().toUpperCase();
    if (badge === 'REGULAR') return 'NONE';
    return has(BADGE_LABELS, badge) ? badge : '';
  }

  function sessionProgress(sessions) {
    const n = countOf(sessions);
    return {
      value: Math.min(n, GOLD_SESSIONS),
      max: GOLD_SESSIONS,
      remaining: Math.max(0, GOLD_SESSIONS - n),
      percent: Math.min(100, Math.floor((n * 100) / GOLD_SESSIONS)),
      gold: n >= GOLD_SESSIONS,
    };
  }

  function invoiceOf(data) {
    const id = str(isObject(data) ? data.invoice_id : '');
    return INVOICE_RE.test(id) ? id : '';
  }

  function heightOf(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }

  function statusView(raw) {
    const data = isObject(raw) ? raw : {};
    const identity = [data.nft, data.identity].find(isObject) || {};
    const pick = (...keys) => {
      for (const k of keys) {
        if (identity[k] != null) return identity[k];
        if (data[k] != null) return data[k];
      }
      return null;
    };
    const status = str(data.status != null ? data.status : data.state).trim().toLowerCase();
    const key = has(STATUS_KEYS, status) ? STATUS_KEYS[status] : 'unknown';
    const view = VIEWS[key];
    const sessions = countOf(pick('verified_sessions', 'verifiedSessions'));
    const identityId = str(pick('identity_id')).toUpperCase();
    return {
      key,
      status,
      tone: view.tone,
      title: view.title,
      message: view.message,
      sessions,
      progress: sessionProgress(sessions),
      badge: key === 'issued' ? (normalizeBadge(data.badge) || badgeFor(true, sessions)) : 'NONE',
      badgeWhenIssued: badgeFor(true, sessions),
      canCreate: key === 'none',
      awaitingPayment: key === 'awaiting_payment',
      poll: key === 'processing',
      identityId: IDENTITY_RE.test(identityId) ? identityId : '',
      displayName: str(pick('display_name')).slice(0, 64),
      blockHeight: heightOf(pick('block_height', 'issued_block_height')),
      invoiceId: invoiceOf({ invoice_id: pick('invoice_id') }),
      expiresAt: key === 'awaiting_payment' && Number.isFinite(Date.parse(str(pick('expires_at')))) ? str(pick('expires_at')) : '',
      reason: str(pick('reason', 'failure_reason', 'revoked_reason')).slice(0, 300),
    };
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
      verifiedSessions: r.verified_sessions != null ? countOf(r.verified_sessions) : null,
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
    if (record.status === 'rejected') return { tone: 'bad', text: 'Rejected by A Network Layer 1' + (record.reason ? ': ' + record.reason : '.') };
    return { tone: 'warn', text: 'Unrecognised status “' + record.status + '”. Not confirmed.' };
  }

  global.AnetIdentityPortal = {
    CLIENT_ID, SCOPE, PRICE_PI, GOLD_SESSIONS, RECEIVING_WALLET, POLICY_VERSIONS, CLOSED_MESSAGE,
    normalizeDisplayName, designFrom, identityIdFor, buildClaimPayload, canonicalJson, checkClaimAuth,
    isPiBrowser, isPortalSession, paymentsOpen, payGate, buildCheckoutBody, statusView, sessionProgress, badgeFor,
    previewFrom, checkPreview, svgDataUrl, appDeepLink, lookupQuery, verifyRecord, metadataCheck, verdictFor, REVOKED_TEXT,
  };

  // ── Page ──
  const document = global.document;
  if (!document || !document.getElementById('nid-account')) return;

  const Auth = global.AnetAuth;
  const $ = (id) => document.getElementById(id);
  const inPiBrowser = isPiBrowser(global.navigator && global.navigator.userAgent);
  const state = {
    config: null, open: false, user: null, wallet: '', view: null,
    preview: null, previewSeq: 0, previewTimer: 0,
    claim: null, signSeq: 0, signing: false, paying: false,
    pollTimer: 0, verifySeq: 0, toastTimer: 0,
  };
  const AGREEMENT_IDS = ['nid-accept-terms', 'nid-accept-privacy', 'nid-accept-nft'];
  const THEME_LABELS = { aurora: 'Aurora', midnight: 'Midnight', ember: 'Ember', forest: 'Forest', ocean: 'Ocean' };
  const FRAME_LABELS = { classic: 'Classic', hex: 'Hexagon', circle: 'Circle' };

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  function toast(message, tone) {
    const el = $('nid-status');
    clearTimeout(state.toastTimer);
    el.className = 'status' + (tone ? ' ' + tone : '');
    el.textContent = str(message).slice(0, 300);
    if (message && tone !== 'bad') {
      state.toastTimer = setTimeout(() => { el.textContent = ''; el.className = 'status'; }, 12000);
    }
  }

  function setMsg(id, message, tone) {
    const el = $(id);
    el.className = 'msg' + (tone ? ' ' + tone : '');
    el.textContent = str(message).slice(0, 400);
  }

  // Error codes returned by the NFT Identity service (rmp-site routes/nftIdentity.js).
  const ERROR_TEXT = {
    payments_disabled: CLOSED_MESSAGE,
    pi_not_configured: CLOSED_MESSAGE,
    policy_outdated: 'The policies were updated. Reload this page, review the new versions and accept them again.',
    acceptance_required: 'Tick all three boxes before checkout.',
    account_not_eligible: 'This account cannot create an NFT Identity. Contact support if you think this is a mistake.',
    wallet_mismatch: 'The claim must be signed by the wallet of this account.',
    invalid_claim: 'The signed claim was not accepted. Please sign the claim again.',
    already_issued: 'This account already has an NFT Identity.',
    already_paid: 'A payment for your NFT Identity is already confirmed. Do not pay again.',
    support_required: 'Your NFT Identity needs a support review. Do not pay again; contact support.',
    identity_taken: 'This wallet already has an NFT Identity.',
    invoice_exists: 'A checkout is already open. Refresh the status.',
    invoice_expired: 'This checkout expired. Refresh the status and start again.',
    invoice_not_payable: 'This checkout can no longer be paid. Refresh the status.',
    invoice_not_found: 'No matching checkout was found. Refresh the status.',
    invoice_mismatch: 'The Pi payment does not match your checkout.',
    payment_in_progress: 'Another payment for this checkout is in progress. Finish or cancel it in Pi first.',
    duplicate_payment: 'This Pi payment is already linked to a checkout.',
    payment_review: 'Your payment needs a manual review. Do not pay again: it is checked against Pi Network records. Contact support if you need help.',
    no_wallet: 'Your account has no wallet that can sign yet. Set up or migrate your wallet in the A Network app, then try again.',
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
    if (status === 422) return 'The Pi payment could not be matched to your checkout (' + (code || 'unverified') + ').';
    if (status === 429) return 'Too many requests. Wait a moment and try again.';
    if (status >= 500) return 'The A Network service had a problem (HTTP ' + status + '). Please try again later.';
    const message = str(e && e.message);
    if (!status && /failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
      return 'Could not reach A Network. Check your connection and try again.';
    }
    return message ? message.slice(0, 300) : (fallback || 'Something went wrong. Please try again.');
  }

  const signedIn = () => isPortalSession(Auth.session());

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

  function setBadge(el, badge, suffix) {
    el.className = 'nid-badge ' + (badge === 'GOLD' ? 'gold' : badge === 'BLUE' ? 'blue' : 'none');
    el.textContent = BADGE_LABELS[badge] + (suffix || '');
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
    return Number.isFinite(ms) ? new Date(ms).toLocaleString() : value;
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
    const notice = $('nid-checkout-state');
    notice.textContent = CLOSED_MESSAGE;
    notice.hidden = state.open;
    if (state.view && state.view.awaitingPayment) renderAwaiting();
    updateGate();
  }

  // ── Account and status ──

  function showSignedOut() {
    stopPolling();
    resetClaim();
    state.user = null;
    state.wallet = '';
    state.view = null;
    state.preview = null;
    $('nid-signed-out').hidden = false;
    $('nid-signed-in').hidden = true;
    $('nid-create').hidden = true;
    $('nid-login').disabled = false;
  }

  function setState(view) {
    const box = $('nid-state');
    box.className = 'state ' + (view.tone === 'info' ? '' : view.tone);
    $('nid-state-title').textContent = view.title;
    $('nid-state-msg').textContent = view.message;
  }

  async function loadAccount() {
    if (!signedIn()) return showSignedOut();
    $('nid-signed-out').hidden = true;
    $('nid-signed-in').hidden = false;
    setState({ tone: 'info', title: 'Loading your NFT Identity…', message: '' });
    try {
      state.user = (await call('/oauth/userinfo')) || {};
    } catch (e) {
      if (signedIn()) setState({ tone: 'warn', title: 'Account unavailable', message: errorText(e) });
      else toast(errorText(e), 'bad');
      return;
    }
    const wallet = str(state.user.wallet_address).trim().toUpperCase();
    state.wallet = WALLET_RE.test(wallet) ? wallet : '';
    const badge = normalizeBadge(state.user.badge);
    $('nid-user').textContent = 'Signed in with A Network' + (badge ? ' · ' + BADGE_LABELS[badge] : '');
    $('nid-wallet').textContent = state.wallet || 'No wallet that can sign yet';
    await refreshStatus();
  }

  async function refreshStatus() {
    if (!signedIn()) return showSignedOut();
    let view;
    try {
      view = statusView(await call('/nft-identity/status'));
    } catch (e) {
      if (!signedIn()) return toast(errorText(e), 'bad');
      view = Object.assign(statusView(null), { message: errorText(e) + ' Do not pay again while the status is unavailable.' });
    }
    renderStatus(view);
  }

  function stopPolling() {
    clearTimeout(state.pollTimer);
    state.pollTimer = 0;
  }

  function renderStatus(view) {
    state.view = view;
    setState(view);
    if (view.canCreate && !state.wallet) {
      $('nid-state-msg').textContent = 'Your account has no wallet that can sign yet. Set up or migrate your wallet in the A Network app, then come back.';
    }

    $('nid-progress-box').hidden = false;
    $('nid-sessions').textContent = fmt(view.sessions);
    $('nid-progress').value = view.progress.value;
    $('nid-progress').textContent = view.progress.percent + '%';
    $('nid-progress-hint').textContent = view.progress.gold
      ? 'You have reached 1,000 verified mining sessions, so an issued NFT Identity shows the Gold badge.'
      : fmt(view.progress.remaining) + ' more verified mining sessions to reach Gold. The Blue → Gold upgrade is automatic and free.';

    const showIdentity = Boolean(view.identityId) && ['issued', 'processing', 'review', 'revoked'].indexOf(view.key) >= 0;
    $('nid-identity').hidden = !showIdentity;
    if (showIdentity) {
      const art = $('nid-art');
      const src = API + '/nft-identity/artwork/' + encodeURIComponent(view.identityId) + '.svg';
      art.hidden = view.key === 'revoked' || art.dataset.failed === src;
      if (!art.hidden && art.getAttribute('src') !== src) {
        art.src = src;
        art.alt = 'Artwork of NFT Identity ' + view.identityId;
      }
      $('nid-identity-id').textContent = view.identityId;
      $('nid-identity-name').textContent = view.displayName || '—';
      $('nid-identity-block').textContent = view.blockHeight != null ? '#' + fmt(view.blockHeight) : 'Not sealed yet';
      if (view.key === 'issued') setBadge($('nid-badge'), view.badge);
      else if (view.key === 'revoked') setBadge($('nid-badge'), 'NONE');
      else setBadge($('nid-badge'), view.badgeWhenIssued, ' once issued');
    }

    $('nid-awaiting').hidden = !view.awaitingPayment;
    if (view.awaitingPayment) renderAwaiting();

    $('nid-reason').hidden = !view.reason;
    $('nid-reason').textContent = view.reason ? 'Details: ' + view.reason : '';

    const canCreate = view.canCreate && Boolean(state.wallet);
    const opening = canCreate && $('nid-create').hidden;
    $('nid-create').hidden = !canCreate;
    if (!canCreate) resetClaim();
    if (opening) {
      state.preview = null;
      AGREEMENT_IDS.forEach((id) => { $(id).checked = false; });
      renderBadgePreview(view.sessions);
      renderClaimDetails();
      schedulePreview(0);
    }
    updateGate();

    stopPolling();
    if (view.poll) state.pollTimer = setTimeout(refreshStatus, 20000);
  }

  function renderAwaiting() {
    const view = state.view;
    let text;
    if (!state.open) text = 'Your checkout is saved. ' + CLOSED_MESSAGE;
    else if (!inPiBrowser) text = 'Your checkout is saved. ' + PI_BROWSER_MESSAGE + ' Then tap “Pay 20 PI with Pi”.';
    else if (!view.invoiceId) text = 'Your checkout is saved, but its invoice could not be loaded. Refresh the status or contact support.';
    else text = 'Your checkout is saved and you accepted the policies. Pay 20 PI with Pi to finish.';
    if (state.open && view.expiresAt) {
      text += ' Unpaid checkouts expire at ' + new Date(Date.parse(view.expiresAt)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '; after that, start again.';
    }
    $('nid-awaiting-msg').textContent = text;
    const btn = $('nid-resume-pay');
    btn.hidden = !(state.open && inPiBrowser && view.invoiceId);
    btn.disabled = state.paying;
  }

  // ── Create: design and live preview ──

  function readDesign() {
    return designFrom({ displayName: $('nid-name').value, theme: $('nid-theme').value, frame: $('nid-frame').value });
  }

  function onDesignInput() {
    resetClaim();
    state.preview = null;
    renderClaimDetails();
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

  function renderBadgePreview(sessions) {
    const badge = badgeFor(true, sessions);
    setBadge($('nid-preview-badge'), badge);
    $('nid-preview-note').textContent = badge === 'GOLD'
      ? 'You have at least 1,000 verified mining sessions.'
      : 'Gold at 1,000 verified mining sessions (you have ' + fmt(countOf(sessions)) + '). The upgrade is automatic and free.';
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
      renderBadgePreview(preview.verifiedSessions != null ? preview.verifiedSessions : (state.view ? state.view.sessions : 0));
      setMsg('nid-preview-msg', preview.claimReady ? '' : 'The preview did not include the claim details, so the claim cannot be signed yet.', preview.claimReady ? '' : 'warn');
    } catch (e) {
      if (seq !== state.previewSeq) return;
      state.preview = null;
      setMsg('nid-preview-msg', 'Preview unavailable: ' + errorText(e), 'bad');
    }
    renderClaimDetails();
    updateGate();
  }

  function renderClaimDetails() {
    const p = state.preview;
    const ready = Boolean(p && p.claimReady && state.wallet);
    $('nid-claim-details').hidden = !ready;
    if (!ready) return;
    $('nid-claim-id').textContent = p.identityId;
    $('nid-claim-owner').textContent = state.wallet;
    $('nid-claim-mh').textContent = p.metadataHash;
    $('nid-claim-ah').textContent = p.artworkHash;
  }

  // ── Create: wallet claim ──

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

  async function onSign() {
    const preview = state.preview;
    if (!state.open) return setMsg('nid-claim-msg', CLOSED_MESSAGE, 'warn');
    if (!preview || !preview.claimReady) return setMsg('nid-claim-msg', 'Wait for the preview to finish first.', 'warn');
    let payload;
    try {
      payload = buildClaimPayload({ identityId: preview.identityId, owner: state.wallet, metadataHash: preview.metadataHash, artworkHash: preview.artworkHash });
    } catch (e) {
      return setMsg('nid-claim-msg', e.message, 'bad');
    }
    resetClaim();
    const seq = state.signSeq;
    state.signing = true;
    updateGate();
    try {
      let result = await signWithExtension(payload);
      if (seq !== state.signSeq) return;
      if (!result) {
        setMsg('nid-claim-msg', 'Waiting for approval in the A Network app…');
        result = await Auth.requestAppSignature(
          { kind: 'action', action_type: CLAIM_ACTION, payload, summary: CLAIM_SUMMARY },
          { onCreated: (created) => { if (seq === state.signSeq) showAppRequest(created); } },
        );
      }
      if (seq !== state.signSeq) return;
      const auth = await checkClaimAuth(result, payload);
      if (seq !== state.signSeq || state.preview !== preview) return;
      state.claim = { preview, auth };
      setMsg('nid-claim-msg', 'Claim signed by ' + auth.wallet + '.', 'good');
      toast('Claim signed. Review and accept the policies to continue.', 'good');
    } catch (e) {
      if (seq === state.signSeq) setMsg('nid-claim-msg', errorText(e, 'Signing failed. Please try again.'), 'bad');
    } finally {
      if (seq === state.signSeq) {
        state.signing = false;
        hideAppRequest();
        updateGate();
      }
    }
  }

  // ── Create: policy acceptance and payment ──

  function updateGate() {
    const signed = claimSigned();
    const gate = payGate({
      paymentsOpen: state.open,
      claimSigned: signed,
      terms: $('nid-accept-terms').checked,
      privacy: $('nid-accept-privacy').checked,
      nftAck: $('nid-accept-nft').checked,
      busy: state.paying,
    });
    const pay = $('nid-pay');
    pay.disabled = !gate.enabled;
    pay.textContent = inPiBrowser ? 'Pay 20 PI with Pi' : 'Save checkout — pay in Pi Browser';
    const reasons = $('nid-pay-reasons');
    clear(reasons);
    gate.reasons.forEach((reason) => {
      const li = document.createElement('li');
      li.textContent = reason;
      reasons.appendChild(li);
    });
    $('nid-closed').hidden = state.open;
    $('nid-pay-where').textContent = inPiBrowser
      ? 'You are in Pi Browser. Paying opens the official Pi payment sheet for exactly 20 PI to A Network’s receiving wallet.'
      : 'Payments are made only in Pi Browser. Here you can save your checkout (design, signed claim and acceptance). Then open ' + PORTAL_URL + ' in Pi Browser, continue with the same A Network account and pay 20 PI there. Nothing is charged on this device.';
    const sign = $('nid-sign');
    sign.disabled = !state.open || state.signing || signed || !(state.preview && state.preview.claimReady);
    sign.textContent = signed ? 'Claim signed' : state.signing ? 'Waiting for signature…' : 'Sign the claim';
    if ($('nid-signed-in').hidden === false && state.view && state.view.awaitingPayment) renderAwaiting();
  }

  function loadPiSdk() {
    if (!loadPiSdk.ready) {
      loadPiSdk.ready = new Promise((resolve, reject) => {
        const done = () => (global.Pi ? resolve(global.Pi) : reject(new Error('The Pi SDK did not start. Update Pi Browser and try again.')));
        if (global.Pi) return done();
        const script = document.createElement('script');
        script.src = PI_SDK_URL;
        script.async = true;
        script.onload = done;
        script.onerror = () => reject(new Error('Could not load the Pi SDK. Check your connection and try again.'));
        document.head.appendChild(script);
      }).then((Pi) => {
        Pi.init({ version: '2.0' });
        return Pi;
      });
      loadPiSdk.ready.catch(() => { loadPiSdk.ready = null; });
    }
    return loadPiSdk.ready;
  }

  function reportIncomplete(payment) {
    const p = isObject(payment) ? payment : {};
    const txid = str(p.transaction && p.transaction.txid);
    const body = { payment: { identifier: str(p.identifier), transaction: txid ? { txid } : null } };
    return call('/nft-identity/pi/incomplete', { body })
      .catch((e) => { toast('Could not verify the unfinished Pi payment: ' + errorText(e), 'bad'); });
  }

  // Pi payment, only in Pi Browser and only while checkout is open. Screenshots or typed transaction
  // hashes are never accepted: the server verifies every payment with Pi Network.
  async function payWithPi(invoiceId, msgId) {
    const say = (message, tone) => setMsg(msgId, message, tone);
    if (!state.open) return say(CLOSED_MESSAGE, 'warn');
    if (!inPiBrowser) return say(PI_BROWSER_MESSAGE, 'warn');
    if (!INVOICE_RE.test(str(invoiceId))) throw new Error('The checkout has no invoice yet. Refresh the status and try again.');
    say('Opening Pi…');
    const Pi = await loadPiSdk();
    let incomplete = null;
    await Pi.authenticate(['payments', 'username'], (payment) => { incomplete = reportIncomplete(payment); });
    if (incomplete) {
      say('Found an unfinished Pi payment. It is being verified, so no new payment was started.');
      await incomplete;
      await refreshStatus();
      return;
    }
    const outcome = await new Promise((resolve, reject) => {
      const callbacks = {
        onReadyForServerApproval: (paymentId) => {
          say('Approving the payment…');
          call('/nft-identity/pi/approve', { body: { paymentId } }).catch(reject);
        },
        onReadyForServerCompletion: (paymentId, txid) => {
          say('Payment sent. Verifying it with Pi Network…');
          call('/nft-identity/pi/complete', { body: { paymentId, txid } }).then(() => resolve('completed'), reject);
        },
        onCancel: () => resolve('cancelled'),
        onError: (error) => reject(error instanceof Error ? error : new Error(str(error && error.message) || 'The Pi payment failed.')),
      };
      try {
        const pending = Pi.createPayment({ amount: PRICE_PI, memo: PAYMENT_MEMO, metadata: { invoice_id: invoiceId } }, callbacks);
        if (pending && typeof pending.catch === 'function') pending.catch(reject);
      } catch (e) {
        reject(e);
      }
    });
    if (outcome === 'cancelled') {
      say('You cancelled the Pi payment. Nothing was paid. You can try again.', 'warn');
    } else {
      say('Payment verified. Your NFT Identity is being issued.', 'good');
      toast('Payment verified. Your NFT Identity is being issued.', 'good');
    }
    await refreshStatus();
  }

  function paymentErrorText(e) {
    return errorText(e, 'The Pi payment did not complete.') + ' If 20 PI left your Pi wallet, do not pay again: reopen this page in Pi Browser and tap “Pay 20 PI with Pi” — the unfinished payment is verified first and no new payment starts. Or contact support.';
  }

  async function onPay() {
    const claim = state.claim;
    if ($('nid-pay').disabled || !claimSigned()) return;
    if (!state.open) return setMsg('nid-pay-msg', CLOSED_MESSAGE, 'warn');
    state.paying = true;
    updateGate();
    let checkedOut = false;
    try {
      const body = buildCheckoutBody({
        displayName: claim.preview.design.display_name,
        theme: claim.preview.design.theme,
        frame: claim.preview.design.frame,
        accept: { terms: $('nid-accept-terms').checked, privacy: $('nid-accept-privacy').checked, nft_ack: $('nid-accept-nft').checked },
        config: state.config,
        locale: global.navigator && global.navigator.language,
        claimAuth: claim.auth,
      });
      setMsg('nid-pay-msg', 'Saving your checkout…');
      const checkout = await call('/nft-identity/checkout', { body });
      checkedOut = true;
      if (!inPiBrowser) {
        toast('Checkout saved. No payment has been made yet — pay 20 PI in Pi Browser.', 'good');
        await refreshStatus();
        return;
      }
      await payWithPi(invoiceOf(checkout), 'nid-pay-msg');
    } catch (e) {
      const text = checkedOut ? paymentErrorText(e) : errorText(e, 'Checkout failed. Please try again.');
      setMsg('nid-pay-msg', text, 'bad');
      toast(text, 'bad');
      if (checkedOut) refreshStatus();
    } finally {
      state.paying = false;
      updateGate();
    }
  }

  async function onResumePay() {
    const view = state.view;
    if (!view || !view.awaitingPayment || state.paying) return;
    state.paying = true;
    renderAwaiting();
    try {
      await payWithPi(view.invoiceId, 'nid-resume-msg');
    } catch (e) {
      setMsg('nid-resume-msg', paymentErrorText(e), 'bad');
      refreshStatus();
    } finally {
      state.paying = false;
      if (state.view && state.view.awaitingPayment) renderAwaiting();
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
    const artSrc = API + '/nft-identity/artwork/' + encodeURIComponent(r.identityId) + '.svg';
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
        if (badge && seq === state.verifySeq) addRow(dl, 'Current badge', BADGE_LABELS[badge]);
      })
      .catch(() => {});
  }

  // ── Wiring ──

  if (!Auth) {
    toast('Sign-in could not load. Reload the page.', 'bad');
    $('nid-login').disabled = true;
  }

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
  $('nid-theme').addEventListener('change', onDesignInput);
  $('nid-frame').addEventListener('change', onDesignInput);
  AGREEMENT_IDS.forEach((id) => $(id).addEventListener('change', updateGate));
  global.addEventListener('pageshow', () => { $('nid-login').disabled = !Auth; });
  $('nid-sign').addEventListener('click', onSign);
  $('nid-app-cancel').addEventListener('click', () => {
    resetClaim();
    updateGate();
    setMsg('nid-claim-msg', 'Request cancelled on this page. If it is still open in the app, it expires by itself.');
    $('nid-sign').focus();
  });
  $('nid-pay').addEventListener('click', onPay);
  $('nid-resume-pay').addEventListener('click', onResumePay);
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
  ['nid-art', 'nid-verify-art'].forEach((id) => $(id).addEventListener('error', (event) => {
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
      if (redirected && signedIn()) $('nid-account-title').focus();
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
