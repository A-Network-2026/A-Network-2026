/**
 * identity-portal.js — A Network NFT Identity portal (https://a-network.net/identity/).
 *
 * Sign in → Pay → Create. Sign-in is ANET Auth (assets/js/anet-auth.js, client "anet-nft-portal"); this
 * page never holds a wallet key. Pay: the policies are accepted and an order WITHOUT a design is created;
 * it is paid by a plain PI transfer on Pi Mainnet, from any wallet or exchange, to A Network's wallet with
 * the order's 10-digit memo or, without a memo, with the order's exact amount (for example 20.004821 PI), and
 * the server matches the payment. Create (once the payment is credited): an
 * official certificate design or the owner's own artwork (re-encoded by the server). The owner claim
 * (action-v1 "nft_identity_claim") returned by /design is signed by the ANET Wallet extension when it holds
 * the account wallet, otherwise approved in the A Network app, and attached with /create; the identity is
 * then sealed on A Network Layer 1. Badges (Premium (Blue) 5 PI, Business (Gold) 10 PI per 30 days) are paid
 * the same way. Artwork is only ever shown from the URL the API returns (status image_url, metadata.image)
 * or from data the API returned. Network data is rendered with textContent or as an <img> source, never as
 * HTML. Pure helpers are exported as window.AnetIdentityPortal (tests/frontend/identity-portal.test.mjs).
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
  const CLAIM_KEYS = ['artwork_hash', 'identity_id', 'metadata_hash', 'owner', 'route'];
  const THEMES = ['sapphire', 'emerald', 'ruby', 'pearl'];
  const FRAMES = ['classic', 'hex', 'circle'];
  const POLICY_VERSIONS = { terms: 'nft-terms-2026-12-03', payment: 'nft-payment-2026-12-03', privacy: 'privacy-2026-12-03', badge: 'badge-2026-12-03' };
  const STEPS = ['signin', 'pay', 'create', 'done'];
  // Own artwork as the server accepts it (rmp-site utils/nftUpload.js), checked here before it is sent.
  const UPLOAD_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
  const MIN_UPLOAD_SIDE = 256;
  const MAX_UPLOAD_PIXELS = 40000000;
  const ZOOM_MAX = 6;
  const ZOOM_TOGGLE = 2.5;
  const ZOOM_STEP = 1.5;
  const CLOSED_MESSAGE = 'Checkout is not open yet — no payment can be made.';
  const ORDER_INVALID = 'The payment details could not be verified. Do not pay; reload the page or contact support.';
  const REVOKED_TEXT = 'Revoked by A Network support — the badge was removed; the Layer 1 record remains for history';
  const WALLET_RE = /^ANET[0-9A-F]{36}$/;
  const IDENTITY_RE = /^ANID-[0-9A-F]{20}$/;
  const HASH_RE = /^[0-9a-f]{64}$/;
  const ORDER_RE = /^[A-Za-z0-9._:-]{1,128}$/;
  const MEMO_RE = /^[1-9][0-9]{9}$/;
  const PI_RE = /^(\d{1,12})(?:\.(\d{1,7}))?$/;
  const HTTPS_RE = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:[/?#][^\s"'<>\\]*)?$/;
  const WEBP_DATA_RE = /^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/;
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
    paid_awaiting_design: 'design',
    paid_pending_issuance: 'processing',
    issued: 'issued',
    payment_review: 'review',
    revoked: 'revoked',
  };
  // View → step of Sign in → Pay → Create → Done (revoked and unknown statuses show no step).
  const STEP_OF = { none: 'pay', awaiting_payment: 'pay', review: 'pay', design: 'create', processing: 'done', issued: 'done' };
  const VIEWS = {
    none: { tone: 'info', title: 'No NFT Identity yet', message: 'NFT Identity is optional. Pay below, then create your design.' },
    awaiting_payment: { tone: 'warn', title: 'Awaiting payment', message: 'Send the payment below to continue.' },
    design: { tone: 'good', title: 'Paid ✓', message: 'Create your NFT Identity below: an official design or your own artwork.' },
    processing: { tone: 'good', title: 'NFT Identity created ✓', message: '' },
    issued: { tone: 'good', title: 'NFT Identity issued', message: 'Sealed on A Network Layer 1.' },
    review: { tone: 'warn', title: 'Payment under review', message: 'Do not pay again. We are checking your payment; contact support if you need help.' },
    revoked: { tone: 'bad', title: 'NFT Identity revoked', message: 'It was revoked by A Network support and shows no badge. Contact support if you think this is a mistake.' },
    unknown: { tone: 'warn', title: 'Status unavailable', message: 'Refresh in a moment. Do not pay again while the status is unavailable.' },
  };
  // OrderView status → Pay panel state ("underpaid" and "confirming" are derived from received).
  const ORDER_KEYS = { awaiting_payment: 'awaiting', paid: 'paid', issued: 'paid', payment_review: 'review', expired: 'expired', cancelled: 'cancelled' };

  // ── Pure helpers (window.AnetIdentityPortal) ──

  async function sha256Hex(data) {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const digest = await global.crypto.subtle.digest('SHA-256', bytes);
    return hex(new Uint8Array(digest));
  }

  function base64Of(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return global.btoa(binary);
  }

  function bytesOfBase64(text) {
    const binary = global.atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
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

  // identity_id = "ANID-" + first 20 uppercase hex of sha256("anet-nft-identity-v1|" + OWNER).
  async function identityIdFor(owner) {
    return 'ANID-' + (await sha256Hex('anet-nft-identity-v1|' + walletAddress(owner))).slice(0, 20).toUpperCase();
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

  // Checks a signed action-v1 envelope before it is sent: the claim's owner wallet, mainnet, the exact claim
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

  // The step of Sign in → Pay → Create → Done for an NFT status ('' for revoked or unknown).
  function stepOf(status) {
    const s = str(status).trim().toLowerCase();
    const key = has(STATUS_KEYS, s) ? STATUS_KEYS[s] : '';
    return has(STEP_OF, key) ? STEP_OF[key] : '';
  }

  // Pay: "Continue to payment" needs open checkout and all three boxes ticked.
  function checkoutGate(s) {
    const reasons = [];
    if (!s.paymentsOpen) reasons.push(CLOSED_MESSAGE);
    else if (!(s.terms === true && s.privacy === true && s.nftAck === true)) reasons.push('Tick the three boxes.');
    return { enabled: reasons.length === 0 && !s.busy, reasons };
  }

  // Create: "Sign & create" needs a display name and either a checked official design or processed artwork
  // whose rights the owner confirmed. A paid order can always be completed, even while checkout is paused.
  function createGate(s) {
    const reasons = [];
    if (!s.nameOk) reasons.push('Enter a display name.');
    if (s.mode === 'upload') {
      if (!s.uploadReady) reasons.push(s.uploading ? 'Wait until your image is processed.' : 'Upload your artwork.');
      if (!s.rights) reasons.push('Confirm that you own the rights to the image.');
    } else if (s.nameOk && !s.previewReady) {
      reasons.push('Wait for the preview.');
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

  // POST /nft-identity/checkout: acceptance only. The design and the signed claim come after the payment.
  function buildCheckoutBody(input) {
    const i = input || {};
    const accept = i.accept || {};
    if (!(accept.terms === true && accept.privacy === true && accept.nft_ack === true)) throw new Error('Tick all three boxes before checkout.');
    return {
      accept: { terms: true, privacy: true, nft_ack: true },
      policy_versions: policyVersionsFrom(i.config),
      locale: str(i.locale || 'en').slice(0, 35),
    };
  }

  // POST /nft-identity/design: an official design (theme × frame) or the uploaded artwork, with the name.
  function designRequest(fields) {
    const f = fields || {};
    if (f.mode !== 'theme' && f.mode !== 'upload') throw new Error('Choose an official design or upload your own.');
    const displayName = normalizeDisplayName(f.displayName);
    if (f.mode === 'upload') return { design: 'upload', display_name: displayName };
    const theme = str(f.theme);
    const frame = str(f.frame);
    if (THEMES.indexOf(theme) < 0) throw new Error('Choose one of the themes.');
    if (FRAMES.indexOf(frame) < 0) throw new Error('Choose one of the frames.');
    return { design: 'theme', display_name: displayName, theme, frame };
  }

  // POST /nft-identity/create: the same design fields plus the signed claim.
  function buildCreateBody(request, claimAuth) {
    const r = request || {};
    if (!isObject(claimAuth)) throw new Error('Sign the claim first.');
    const body = designRequest({ mode: r.design, displayName: r.display_name, theme: r.theme, frame: r.frame });
    body.claim_auth = claimAuth;
    return body;
  }

  function heightOf(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }

  // A URL from the API (status image_url or metadata_url, metadata.image), used exactly as returned; only
  // https URLs are shown.
  function httpsUrl(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    return text.length <= 2048 && HTTPS_RE.test(text) ? text : '';
  }

  // The preview SVG becomes an <img> data URL (an image cannot run scripts), never markup in the page.
  function svgDataUrl(svg) {
    const text = str(svg).trim();
    if (!/<svg[\s>]/i.test(text.slice(0, 2048)) || text.length > 500000) throw new Error('The preview is not a valid SVG image.');
    return 'data:image/svg+xml;base64,' + base64Of(new TextEncoder().encode(text));
  }

  // A /design response → what the Create step shows and signs.
  function designResult(resp) {
    const r = isObject(resp) ? resp : {};
    const svg = typeof r.svg === 'string' ? r.svg : '';
    return {
      design: str(r.design),
      svg,
      imageSrc: svg ? svgDataUrl(svg) : '',
      metadata: isObject(r.metadata) ? r.metadata : null,
      identityId: str(r.identity_id),
      owner: str(r.owner),
      metadataHash: str(r.metadata_hash),
      artworkHash: str(r.artwork_hash),
      claimPayload: isObject(r.claim_payload) ? r.claim_payload : null,
    };
  }

  // Before anything is signed: the claim must be exactly the five claim fields, its identity id must derive
  // from its owner, and the hashes must match the artwork shown here (sha256 of the SVG, or of the processed
  // upload) and the metadata, which must describe this owner and design. Resolves with claim_payload exactly
  // as the server returned it; throws on any mismatch.
  async function checkDesign(result, expected) {
    const d = result || {};
    const request = (expected && expected.request) || {};
    if (d.design !== request.design) throw new Error('The server returned a different design. Please try again.');
    const p = d.claimPayload;
    if (!p || Object.keys(p).sort().join() !== CLAIM_KEYS.join() || p.route !== CLAIM_ACTION || !IDENTITY_RE.test(p.identity_id) ||
        !WALLET_RE.test(p.owner) || !HASH_RE.test(p.metadata_hash) || !HASH_RE.test(p.artwork_hash)) {
      throw new Error('The claim from the server is not valid. Reload the page and try again.');
    }
    if (p.identity_id !== d.identityId || p.owner !== d.owner || p.metadata_hash !== d.metadataHash || p.artwork_hash !== d.artworkHash) {
      throw new Error('The claim does not match the design from the server. Reload the page and try again.');
    }
    if ((await identityIdFor(p.owner)) !== p.identity_id) throw new Error('The identity id does not belong to the owner wallet.');
    if (request.design === 'upload') {
      if (p.artwork_hash !== expected.uploadHash) throw new Error('The artwork on the server is not the image shown here. Upload it again.');
    } else if (!d.svg || (await sha256Hex(d.svg)) !== p.artwork_hash) {
      throw new Error('The artwork does not match its hash.');
    }
    const m = d.metadata;
    if (!m || (await sha256Hex(canonicalJson(m))) !== p.metadata_hash) throw new Error('The metadata does not match its hash.');
    const fields = { identity_id: p.identity_id, owner: p.owner, name: request.display_name };
    if (request.design !== 'upload') Object.assign(fields, { theme: request.theme, frame: request.frame });
    Object.keys(fields).forEach((k) => {
      if (m[k] !== fields[k]) throw new Error('The metadata does not match your design (' + k + ').');
    });
    return p;
  }

  // Type and pixel size from the file header (PNG IHDR, JPEG SOFn, WebP VP8/VP8L/VP8X), or null when the
  // bytes are none of these formats. Width and height are 0 when the header cannot be read.
  function imageInfo(bytes) {
    const b = bytes || [];
    const n = b.length;
    const ascii = (i, len) => String.fromCharCode.apply(null, Array.from(b.slice(i, i + len)));
    const be16 = (i) => b[i] * 256 + b[i + 1];
    const be32 = (i) => be16(i) * 65536 + be16(i + 2);
    const le16 = (i) => b[i] + b[i + 1] * 256;
    const le24 = (i) => le16(i) + b[i + 2] * 65536;
    if (n >= 8 && b[0] === 0x89 && ascii(1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
      const ok = n >= 24 && ascii(12, 4) === 'IHDR';
      return { mime: 'image/png', width: ok ? be32(16) : 0, height: ok ? be32(20) : 0 };
    }
    if (n >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
      let i = 2;
      while (i + 9 < n && b[i] === 0xff) {
        const marker = b[i + 1];
        if (marker === 0xff) { i += 1; continue; }
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { mime: 'image/jpeg', width: be16(i + 7), height: be16(i + 5) };
        }
        const length = be16(i + 2);
        if (marker === 0xda || marker === 0xd9 || length < 2) break;
        i += 2 + length;
      }
      return { mime: 'image/jpeg', width: 0, height: 0 };
    }
    if (n >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
      const chunk = ascii(12, 4);
      if (chunk === 'VP8X' && n >= 30) return { mime: 'image/webp', width: 1 + le24(24), height: 1 + le24(27) };
      if (chunk === 'VP8L' && n >= 25 && b[20] === 0x2f) {
        const bits = b[21] + b[22] * 256 + b[23] * 65536 + b[24] * 16777216;
        return { mime: 'image/webp', width: 1 + (bits % 16384), height: 1 + (Math.floor(bits / 16384) % 16384) };
      }
      if (chunk === 'VP8 ' && n >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
        return { mime: 'image/webp', width: le16(26) % 16384, height: le16(28) % 16384 };
      }
      return { mime: 'image/webp', width: 0, height: 0 };
    }
    return null;
  }

  function megabytes(size) {
    return (Math.ceil((size / 1048576) * 10) / 10).toLocaleString('en-US');
  }

  // Own artwork, checked before it is uploaded: the browser's type and the size first, then (once read)
  // the real type and pixel size from the header. Throws a short message; returns the type to send.
  function checkUpload(file) {
    const f = file || {};
    const type = str(f.type).toLowerCase();
    const size = Number(f.size);
    if (type && UPLOAD_TYPES.indexOf(type === 'image/jpg' ? 'image/jpeg' : type) < 0) throw new Error('Choose a PNG, JPEG or WebP image.');
    if (!(size > 0)) throw new Error('This file is empty. Choose another image.');
    if (size > MAX_UPLOAD_BYTES) throw new Error('This image is ' + megabytes(size) + ' MB. Choose one of 5 MB or smaller.');
    if (f.info === undefined) return null;
    const info = f.info;
    if (!isObject(info) || UPLOAD_TYPES.indexOf(info.mime) < 0) throw new Error('Choose a PNG, JPEG or WebP image.');
    if (!(info.width > 0 && info.height > 0)) throw new Error('This image could not be read. Choose another PNG, JPEG or WebP file.');
    if (Math.min(info.width, info.height) < MIN_UPLOAD_SIDE) {
      throw new Error('This image is ' + info.width + ' × ' + info.height + ' pixels. Choose one of at least 256 × 256 pixels.');
    }
    if (info.width * info.height > MAX_UPLOAD_PIXELS) throw new Error('This image has more than 40 megapixels. Choose a smaller one.');
    return { mime: info.mime, width: info.width, height: info.height };
  }

  function dataUrlOf(mime, bytes) {
    if (UPLOAD_TYPES.indexOf(mime) < 0) throw new Error('Choose a PNG, JPEG or WebP image.');
    return 'data:' + mime + ';base64,' + base64Of(bytes);
  }

  // POST /nft-identity/artwork/upload → the processed WebP, shown only if it hashes to artwork_hash.
  async function uploadResult(resp) {
    const r = isObject(resp) ? resp : {};
    const hash = str(r.artwork_hash);
    const match = WEBP_DATA_RE.exec(str(r.image));
    if (!HASH_RE.test(hash) || !match) throw new Error('The processed image from the server is not valid. Please try again.');
    const bytes = bytesOfBase64(match[1]);
    const info = imageInfo(bytes);
    if (!info || info.mime !== 'image/webp') throw new Error('The processed image from the server is not valid. Please try again.');
    if ((await sha256Hex(bytes)) !== hash) throw new Error('The processed image does not match its hash. Please upload it again.');
    return { hash, src: r.image, width: info.width, height: info.height };
  }

  // Full-screen viewer: scale 1–6× around a focal point given relative to the stage centre; while zoomed
  // the image always covers the middle of the stage. box = { width, height } of the image at 1× and
  // { stageWidth, stageHeight }.
  function clampView(view, box) {
    const scale = Math.min(ZOOM_MAX, Math.max(1, Number(view && view.scale) || 1));
    const limitX = Math.max(0, (box.width * scale - box.stageWidth) / 2);
    const limitY = Math.max(0, (box.height * scale - box.stageHeight) / 2);
    const clamp = (value, limit) => Math.min(limit, Math.max(-limit, Number(value) || 0)) || 0;
    return { scale, x: clamp(view && view.x, limitX), y: clamp(view && view.y, limitY) };
  }

  function zoomTo(view, scale, focal, box) {
    const next = Math.min(ZOOM_MAX, Math.max(1, Number(scale) || 1));
    const f = focal || { x: 0, y: 0 };
    const k = next / view.scale;
    return clampView({ scale: next, x: f.x - (f.x - view.x) * k, y: f.y - (f.y - view.y) * k }, box);
  }

  // Double-click / double-tap: 2.5× at the point, or back to 1×.
  function toggleZoom(view, focal, box) {
    return view.scale > 1 ? clampView({ scale: 1, x: 0, y: 0 }, box) : zoomTo(view, ZOOM_TOGGLE, focal, box);
  }

  // PI amounts and orders.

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

  function buildBadgeCheckoutBody(input) {
    const i = input || {};
    if (!has(BADGE_LABELS, str(i.tier))) throw new Error('Choose a badge.');
    if (i.accept !== true) throw new Error('Accept the Badge Policy and the Payment Policy first.');
    return { tier: i.tier, accept: { badge: true, payment: true }, policy_versions: policyVersionsFrom(i.config), locale: str(i.locale || 'en').slice(0, 35) };
  }

  // An OrderView from the API → what the Pay panel shows. Fails closed (null) unless the order pays the
  // published price in PI to A Network's wallet with a valid memo, and any exact amount (which identifies a
  // payment sent without a memo) is the price plus less than 0.01 PI.
  function orderView(raw) {
    const o = isObject(raw) ? raw : {};
    const kind = o.kind === 'nft' || o.kind === 'badge' ? o.kind : '';
    const tier = kind === 'badge' && has(BADGE_LABELS, str(o.tier)) ? o.tier : '';
    const id = str(o.order_id);
    const memo = str(o.memo).trim();
    const amount = stroopsOf(o.amount);
    const exact = o.pay_amount == null ? null : stroopsOf(o.pay_amount);
    const received = o.received == null ? 0n : stroopsOf(o.received);
    if (!kind || (kind === 'badge' && !tier) || !ORDER_RE.test(id) || !MEMO_RE.test(memo) || received == null) return null;
    if (amount == null || amount !== stroopsOf(PRICES[tier || kind])) return null;
    if (o.pay_amount != null && (exact == null || exact <= amount || exact - amount >= STROOPS / 100n)) return null;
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
      expired: ['warn', 'Order expired', 'Already sent PI with this memo or exact amount? It is still credited — tap “I’ve paid — confirm”.'],
      cancelled: ['bad', 'Order cancelled', 'Do not send PI for this order.'],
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
      // Only for a fresh payment: a top-up after a partial payment needs the memo.
      exact: exact != null && received === 0n ? formatPi(exact) : '',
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
    return { activationHeight, nextHeight: heightOf(raw.next_block_height), active: raw.active === true };
  }

  function sealingMessage(issuance) {
    const done = ' No further payment is needed.';
    if (!issuance) return 'It is sealed on the ANET L1 automatically.' + done;
    const next = issuance.nextHeight != null ? 'Next block: ' + fmt(issuance.nextHeight) + '.' : '';
    if (issuance.active) return 'It is being sealed on the ANET L1 now.' + (next ? ' ' + next : '') + done;
    return 'Sealed on the ANET L1 from block ' + fmt(issuance.activationHeight) + '.' + (next ? ' ' + next : '') + done;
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
    const issued = key === 'issued';
    return {
      key,
      status,
      step: stepOf(status),
      tone: view.tone,
      title: view.title,
      message: key === 'processing' ? sealingMessage(issuance) : view.message,
      identityId: IDENTITY_RE.test(identityId) ? identityId : '',
      blockHeight: heightOf(pick('block_height')),
      imageUrl: issued ? httpsUrl(pick('image_url')) : '',
      metadataUrl: issued ? httpsUrl(pick('metadata_url')) : '',
      orders,
      nftOrder: orders.find((o) => o.kind === 'nft') || null,
      badge: key === 'revoked' ? 'none' : (normalizeBadge(data.badge) || fallbackBadge),
      badges,
      sessions: countOf(data.verified_sessions),
      permanentSessions: countOf(data.permanent_sessions) || PERMANENT_SESSIONS,
      issuance,
      canPay: key === 'none',
      canDesign: key === 'design',
      showBadges: key === 'design' || key === 'processing' || key === 'issued',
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
    invalid_claim: 'The signed claim was not accepted. Tap “Sign & create” and approve it again.',
    already_issued: 'This account already has an NFT Identity.',
    already_paid: 'Your NFT Identity is already paid. Do not pay again.',
    already_created: 'Your NFT Identity is already created.',
    payment_required: 'Pay for your NFT Identity first.',
    upload_required: 'Upload your artwork first.',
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
    if (code === 'invalid_image') {
      const detail = str(e.body.message).trim().replace(/\.$/, '').slice(0, 200);
      return detail ? 'This image was not accepted: ' + detail + '.' : 'This image was not accepted. Choose a PNG, JPEG or WebP file of up to 5 MB.';
    }
    if (has(ERROR_TEXT, code)) return ERROR_TEXT[code];
    const status = e && e.status;
    if (status === 401) return 'Your sign-in has expired. Continue with A Network again.';
    if (status === 404) return 'The NFT Identity service is not available yet. Please try again later.';
    if (status === 413) return 'This image is too large to upload. Choose one of 5 MB or smaller.';
    if (status === 429) return 'Too many requests. Wait a moment and try again.';
    if (status >= 500) return 'The A Network service had a problem (HTTP ' + status + '). Please try again later.';
    const message = str(e && e.message);
    if (!status && /failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
      return 'Could not reach A Network. Check your connection and try again.';
    }
    return message ? message.slice(0, 300) : (fallback || 'Something went wrong. Please try again.');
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
  // record stays for history); a 200 body is the canonical JSON whose sha256 is the sealed metadata_hash,
  // and only then is its image URL used. Anything else (404, network error) leaves the on-chain result
  // standing with metadata "unavailable".
  async function metadataCheck(httpStatus, bodyText, record) {
    if (httpStatus === 410) return { state: 'revoked', matches: null, image: '' };
    if (httpStatus !== 200 || typeof bodyText !== 'string') return { state: 'unavailable', matches: null, image: '' };
    const matches = (await sha256Hex(bodyText)) === str(record && record.metadataHash).toLowerCase();
    let image = '';
    if (matches) {
      try {
        const meta = JSON.parse(bodyText);
        image = isObject(meta) ? httpsUrl(meta.image) : '';
      } catch (_) {
        image = '';
      }
    }
    return { state: 'ok', matches, image };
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
    MAX_UPLOAD_BYTES, MIN_UPLOAD_SIDE, ZOOM_MAX, ZOOM_TOGGLE,
    normalizeDisplayName, identityIdFor, canonicalJson, checkClaimAuth, isPortalSession, paymentsOpen,
    stepOf, checkoutGate, createGate, buildCheckoutBody, designRequest, buildCreateBody, buildBadgeCheckoutBody,
    httpsUrl, svgDataUrl, designResult, checkDesign, imageInfo, checkUpload, dataUrlOf, uploadResult,
    clampView, zoomTo, toggleZoom, txidOf, stroopsOf, formatPi, orderView, statusView, badgeOptions, errorText,
    appDeepLink, lookupQuery, verifyRecord, metadataCheck, verdictFor,
  };

  // ── Page ──
  const document = global.document;
  if (!document || !document.getElementById('nid-account')) return;

  const Auth = global.AnetAuth;
  const $ = (id) => document.getElementById(id);
  const state = {
    config: null, open: false, wallet: '', view: null, statusSeq: 0, order: null, name: '', nameFor: '',
    mode: 'theme', design: null, designSeq: 0, designTimer: 0,
    upload: null, uploadSeq: 0, uploading: false,
    runSeq: 0, busy: '', signAbort: null, created: null,
    ordering: false, paying: false, pollTimer: 0, verifySeq: 0, toastTimer: 0, tip: null,
  };
  const AGREEMENT_IDS = ['nid-accept-terms', 'nid-accept-privacy', 'nid-accept-nft'];
  const DESIGN_INPUTS = 'input[name="nid-mode"], input[name="nid-theme"], input[name="nid-frame"], #nid-name, #nid-file, #nid-accept-rights';
  const THEME_LABELS = { sapphire: 'Sapphire', emerald: 'Emerald', ruby: 'Ruby', pearl: 'Pearl' };
  const FRAME_LABELS = { classic: 'Classic', hex: 'Hexagon', circle: 'Circle' };
  const BUSY_LABELS = { '': 'Sign & create', design: 'Preparing…', sign: 'Waiting for approval…', create: 'Creating…' };
  const locale = () => (global.navigator && global.navigator.language) || 'en';
  const touchFirst = () => Boolean(global.matchMedia && global.matchMedia('(pointer: coarse)').matches);
  const onPhone = () => Boolean(Auth && typeof Auth.isMobile === 'function' && Auth.isMobile()) || touchFirst();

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

  function renderReasons(list, reasons) {
    clear(list);
    reasons.forEach((reason) => {
      const li = document.createElement('li');
      li.textContent = reason;
      list.appendChild(li);
    });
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

  function setBadgeIcon(img, badge) {
    img.hidden = badge !== 'blue' && badge !== 'gold';
    if (img.hidden) return;
    img.src = '../assets/img/badge-' + badge + '.svg';
    img.alt = badge === 'gold' ? 'Gold badge' : 'Blue badge';
  }

  // An artwork <img> inside its full-screen button: the button is hidden while there is no image or when
  // this source failed to load.
  function showArt(img, src, alt) {
    const holder = img.closest('.zoom') || img;
    holder.hidden = !src || img.dataset.failed === src;
    if (holder.hidden) return;
    if (img.getAttribute('src') !== src) img.src = src;
    img.alt = alt;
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
    updateStartGate();
    renderPay();
    if (state.view) renderBadges(state.view);
  }

  // ── Account and status ──

  function renderSteps(step) {
    const signed = document.body.classList.contains('signed-in');
    const list = $('nid-steps');
    const current = signed ? STEPS.indexOf(step) : 0;
    list.hidden = signed && Boolean(state.view) && current < 0;
    const complete = Boolean(state.view && state.view.key === 'issued');
    list.querySelectorAll('li').forEach((li, index) => {
      const done = (signed && index === 0) || index < current || (complete && index === current);
      li.classList.toggle('done', done);
      li.classList.toggle('current', index === current);
      if (index === current) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
      li.querySelector('.step-state').textContent = done ? ' (completed)' : '';
    });
  }

  function showSignedOut() {
    stopPolling();
    cancelRun();
    Object.assign(state, { wallet: '', view: null, order: null, name: '', nameFor: '', design: null, upload: null, created: null });
    document.body.classList.remove('signed-in');
    $('nid-signed-out').hidden = false;
    $('nid-signed-in').hidden = true;
    ['nid-start', 'nid-create', 'nid-pay', 'nid-badges'].forEach((id) => { $(id).hidden = true; });
    $('nid-login').disabled = !Auth;
    renderSteps('signin');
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
    renderSteps('');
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

  // Every 10 s while an order is open (every 60 s while a created identity waits to be sealed), only while
  // the page is visible.
  function schedulePoll() {
    stopPolling();
    const ms = state.view ? state.view.poll : 0;
    if (ms && !document.hidden) state.pollTimer = setTimeout(() => refreshStatus(true), ms);
  }

  function paidNow(order, view) {
    if (order.kind === 'nft') return ['design', 'processing', 'issued'].indexOf(view.key) >= 0;
    return Boolean(view.badges[order.tier] && view.badges[order.tier].active);
  }

  function render(view) {
    const shown = state.order;
    const listed = shown ? view.orders.find((o) => o.id === shown.id) : null;
    if (shown && shown.open && !listed && paidNow(shown, view)) toast('Payment received ✓', 'good');
    state.view = view;
    state.order = listed || view.nftOrder || view.orders[0] || null;
    renderSteps(view.step);
    renderHeader(view);
    renderState(view);
    renderIdentity(view);
    renderStart(view);
    renderCreate(view);
    renderPay();
    renderBadges(view);
    schedulePoll();
  }

  function renderHeader(view) {
    setBadgeIcon($('nid-user-badge'), view.badge);
    const issued = view.key === 'issued' && Boolean(view.identityId);
    const img = $('nid-avatar-img');
    const src = issued ? view.imageUrl : '';
    img.hidden = !src || img.dataset.failed === src;
    if (!img.hidden && img.getAttribute('src') !== src) img.src = src;
    if (issued && state.nameFor !== view.identityId) loadName(view);
    $('nid-user').textContent = (issued && state.name) || 'Your account';
  }

  // The display name is public metadata of an issued identity.
  async function loadName(view) {
    const identityId = view.identityId;
    state.nameFor = identityId;
    state.name = '';
    try {
      const url = view.metadataUrl || API + '/nft-identity/metadata/' + encodeURIComponent(identityId);
      const res = await fetch(url, { headers: { accept: 'application/json' } });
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
    if (view.canPay && !state.wallet) message = 'Your account has no wallet that can sign yet. Set up or migrate your wallet in the A Network app, then come back.';
    if (view.key === 'awaiting_payment' && !view.nftOrder) message = 'Your payment details could not be loaded. Refresh in a moment or contact support. Do not pay again.';
    setState({ tone: view.tone, title: view.title, message });
    $('nid-state').hidden = (view.canPay && Boolean(state.wallet)) || (view.key === 'awaiting_payment' && Boolean(view.nftOrder)) || view.canDesign;
    $('nid-state-support').hidden = ['review', 'revoked', 'unknown', 'awaiting_payment'].indexOf(view.key) < 0 || (view.key === 'awaiting_payment' && Boolean(view.nftOrder));
    $('nid-reason').hidden = !view.reason;
    $('nid-reason').textContent = view.reason ? 'Details: ' + view.reason : '';
  }

  function renderIdentity(view) {
    const show = Boolean(view.identityId) && ['issued', 'processing', 'review', 'revoked'].indexOf(view.key) >= 0;
    $('nid-identity').hidden = !show;
    if (!show) return;
    const created = view.key === 'processing' && state.created && state.created.identityId === view.identityId ? state.created : null;
    if (view.key === 'issued') showArt($('nid-art'), view.imageUrl, 'Artwork of NFT Identity ' + view.identityId);
    else showArt($('nid-art'), created ? created.src : '', created ? 'Your NFT Identity design, waiting to be sealed: ' + created.label : '');
    $('nid-art-zoom').dataset.title = view.key === 'issued' ? 'Your NFT Identity' : 'Your design';
    $('nid-identity-id').textContent = view.identityId;
    $('nid-identity-block').textContent = view.blockHeight != null ? fmt(view.blockHeight) : 'Not sealed yet';
    $('nid-identity-actions').hidden = view.key !== 'issued';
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
    const exact = Boolean(o.exact) && (o.key === 'awaiting' || o.key === 'expired');
    $('nid-pay-amount-label').textContent = exact ? 'Exact amount' : o.key === 'underpaid' ? 'Amount still due' : 'Amount';
    $('nid-pay-amount').textContent = exact ? o.exact : o.due;
    $('nid-pay-fee-note').textContent = exact
      ? 'Send every digit: this exact amount identifies your payment, so no memo is needed.'
      : 'If your exchange deducts a withdrawal fee, add it so at least ' + o.due + ' PI arrives.';
    $('nid-pay-memo-label').textContent = exact ? 'Memo · optional with the exact amount' : 'Memo';
    $('nid-pay-memo').textContent = o.memo;
    $('nid-memo-warn-title').textContent = exact ? 'No memo needed' : 'Memo required';
    $('nid-memo-warn-text').textContent = exact
      ? ' in Pi Wallet when you send the exact amount. From an exchange, also enter the memo in its Memo/Tag field.'
      : ' — enter it in your wallet’s or exchange’s Memo/Tag field.';
    $('nid-pay-next').hidden = o.kind !== 'nft';
    $('nid-confirm').hidden = !payable;
    $('nid-confirm').disabled = state.paying;
    $('nid-txid-box').hidden = !payable;
    $('nid-pay-expiry').textContent = o.open && o.expiresAt ? 'Order open until ' + formatTime(o.expiresAt) + '.' : '';
  }

  // ── Pay: accept the policies and create the order ──

  function renderStart(view) {
    const show = view.canPay && Boolean(state.wallet);
    const opening = show && $('nid-start').hidden;
    $('nid-start').hidden = !show;
    if (opening) {
      AGREEMENT_IDS.forEach((id) => { $(id).checked = false; });
      setMsg('nid-start-msg', '');
    }
    updateStartGate();
  }

  function updateStartGate() {
    const gate = checkoutGate({
      paymentsOpen: state.open,
      terms: $('nid-accept-terms').checked,
      privacy: $('nid-accept-privacy').checked,
      nftAck: $('nid-accept-nft').checked,
      busy: state.ordering,
    });
    const btn = $('nid-pay-start');
    btn.disabled = !gate.enabled;
    btn.textContent = state.ordering ? 'Creating your order…' : 'Continue to payment';
    renderReasons($('nid-start-reasons'), gate.reasons);
    $('nid-closed').hidden = state.open;
  }

  async function onPayStart() {
    if ($('nid-pay-start').disabled) return;
    state.ordering = true;
    updateStartGate();
    setMsg('nid-start-msg', 'Creating your order…');
    try {
      const body = buildCheckoutBody({
        accept: { terms: $('nid-accept-terms').checked, privacy: $('nid-accept-privacy').checked, nft_ack: $('nid-accept-nft').checked },
        config: state.config,
        locale: locale(),
      });
      const order = orderView(await call('/nft-identity/checkout', { body }));
      if (!order) throw new Error(ORDER_INVALID);
      state.order = order;
      setMsg('nid-start-msg', '');
      await refreshStatus();
      if (!$('nid-pay').hidden) $('nid-pay-title').focus();
    } catch (e) {
      const code = str(e && e.body && e.body.error);
      if (code === 'already_paid' || code === 'already_issued') {
        setMsg('nid-start-msg', '');
        toast(errorText(e), 'good');
        await refreshStatus();
        return;
      }
      setMsg('nid-start-msg', errorText(e, 'Could not create your order. Please try again.'), 'bad');
    } finally {
      state.ordering = false;
      updateStartGate();
    }
  }

  // ── Create: official design or own artwork, then the signed claim ──

  function choice(name) {
    const input = document.querySelector('input[name="' + name + '"]:checked');
    return input ? input.value : '';
  }

  function readRequest() {
    return designRequest({ mode: state.mode, displayName: $('nid-name').value, theme: choice('nid-theme'), frame: choice('nid-frame') });
  }

  function requestKey(request) {
    return canonicalJson(request) + (request.design === 'upload' && state.upload ? '|' + state.upload.hash : '');
  }

  function designLabel(request) {
    return request.design === 'upload'
      ? '“' + request.display_name + '”, your own artwork'
      : '“' + request.display_name + '”, ' + THEME_LABELS[request.theme] + ' theme, ' + FRAME_LABELS[request.frame] + ' frame';
  }

  function renderCreate(view) {
    const show = view.canDesign;
    const opening = show && $('nid-create').hidden;
    $('nid-create').hidden = !show;
    if (!show) {
      cancelRun();
      return;
    }
    if (opening) {
      state.design = null;
      setMsg('nid-claim-msg', '');
      renderMode();
      scheduleDesign(0);
    }
    updateCreateGate();
  }

  function setPreview(src, alt, emptyText) {
    showArt($('nid-preview-img'), src, alt);
    const empty = $('nid-preview-empty');
    empty.hidden = Boolean(src);
    empty.textContent = emptyText;
  }

  function renderMode() {
    const upload = state.mode === 'upload';
    $('nid-theme-fields').hidden = upload;
    $('nid-upload-fields').hidden = !upload;
    $('nid-preview-zoom').dataset.title = upload ? 'Your artwork' : 'Design preview';
    if (upload) {
      renderUpload();
      return;
    }
    $('nid-preview').hidden = false;
    const d = state.design;
    if (designCurrent()) {
      setPreview(d.result.imageSrc, 'Preview of your NFT Identity: ' + d.label, 'The preview image is not available right now.');
      setMsg('nid-preview-msg', d.result.identityId);
    } else {
      setPreview('', '', nameValid() ? 'Updating preview…' : 'Enter a display name to see a live preview.');
      setMsg('nid-preview-msg', '');
    }
  }

  // The processed artwork is the preview while "Upload your own" is chosen.
  function renderUpload() {
    const u = state.upload;
    if (state.mode === 'upload') {
      $('nid-preview').hidden = !u;
      setPreview(u ? u.src : '', u ? 'Your artwork, processed to a ' + u.width + ' × ' + u.height + ' WebP' : '', '');
      setMsg('nid-preview-msg', u ? u.width + ' × ' + u.height + ' WebP · metadata removed' : '');
    }
    $('nid-drop').classList.toggle('busy', state.uploading);
    $('nid-drop').classList.toggle('has-file', Boolean(u));
    $('nid-drop-title').textContent = state.uploading ? 'Processing your image…' : u ? 'Replace image' : 'Choose an image';
    $('nid-drop-sub').textContent = u && !state.uploading ? str(u.name).slice(0, 80) || 'Your artwork' : 'or drop it here';
  }

  function designCurrent() {
    try {
      return Boolean(state.design && state.design.key === requestKey(readRequest()));
    } catch (_) {
      return false;
    }
  }

  function onModeChange() {
    state.mode = choice('nid-mode') === 'upload' ? 'upload' : 'theme';
    setMsg('nid-claim-msg', '');
    renderMode();
    if (state.mode === 'theme' && !designCurrent()) scheduleDesign(0);
    else validateName();
    updateCreateGate();
  }

  function onDesignInput() {
    setMsg('nid-claim-msg', '');
    if (state.mode === 'theme') {
      state.design = null;
      scheduleDesign(450);
    } else {
      validateName();
    }
    updateCreateGate();
  }

  function scheduleDesign(delay) {
    clearTimeout(state.designTimer);
    state.designTimer = setTimeout(runDesign, delay);
  }

  // Shows the name rule that is broken (not while the field is empty); returns whether the name is valid.
  function validateName() {
    const input = $('nid-name');
    try {
      normalizeDisplayName(input.value);
      input.removeAttribute('aria-invalid');
      setMsg('nid-name-error', '');
      return true;
    } catch (e) {
      const empty = !input.value.trim();
      if (empty) input.removeAttribute('aria-invalid');
      else input.setAttribute('aria-invalid', 'true');
      setMsg('nid-name-error', empty ? '' : e.message, 'bad');
      return false;
    }
  }

  // The live preview of an official design is the /design response itself: what is shown is what is signed.
  async function runDesign() {
    const seq = ++state.designSeq;
    if (state.mode !== 'theme' || $('nid-create').hidden) return;
    if (!validateName()) {
      state.design = null;
      setPreview('', '', 'Enter a display name to see a live preview.');
      setMsg('nid-preview-msg', '');
      updateCreateGate();
      return;
    }
    const request = readRequest();
    setMsg('nid-preview-msg', 'Updating preview…');
    try {
      const result = designResult(await call('/nft-identity/design', { body: request }));
      await checkDesign(result, { request });
      if (seq !== state.designSeq) return;
      state.design = { key: requestKey(request), result, label: designLabel(request) };
      setPreview(result.imageSrc, 'Preview of your NFT Identity: ' + state.design.label, 'The preview image is not available right now.');
      setMsg('nid-preview-msg', result.identityId);
    } catch (e) {
      if (seq !== state.designSeq) return;
      state.design = null;
      setMsg('nid-preview-msg', 'Preview unavailable: ' + errorText(e), 'bad');
      refreshAfterConflict(e);
    }
    updateCreateGate();
  }

  // 409 already_created / payment_required: the order changed elsewhere, so show its current step.
  function refreshAfterConflict(e) {
    const code = str(e && e.body && e.body.error);
    if (e && e.status === 409 && (code === 'already_created' || code === 'payment_required')) refreshStatus(true);
  }

  function nameValid() {
    try {
      normalizeDisplayName($('nid-name').value);
      return true;
    } catch (_) {
      return false;
    }
  }

  function updateCreateGate() {
    const gate = createGate({
      mode: state.mode,
      nameOk: nameValid(),
      previewReady: designCurrent(),
      uploadReady: Boolean(state.upload) && !state.uploading,
      uploading: state.uploading,
      rights: $('nid-accept-rights').checked,
      busy: Boolean(state.busy) || state.uploading,
    });
    const btn = $('nid-sign-create');
    btn.disabled = !gate.enabled;
    btn.textContent = BUSY_LABELS[state.busy] || BUSY_LABELS[''];
    renderReasons($('nid-reasons'), state.busy ? [] : gate.reasons);
    document.querySelectorAll(DESIGN_INPUTS).forEach((input) => { input.disabled = Boolean(state.busy) || (input.id === 'nid-file' && state.uploading); });
  }

  // ── Create: own artwork ──

  async function onFileChosen(file) {
    if (!file || state.busy) return;
    const seq = ++state.uploadSeq;
    try {
      checkUpload({ type: file.type, size: file.size });
    } catch (e) {
      setMsg('nid-upload-msg', e.message, 'bad');
      return;
    }
    state.uploading = true;
    renderUpload();
    updateCreateGate();
    setMsg('nid-upload-msg', 'Checking your image…');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (seq !== state.uploadSeq) return;
      const checked = checkUpload({ type: file.type, size: bytes.length, info: imageInfo(bytes) });
      setMsg('nid-upload-msg', 'Uploading and processing…');
      const result = await uploadResult(await call('/nft-identity/artwork/upload', { body: { image: dataUrlOf(checked.mime, bytes) } }));
      if (seq !== state.uploadSeq) return;
      state.upload = { hash: result.hash, src: result.src, width: result.width, height: result.height, name: file.name };
      setMsg('nid-upload-msg', 'Ready ✓ Centre-cropped to a square ' + result.width + ' × ' + result.height + ' WebP; its metadata was removed.', 'good');
    } catch (e) {
      if (seq !== state.uploadSeq) return;
      setMsg('nid-upload-msg', errorText(e, 'Could not upload your image. Please try again.'), 'bad');
      refreshAfterConflict(e);
    } finally {
      if (seq === state.uploadSeq) {
        state.uploading = false;
        $('nid-file').value = '';
        renderUpload();
        updateCreateGate();
      }
    }
  }

  // ── Create: sign the claim in the wallet, then attach it ──

  function hideAppRequest() {
    $('nid-app-request').hidden = true;
  }

  function showAppRequest(created) {
    const link = appDeepLink(created);
    const a = $('nid-app-link');
    a.hidden = !link || !onPhone();
    if (link) a.href = link;
    const expires = Date.parse(str(created && created.expires_at));
    $('nid-app-expiry').textContent = Number.isFinite(expires)
      ? 'The request expires at ' + new Date(expires).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.'
      : '';
    $('nid-app-request').hidden = false;
    setMsg('nid-claim-msg', '');
    $('nid-app-title').focus();
  }

  // Abandons a running "Sign & create" (the app request, if any, expires by itself).
  function cancelRun() {
    state.runSeq++;
    if (state.signAbort) state.signAbort.abort();
    state.signAbort = null;
    state.busy = '';
    hideAppRequest();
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

  // Signs claim_payload exactly as /design returned it; resolves with the checked envelope, or null when
  // this run was cancelled.
  async function signClaim(payload, run) {
    let result = await signWithExtension(payload);
    if (run !== state.runSeq) return null;
    if (!result) {
      setMsg('nid-claim-msg', 'Sending the request to the A Network app…');
      const abort = typeof global.AbortController === 'function' ? new global.AbortController() : null;
      state.signAbort = abort;
      try {
        result = await Auth.requestAppSignature(
          { kind: 'action', action_type: CLAIM_ACTION, payload, summary: CLAIM_SUMMARY },
          { onCreated: (created) => { if (run === state.runSeq) showAppRequest(created); }, signal: abort ? abort.signal : undefined },
        );
      } finally {
        if (state.signAbort === abort) state.signAbort = null;
      }
    }
    if (run !== state.runSeq) return null;
    return checkClaimAuth(result, payload);
  }

  async function onSignCreate() {
    if ($('nid-sign-create').disabled) return;
    const run = ++state.runSeq;
    let request;
    try {
      request = readRequest();
    } catch (e) {
      setMsg('nid-claim-msg', e.message, 'bad');
      return;
    }
    const setBusy = (busy) => {
      if (run !== state.runSeq) return;
      state.busy = busy;
      updateCreateGate();
    };
    setBusy('design');
    setMsg('nid-claim-msg', 'Preparing your NFT Identity…');
    try {
      const key = requestKey(request);
      const cached = state.design && state.design.key === key ? state.design.result : null;
      const result = cached || designResult(await call('/nft-identity/design', { body: request }));
      const payload = await checkDesign(result, { request, uploadHash: state.upload ? state.upload.hash : '' });
      if (run !== state.runSeq) return;
      setBusy('sign');
      const auth = await signClaim(payload, run);
      if (!auth || run !== state.runSeq) return;
      setBusy('create');
      hideAppRequest();
      setMsg('nid-claim-msg', 'Creating your NFT Identity…');
      const created = await call('/nft-identity/create', { body: buildCreateBody(request, auth) });
      if (run !== state.runSeq) return;
      const preview = request.design === 'upload' ? state.upload && state.upload.src : result.imageSrc;
      state.created = { identityId: str(created && created.identity_id) || result.identityId, src: preview || '', label: designLabel(request) };
      setMsg('nid-claim-msg', '');
      setBusy('');
      toast('NFT Identity created ✓', 'good');
      await refreshStatus();
      if (!$('nid-state').hidden) $('nid-user-title').focus();
    } catch (e) {
      if (run !== state.runSeq) return;
      setMsg('nid-claim-msg', errorText(e, 'Could not create your NFT Identity. Please try again.'), 'bad');
      refreshAfterConflict(e);
    } finally {
      if (run === state.runSeq) {
        state.busy = '';
        hideAppRequest();
        updateCreateGate();
      }
    }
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
      return { state: 'unavailable', matches: null, image: '' };
    }
  }

  function renderRecord(r, meta, seq) {
    const verdict = verdictFor(r, meta);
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

    // The artwork comes from the sealed metadata's image URL, and only when that metadata is authentic.
    const src = r.sealed && meta && meta.state === 'ok' && meta.matches ? meta.image : '';
    showArt($('nid-verify-art'), src, 'Artwork of NFT Identity ' + r.identityId);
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

  // ── Full-screen viewer: pinch, wheel, double-click/double-tap, +/− and drag ──

  const viewer = { opener: null, view: { scale: 1, x: 0, y: 0 }, box: null, pointers: new Map(), gesture: null, lastTap: null, pointerType: '', level: '' };
  const PAGE_PARTS = ['.skip', '.topbar', '#main', '.footer'];

  const viewerOpen = () => !$('nid-viewer').hidden;

  function setPageInert(on) {
    PAGE_PARTS.forEach((selector) => {
      const el = document.querySelector(selector);
      if (!el) return;
      if (on) el.setAttribute('inert', '');
      else el.removeAttribute('inert');
    });
  }

  function openViewer(button) {
    const img = button.querySelector('img');
    const src = img && img.getAttribute('src');
    if (!src) return;
    closeTip(false);
    const full = $('nid-viewer-img');
    full.alt = img.alt || '';
    full.src = src;
    $('nid-viewer-title').textContent = button.dataset.title || 'NFT Identity';
    $('nid-viewer-help').textContent = touchFirst() ? 'Pinch or double-tap to zoom · drag to move' : 'Scroll or double-click to zoom · drag to move';
    viewer.opener = button;
    viewer.view = { scale: 1, x: 0, y: 0 };
    viewer.pointers.clear();
    viewer.gesture = null;
    viewer.lastTap = null;
    $('nid-viewer').hidden = false;
    document.documentElement.classList.add('viewer-open');
    setPageInert(true);
    layoutViewer();
    if (!full.complete) full.addEventListener('load', layoutViewer, { once: true });
    $('nid-viewer-close').focus();
  }

  function closeViewer() {
    if (!viewerOpen()) return;
    $('nid-viewer').hidden = true;
    $('nid-viewer-img').removeAttribute('src');
    document.documentElement.classList.remove('viewer-open');
    setPageInert(false);
    viewer.pointers.clear();
    viewer.gesture = null;
    const opener = viewer.opener;
    viewer.opener = null;
    if (opener && document.contains(opener) && !opener.hidden) opener.focus();
  }

  // Fits the image (square artwork, or its natural ratio) into the stage at 1× and keeps the zoom.
  function layoutViewer() {
    if (!viewerOpen()) return;
    const stage = $('nid-viewer-stage');
    const img = $('nid-viewer-img');
    const rect = stage.getBoundingClientRect();
    const pad = rect.width < 600 ? 12 : 32;
    const ratio = img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
    const maxW = Math.max(1, rect.width - pad * 2);
    const maxH = Math.max(1, rect.height - pad * 2);
    const width = Math.round(Math.min(maxW, maxH * ratio));
    const height = Math.round(width / ratio);
    img.style.width = width + 'px';
    img.style.height = height + 'px';
    img.style.marginLeft = -width / 2 + 'px';
    img.style.marginTop = -height / 2 + 'px';
    viewer.box = { width, height, stageWidth: rect.width, stageHeight: rect.height, left: rect.left, top: rect.top };
    setView(viewer.view);
  }

  function setView(view) {
    if (!viewer.box) return;
    viewer.view = clampView(view, viewer.box);
    const v = viewer.view;
    $('nid-viewer-img').style.transform = 'translate(' + v.x.toFixed(1) + 'px, ' + v.y.toFixed(1) + 'px) scale(' + v.scale.toFixed(3) + ')';
    $('nid-viewer-stage').classList.toggle('zoomed', v.scale > 1.001);
    const level = Math.round(v.scale * 100) + '%';
    if (viewer.level !== level) {
      viewer.level = level;
      $('nid-zoom-level').textContent = level;
    }
    $('nid-zoom-out').setAttribute('aria-disabled', String(v.scale <= 1.001));
    $('nid-zoom-reset').setAttribute('aria-disabled', String(v.scale <= 1.001));
    $('nid-zoom-in').setAttribute('aria-disabled', String(v.scale >= ZOOM_MAX - 0.001));
  }

  // A pointer position relative to the stage centre.
  function stagePoint(event) {
    const b = viewer.box;
    return { x: event.clientX - (b.left + b.stageWidth / 2), y: event.clientY - (b.top + b.stageHeight / 2) };
  }

  function onImage(point) {
    const v = viewer.view;
    const b = viewer.box;
    return Math.abs(point.x - v.x) <= (b.width * v.scale) / 2 && Math.abs(point.y - v.y) <= (b.height * v.scale) / 2;
  }

  function startGesture() {
    const points = Array.from(viewer.pointers.values());
    if (points.length >= 2) {
      const [a, b] = points;
      viewer.gesture = {
        type: 'pinch', start: viewer.view, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      };
    } else if (points.length === 1) {
      viewer.gesture = { type: 'pan', start: viewer.view, from: points[0], moved: Boolean(viewer.gesture), at: Date.now() };
    } else {
      viewer.gesture = null;
    }
  }

  function zoomBy(factor) {
    setView(zoomTo(viewer.view, viewer.view.scale * factor, { x: 0, y: 0 }, viewer.box));
  }

  function onViewerKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeViewer();
    } else if (event.key === 'Tab') {
      const items = Array.from($('nid-viewer').querySelectorAll('button')).filter((b) => !b.hidden);
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !$('nid-viewer').contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !$('nid-viewer').contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomBy(ZOOM_STEP);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomBy(1 / ZOOM_STEP);
    } else if (event.key === '0') {
      event.preventDefault();
      setView({ scale: 1, x: 0, y: 0 });
    } else if (event.key.indexOf('Arrow') === 0 && viewer.view.scale > 1) {
      event.preventDefault();
      const step = 60;
      const d = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key] || [0, 0];
      setView({ scale: viewer.view.scale, x: viewer.view.x + d[0], y: viewer.view.y + d[1] });
    }
  }

  function wireViewer() {
    const stage = $('nid-viewer-stage');
    stage.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      if (stage.setPointerCapture) stage.setPointerCapture(event.pointerId);
      viewer.pointerType = event.pointerType;
      viewer.pointers.set(event.pointerId, stagePoint(event));
      viewer.gesture = null;
      startGesture();
      stage.classList.toggle('dragging', viewer.view.scale > 1.001);
    });
    stage.addEventListener('pointermove', (event) => {
      if (!viewer.pointers.has(event.pointerId) || !viewer.gesture) return;
      viewer.pointers.set(event.pointerId, stagePoint(event));
      const g = viewer.gesture;
      if (g.type === 'pinch' && viewer.pointers.size >= 2) {
        const [a, b] = Array.from(viewer.pointers.values());
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const scale = Math.min(ZOOM_MAX, Math.max(1, g.start.scale * (Math.hypot(a.x - b.x, a.y - b.y) / g.dist)));
        const k = scale / g.start.scale;
        setView({ scale, x: mid.x - (g.mid.x - g.start.x) * k, y: mid.y - (g.mid.y - g.start.y) * k });
      } else if (g.type === 'pan') {
        const p = viewer.pointers.get(event.pointerId);
        const dx = p.x - g.from.x;
        const dy = p.y - g.from.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) g.moved = true;
        if (viewer.view.scale > 1) setView({ scale: viewer.view.scale, x: g.start.x + dx, y: g.start.y + dy });
      }
    });
    const end = (event) => {
      if (!viewer.pointers.has(event.pointerId)) return;
      const g = viewer.gesture;
      const point = viewer.pointers.get(event.pointerId);
      viewer.pointers.delete(event.pointerId);
      const tap = event.type === 'pointerup' && g && g.type === 'pan' && !g.moved && Date.now() - g.at < 400;
      if (viewer.pointers.size > 0) {
        viewer.gesture = { type: 'pinch-end' };
        startGesture();
        return;
      }
      viewer.gesture = null;
      stage.classList.remove('dragging');
      if (!tap) return;
      if (event.pointerType === 'mouse') {
        if (!onImage(point)) closeViewer();
        return;
      }
      const last = viewer.lastTap;
      if (last && Date.now() - last.at < 320 && Math.hypot(point.x - last.x, point.y - last.y) < 32) {
        viewer.lastTap = null;
        setView(toggleZoom(viewer.view, point, viewer.box));
      } else {
        viewer.lastTap = { at: Date.now(), x: point.x, y: point.y };
      }
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    stage.addEventListener('dblclick', (event) => {
      if (viewer.pointerType !== 'mouse') return;
      event.preventDefault();
      setView(toggleZoom(viewer.view, stagePoint(event), viewer.box));
    });
    stage.addEventListener('wheel', (event) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewer.box.stageHeight : 1;
      const factor = Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.0015));
      setView(zoomTo(viewer.view, viewer.view.scale * factor, stagePoint(event), viewer.box));
    }, { passive: false });
    $('nid-viewer').addEventListener('keydown', onViewerKey);
    $('nid-viewer-close').addEventListener('click', closeViewer);
    $('nid-zoom-in').addEventListener('click', () => zoomBy(ZOOM_STEP));
    $('nid-zoom-out').addEventListener('click', () => zoomBy(1 / ZOOM_STEP));
    $('nid-zoom-reset').addEventListener('click', () => setView({ scale: 1, x: 0, y: 0 }));
    $('nid-viewer-img').addEventListener('dragstart', (event) => event.preventDefault());
    global.addEventListener('resize', () => { if (viewerOpen()) layoutViewer(); });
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
    const zoom = target.closest('button.zoom');
    if (zoom) return openViewer(zoom);
    const copy = target.closest('button[data-copy]');
    if (copy) copyFrom(copy);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.tip && !viewerOpen()) {
      event.preventDefault();
      closeTip(true);
    }
  });
  document.addEventListener('focusin', (event) => {
    if (state.tip && !state.tip.tip.contains(event.target) && event.target !== state.tip.btn) closeTip(false);
    if (viewerOpen() && !$('nid-viewer').contains(event.target)) $('nid-viewer-close').focus();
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
  AGREEMENT_IDS.forEach((id) => $(id).addEventListener('change', updateStartGate));
  $('nid-pay-start').addEventListener('click', onPayStart);
  $('nid-name').addEventListener('input', onDesignInput);
  document.querySelectorAll('input[name="nid-theme"], input[name="nid-frame"]').forEach((input) => input.addEventListener('change', onDesignInput));
  document.querySelectorAll('input[name="nid-mode"]').forEach((input) => input.addEventListener('change', onModeChange));
  $('nid-accept-rights').addEventListener('change', updateCreateGate);
  $('nid-file').addEventListener('change', (event) => onFileChosen(event.currentTarget.files && event.currentTarget.files[0]));
  ['dragenter', 'dragover'].forEach((type) => $('nid-drop').addEventListener(type, () => $('nid-drop').classList.add('dragging')));
  ['dragleave', 'drop'].forEach((type) => $('nid-drop').addEventListener(type, () => $('nid-drop').classList.remove('dragging')));
  $('nid-sign-create').addEventListener('click', onSignCreate);
  $('nid-app-cancel').addEventListener('click', () => {
    cancelRun();
    updateCreateGate();
    setMsg('nid-claim-msg', 'Request cancelled on this page. If it is still open in the app, it expires by itself.');
    $('nid-sign-create').focus();
  });
  global.addEventListener('pageshow', () => { $('nid-login').disabled = !Auth; });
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
  ['nid-art', 'nid-verify-art', 'nid-avatar-img', 'nid-preview-img'].forEach((id) => $(id).addEventListener('error', (event) => {
    const img = event.currentTarget;
    img.dataset.failed = img.getAttribute('src') || '';
    (img.closest('.zoom') || img).hidden = true;
  }));
  wireViewer();

  updateStartGate();
  updateCreateGate();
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
