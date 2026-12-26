/**
 * marketplace.js — the A Network Marketplace (https://a-network.net/marketplace/).
 *
 * Creator NFTs (anet-chain docs/CREATOR_NFT_SPEC.md): 1/1 artworks published by NFT Identity holders and
 * bought and sold for native ANET on A Network Layer 1. Tokens, listings and balances are read from the
 * public node; artwork and metadata from api.a-network.net, shown only when the metadata hashes to the
 * token's metadata_hash and names the token's artwork, creator and royalty. Every change is a signed
 * action-v1 envelope: by the ANET Wallet extension when it holds the signed-in wallet, otherwise approved in
 * the A Network app (ANET Auth signing request). Keys never reach this page. Network data is rendered with
 * textContent, images only from api.a-network.net. Pure helpers are exported as window.AnetMarket
 * (tests/frontend/marketplace.test.mjs).
 */
(function (global) {
  'use strict';

  const API = 'https://api.a-network.net';
  const NODE = 'https://explorer.a-network.net';
  const CLIENT_ID = 'anet-creators';
  const SCOPE = 'openid profile wallet nft';
  const STANDARD = 'anet-creator-nft-v1';
  const ARTWORK_BASE = API + '/creator-nft/artwork/';
  const METADATA_BASE = API + '/creator-nft/metadata/';
  const TOKEN_RE = /^ACN-[0-9A-F]{20}$/;
  const WALLET_RE = /^ANET[0-9A-F]{36}$/;
  const HASH_RE = /^[0-9a-f]{64}$/;
  const ANTS_PER_ANET = 100000000;
  const MIN_PRICE_ANTS = 10000;
  const MAX_ROYALTY_BPS = 1000;
  const MIN_SESSIONS = 1000;
  const FEE_ANTS = 25000;
  // The ANET Core Wallet fee on publishing (same address and amount as anet-extension/lib/wallet-fee.js): a second
  // Layer 1 transfer, so it pays the network fee too.
  const WALLET_FEE_ADDRESS = 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52';
  const WALLET_FEE_ANTS = 25000;
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
  const UPLOAD_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
  const PAGE_SIZE = 24;
  const ACTIONS = { mint: 'cnft_mint', transfer: 'cnft_transfer', list: 'cnft_list', cancel: 'cnft_cancel', buy: 'cnft_buy' };
  const FIELDS = {
    mint: ['content_hash', 'metadata_hash', 'royalty_bps'],
    transfer: ['token_id', 'to'],
    list: ['token_id', 'price_ants'],
    cancel: ['token_id'],
    buy: ['token_id', 'price_ants'],
  };
  const ZOOM_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M11 8.5v5M8.5 11h5"/></svg>';

  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const str = (value) => (value == null ? '' : String(value));
  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const whole = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const short = (wallet) => (str(wallet).length > 14 ? str(wallet).slice(0, 8) + '…' + str(wallet).slice(-4) : str(wallet));

  // ── Pure helpers ──

  // "1.5" ANET → 150000000 ANTS (up to 8 decimals).
  function anetToAnts(input) {
    const text = str(input).trim().replace(/,/g, '');
    const m = /^(\d{1,8})(?:\.(\d{1,8}))?$/.exec(text) || /^()\.(\d{1,8})$/.exec(text);
    const ants = m ? Number(m[1] || 0) * ANTS_PER_ANET + Number((m[2] || '').padEnd(8, '0')) : NaN;
    if (!Number.isSafeInteger(ants)) throw new Error('Enter an amount in ANET, for example 1.5 (up to 8 decimals).');
    return ants;
  }

  // 150000000 ANTS → "1.5"
  function formatAnet(ants) {
    const n = whole(ants);
    if (n == null) return '—';
    const fraction = String(n % ANTS_PER_ANET).padStart(8, '0').replace(/0+$/, '');
    return fmt(Math.floor(n / ANTS_PER_ANET)) + (fraction ? '.' + fraction : '');
  }

  // "2.5" % → 250 basis points (0–10 %, up to 2 decimals).
  function royaltyBps(input) {
    const m = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(str(input).trim().replace(/\s*%$/, ''));
    const bps = m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : NaN;
    if (!(bps >= 0 && bps <= MAX_ROYALTY_BPS)) throw new Error('The royalty must be from 0 to 10% (up to 2 decimals).');
    return bps;
  }

  const royaltyText = (bps) => Number(bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';

  // A token from the node → what the page shows, or null unless every field is well formed.
  function tokenView(raw) {
    const o = isObject(raw) ? raw : {};
    const id = str(o.token_id);
    const creator = str(o.creator);
    const owner = str(o.owner);
    const contentHash = str(o.content_hash);
    const metadataHash = str(o.metadata_hash);
    const bps = whole(o.royalty_bps);
    if (!TOKEN_RE.test(id) || !WALLET_RE.test(creator) || !WALLET_RE.test(owner) || !HASH_RE.test(contentHash) || !HASH_RE.test(metadataHash)) return null;
    if (bps == null || bps > MAX_ROYALTY_BPS) return null;
    const listing = isObject(o.listing) ? o.listing : null;
    const price = listing ? whole(listing.price_ants) : null;
    return {
      id,
      creator,
      owner,
      contentHash,
      metadataHash,
      royaltyBps: bps,
      image: ARTWORK_BASE + contentHash + '.webp',
      price: price != null && price >= MIN_PRICE_ANTS ? price : null,
      lastSale: whole(o.last_sale_ants),
      sales: whole(o.sales_count) || 0,
      mintedHeight: whole(o.minted_height),
      pending: o.pending === true,
    };
  }

  // Metadata (already checked against metadata_hash) → name and description, or null unless it describes
  // this token's artwork, creator and royalty.
  function metadataView(meta, token) {
    const m = isObject(meta) ? meta : {};
    if (!token || m.standard !== STANDARD || m.content_hash !== token.contentHash || m.creator !== token.creator) return null;
    if (m.image !== token.image || m.royalty_bps !== token.royaltyBps) return null;
    const name = str(m.name).trim().slice(0, 80);
    return name ? { name, description: str(m.description).trim().slice(0, 1000) } : null;
  }

  // The fields of a request body, exactly as the node rebuilds the signed payload from them.
  function requestFields(op, input) {
    if (!has(ACTIONS, op)) throw new Error('Unknown action.');
    const f = isObject(input) ? input : {};
    const out = {};
    FIELDS[op].forEach((key) => {
      const value = f[key];
      if (key === 'token_id') {
        out[key] = str(value).trim().toUpperCase();
        if (!TOKEN_RE.test(out[key])) throw new Error('Unknown NFT. Reload the page and try again.');
      } else if (key === 'to') {
        out[key] = str(value).trim().toUpperCase();
        if (!WALLET_RE.test(out[key])) throw new Error('Enter a valid ANET wallet address (ANET + 36 characters).');
      } else if (key === 'content_hash' || key === 'metadata_hash') {
        out[key] = str(value).trim().toLowerCase();
        if (!HASH_RE.test(out[key])) throw new Error('The artwork upload is not valid. Upload it again.');
      } else if (key === 'royalty_bps') {
        if (!(Number.isInteger(value) && value >= 0 && value <= MAX_ROYALTY_BPS)) throw new Error('The royalty must be from 0 to 10%.');
        out[key] = value;
      } else {
        if (!(Number.isSafeInteger(value) && value >= MIN_PRICE_ANTS)) throw new Error('The price must be at least 0.0001 ANET.');
        out[key] = value;
      }
    });
    return out;
  }

  // The payload the wallet signs: route, the fields and, while the network fee is active, network_fee_ants.
  function signedPayload(op, fields, fee) {
    const payload = Object.assign({ route: ACTIONS[op] }, fields);
    if (fee && fee.active) payload.network_fee_ants = FEE_ANTS;
    return payload;
  }

  // The summary the A Network app shows with the request (at most 200 characters).
  function summaryOf(op, fields, name) {
    const what = name ? '“' + str(name).slice(0, 48) + '”' : str(fields.token_id) || 'your artwork';
    const text = {
      mint: 'Publish ' + what + ' as a Creator NFT (royalty ' + royaltyText(fields.royalty_bps) + ')',
      list: 'List ' + what + ' for ' + formatAnet(fields.price_ants) + ' ANET',
      cancel: 'Cancel the listing of ' + what,
      buy: 'Buy ' + what + ' for ' + formatAnet(fields.price_ants) + ' ANET',
      transfer: 'Send ' + what + ' to ' + fields.to,
    }[op];
    return (text + ' · Network fee: 0.00025 ANET').slice(0, 200);
  }

  // Why the signed-in wallet cannot buy `token`, or '' when it can. AIP-2: `balance` is the spendable part, which
  // must cover the price and its network fee.
  function buyBlock(token, me) {
    if (!token || token.price == null) return 'This NFT is not for sale.';
    if (!me || !me.wallet) return 'Sign in with A Network to buy.';
    if (me.wallet === token.owner) return 'You own this NFT.';
    if (!(me.sessions >= MIN_SESSIONS)) {
      return 'Buying needs 1,000 completed mining sessions. You have ' + fmt(me.sessions || 0) + '.';
    }
    const need = token.price + (me.feeAnts || 0);
    if (!(me.balance >= need)) {
      return 'Not enough ANET: this needs ' + formatAnet(need) + ' ANET with the network fee. You have ' + formatAnet(me.balance || 0) + ' ANET.';
    }
    return '';
  }

  // Why the signed-in wallet cannot pay the network fee of an action, or ''. AIP-2: locked ANET can pay network fees.
  function feeBlock(me) {
    if (!me || !me.wallet) return 'Sign in with A Network first.';
    if (!(me.balance + (me.locked || 0) >= (me.feeAnts || 0))) {
      return 'Each action pays the 0.00025 ANET network fee, and this wallet has no ANET to pay it. Mined ANET reaches Layer 1 at 1,000 completed mining sessions; any wallet can also receive ANET from another wallet.';
    }
    return '';
  }

  // Vesting ANET pays network fees but cannot be sent, so the ANET Core Wallet fee is due only when spendable ANET covers
  // it with both network fees (the publication's and the fee transfer's); otherwise the NFT is published without it.
  const walletFeeDue = (spendable) => Number(spendable) >= WALLET_FEE_ANTS + 2 * FEE_ANTS;

  // Only the app's own scheme is ever used as a link target.
  function appDeepLink(created) {
    const c = isObject(created) ? created : {};
    const link = str(c.deep_link);
    if (/^anetwork:\/\/sign\?request=[A-Za-z0-9._~%-]{1,200}$/.test(link)) return link;
    const id = str(c.id);
    return /^[A-Za-z0-9._~-]{1,200}$/.test(id) ? 'anetwork://sign?request=' + encodeURIComponent(id) : '';
  }

  function checkUpload(file) {
    const f = file || {};
    const type = str(f.type).toLowerCase() === 'image/jpg' ? 'image/jpeg' : str(f.type).toLowerCase();
    if (UPLOAD_TYPES.indexOf(type) < 0) throw new Error('Choose a PNG, JPEG or WebP image.');
    if (!(Number(f.size) > 0)) throw new Error('This file is empty. Choose another image.');
    if (Number(f.size) > MAX_UPLOAD_BYTES) throw new Error('Choose an image of 5 MB or smaller.');
    return type;
  }

  const ERROR_TEXT = {
    identity_required: 'Publishing needs your NFT Identity. Create it first in the NFT Identity portal.',
    daily_limit: 'You reached today’s limit of 50 uploads. Try again tomorrow.',
    content_exists: 'This exact artwork was already published by another creator.',
    content_removed: 'This artwork was removed for breaking the Marketplace rules.',
    account_not_eligible: 'This account cannot publish here. Contact support if you think this is a mistake.',
    no_wallet: 'Your account has no wallet that can sign yet. Set up your wallet in the A Network app first.',
    too_many_pending_requests: 'Too many requests are waiting in the A Network app. Approve or reject them there, then try again.',
  };

  function errorText(e, fallback) {
    const body = e && e.body;
    const code = str(body && body.error);
    if (code === 'invalid_image') return 'This image was not accepted: ' + str(body.message).replace(/\.$/, '').slice(0, 160) + '.';
    if (code === 'wallet_restore_required') return str(body.message).slice(0, 300) || 'Restore your wallet in the A Network app first.';
    if (has(ERROR_TEXT, code)) return ERROR_TEXT[code];
    const status = e && e.status;
    if (status === 401 && !e.node) return 'Your sign-in has expired. Sign in with A Network again.';
    if (status === 409) return 'This approval was already used. Please try again.';
    if (status === 429) return 'Too many requests. Wait a moment and try again.';
    if (status >= 500) return 'The A Network service had a problem (HTTP ' + status + '). Please try again later.';
    const message = str(e && e.message);
    if (!status && /failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
      return 'Could not reach A Network. Check your connection and try again.';
    }
    return message ? message.slice(0, 300) : (fallback || 'Something went wrong. Please try again.');
  }

  global.AnetMarket = {
    PAGE_SIZE, MIN_SESSIONS, WALLET_FEE_ADDRESS, anetToAnts, formatAnet, royaltyBps, royaltyText, tokenView, metadataView,
    requestFields, signedPayload, summaryOf, buyBlock, feeBlock, walletFeeDue, appDeepLink, checkUpload, errorText,
  };

  // ── Page ──
  const document = global.document;
  if (!document || !document.getElementById('mk-grid')) return;

  const Auth = global.AnetAuth || null;
  const Viewer = () => global.AnetViewer;
  const $ = (id) => document.getElementById(id);
  const state = {
    tab: 'sale', config: null, fee: { active: true }, me: null, offset: 0, seq: 0, mineSeq: 0,
    meta: new Map(), detail: null, busy: false, upload: null, runSeq: 0,
  };

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function setMsg(id, text, tone) {
    const node = $(id);
    node.textContent = text || '';
    node.className = 'msg' + (tone ? ' ' + tone : '');
  }
  const signedIn = () => Boolean(Auth && Auth.session());

  async function nodeGet(path) {
    const res = await global.fetch(NODE + path, { headers: { Accept: 'application/json' }, credentials: 'omit' });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(str(body && body.error) || 'Layer 1 request failed (HTTP ' + res.status + ')');
      err.status = res.status;
      err.node = true;
      throw err;
    }
    return body;
  }

  async function nodePost(path, body) {
    const res = await global.fetch(NODE + path, {
      method: 'POST', headers: { 'content-type': 'application/json', Accept: 'application/json' }, credentials: 'omit', body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(str(data && (data.error || data.message)) || 'Layer 1 refused the request (HTTP ' + res.status + ')');
      err.status = res.status;
      err.node = true;
      throw err;
    }
    return data;
  }

  // Metadata of a token, verified against its hash (cached; null when missing, hidden or not matching).
  async function metadataOf(token) {
    if (state.meta.has(token.metadataHash)) return state.meta.get(token.metadataHash);
    let view = null;
    try {
      const res = await global.fetch(METADATA_BASE + token.metadataHash, { credentials: 'omit' });
      if (res.ok) {
        const text = await res.text();
        const digest = await global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
        if (hex === token.metadataHash) view = metadataView(JSON.parse(text), token);
      }
    } catch (_) { view = null; }
    state.meta.set(token.metadataHash, view);
    return view;
  }

  // ── Cards ──

  function zoomButton(token, meta, className) {
    const zoom = el('button', 'zoom ' + className);
    zoom.type = 'button';
    zoom.dataset.title = meta.name + ' · ' + token.id;
    zoom.setAttribute('aria-label', 'View ' + meta.name + ' full screen');
    const img = el('img');
    img.src = token.image;
    img.alt = meta.name;
    img.width = 600;
    img.height = 600;
    img.loading = 'lazy';
    img.decoding = 'async';
    const badge = el('span', 'zoom-badge');
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = ZOOM_ICON;
    zoom.append(img, badge);
    return zoom;
  }

  function card(token, meta) {
    const li = el('li', 'ng-card mk-card');
    const body = el('div', 'ng-body');
    const name = el('h3', 'ng-name');
    const open = el('button', 'mk-open', meta.name);
    open.type = 'button';
    open.dataset.token = token.id;
    name.appendChild(open);
    const price = el('p', 'mk-price', token.price != null ? formatAnet(token.price) + ' ANET' : token.owner === (state.me && state.me.wallet) ? 'Yours · not listed' : 'Not for sale');
    const meta2 = el('p', 'ng-meta', 'By ' + short(token.creator) + ' · ' + royaltyText(token.royaltyBps) + ' royalty');
    body.append(name, price, meta2);
    if (token.pending) body.appendChild(el('p', 'mk-pending', 'Confirming on Layer 1…'));
    li.append(zoomButton(token, meta, 'ng-art'), body);
    return li;
  }

  async function renderTokens(list, tokens, append) {
    const views = tokens.map(tokenView).filter(Boolean);
    const metas = await Promise.all(views.map(metadataOf));
    if (!append) clear(list);
    let shown = 0;
    views.forEach((token, i) => {
      if (!metas[i]) return;
      list.appendChild(card(token, metas[i]));
      shown += 1;
    });
    return shown;
  }

  // ── For sale ──

  async function loadListings(append) {
    const seq = ++state.seq;
    const grid = $('mk-grid');
    const offset = append ? state.offset : 0;
    grid.setAttribute('aria-busy', 'true');
    $('mk-error').hidden = true;
    try {
      const body = await nodeGet('/creator-nft/listings?limit=' + PAGE_SIZE + '&offset=' + offset);
      if (seq !== state.seq) return;
      const items = isObject(body) && Array.isArray(body.listings) ? body.listings : [];
      await renderTokens(grid, items, append);
      if (seq !== state.seq) return;
      state.offset = offset + items.length;
      const total = whole(body && body.total) || 0;
      $('mk-count').textContent = fmt(total) + ' for sale';
      $('mk-more').hidden = items.length === 0 || state.offset >= total;
      $('mk-empty').hidden = grid.children.length > 0;
    } catch (e) {
      if (seq !== state.seq) return;
      if (!append) clear(grid);
      $('mk-error-text').textContent = e && e.status === 404 ? 'The Marketplace opens when Layer 1 activates Creator NFTs.' : errorText(e, 'The Marketplace could not load.');
      $('mk-error').hidden = false;
      $('mk-more').hidden = true;
    } finally {
      if (seq === state.seq) grid.setAttribute('aria-busy', 'false');
    }
  }

  // ── Mine ──

  async function loadMine() {
    const seq = ++state.mineSeq;
    const owned = $('mk-owned');
    const created = $('mk-created');
    if (!state.me) return;
    try {
      const [o, c] = await Promise.all([
        nodeGet('/creator-nft/owner/' + state.me.wallet + '?limit=100'),
        nodeGet('/creator-nft/creator/' + state.me.wallet + '?limit=100'),
      ]);
      if (seq !== state.mineSeq) return;
      const ownedCount = await renderTokens(owned, (o && o.tokens) || []);
      const createdCount = await renderTokens(created, (c && c.tokens) || []);
      $('mk-owned-empty').hidden = ownedCount > 0;
      $('mk-created-empty').hidden = createdCount > 0;
    } catch (e) {
      if (seq !== state.mineSeq) return;
      clear(owned);
      clear(created);
      $('mk-owned-empty').hidden = false;
      $('mk-owned-empty').textContent = e && e.status === 404 ? 'Creator NFTs are not active on Layer 1 yet.' : errorText(e);
    }
  }

  // ── Account ──

  async function loadAccount() {
    $('mk-signed-out').hidden = signedIn();
    $('mk-signed-in').hidden = !signedIn();
    if (!signedIn()) {
      state.me = null;
      renderGates();
      return;
    }
    try {
      const user = (await Auth.api('/oauth/userinfo')) || {};
      const wallet = str(user.wallet_address).trim().toUpperCase();
      if (!WALLET_RE.test(wallet)) throw new Error('Your account has no wallet that can sign yet. Set up your wallet in the A Network app.');
      const account = await nodeGet('/accounts/' + wallet).catch(() => ({}));
      const bal = global.AnetUI.balances(account);
      state.me = {
        wallet,
        sessions: whole(account && account.sessions) || 0,
        balance: bal.spendable,
        locked: bal.locked,
        feeAnts: state.fee.active ? FEE_ANTS : 0,
      };
      $('mk-wallet').textContent = short(wallet);
      $('mk-wallet').title = wallet;
      $('mk-balance').textContent = formatAnet(state.me.balance) + ' ANET';
      $('mk-locked-amount').textContent = formatAnet(bal.locked);
      $('mk-locked').hidden = !(bal.locked > 0);
      $('tip-locked-next').textContent = bal.next ? 'Next unlock: ' + formatAnet(bal.next.ants) + ' ANET on ' + bal.next.date + '.' : '';
      $('tip-locked-next').hidden = !bal.next;
      $('mk-sessions').textContent = fmt(state.me.sessions) + ' sessions';
      $('mk-profile').href = '../profile.html?wallet=' + wallet;
    } catch (e) {
      state.me = null;
      setMsg('mk-account-msg', errorText(e), 'bad');
    }
    renderGates();
    loadMine();
  }

  function active() {
    return Boolean(state.config && state.config.active);
  }

  function renderGates() {
    const opens = state.config && !state.config.active && whole(state.config.activation_height) != null
      ? 'Opens at Layer 1 block ' + fmt(state.config.activation_height) + (whole(state.config.next_block_height) != null ? ' (next block ' + fmt(state.config.next_block_height) + ')' : '')
      : '';
    $('mk-opens').textContent = opens;
    $('mk-opens').hidden = !opens;
    const publish = !active() ? (opens || 'Creator NFTs are not active on Layer 1 yet.') : !signedIn() ? 'Sign in with A Network to publish.' : feeBlock(state.me);
    $('mk-publish-gate').textContent = publish;
    $('mk-publish-gate').hidden = !publish;
    updatePublishButton();
  }

  // ── Signing ──

  function hideAppRequest(prefix) { $(prefix + '-app').hidden = true; }

  function showAppRequest(prefix, created) {
    const link = appDeepLink(created);
    const a = $(prefix + '-app-link');
    a.hidden = !link || !(Auth && Auth.isMobile && Auth.isMobile());
    if (link) a.href = link;
    const expires = Date.parse(str(created && created.expires_at));
    $(prefix + '-app-expiry').textContent = Number.isFinite(expires)
      ? 'The request expires at ' + new Date(expires).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.'
      : '';
    $(prefix + '-app').hidden = false;
  }

  async function extensionSigner(wallet) {
    const ext = global.anet;
    if (!ext || !ext.isAnet || typeof ext.signAction !== 'function') return null;
    try {
      const address = str(await ext.getAddress()).toUpperCase();
      return address === wallet ? ext : null;
    } catch (_) { return null; }
  }

  // Signs `payload` with the signed-in wallet and checks the envelope before anything is submitted.
  async function sign(op, payload, summary, prefix, run) {
    const wallet = state.me.wallet;
    const action = ACTIONS[op];
    const ext = await extensionSigner(wallet);
    let result;
    if (ext) {
      setMsg(prefix + '-msg', 'Approve the signature in the ANET Wallet extension…');
      result = await ext.signAction(action, payload);
    } else {
      setMsg(prefix + '-msg', 'Sending the request to the A Network app…');
      try {
        result = await Auth.requestAppSignature(
          { kind: 'action', action_type: action, payload, summary },
          { onCreated: (created) => { if (run === state.runSeq) showAppRequest(prefix, created); } },
        );
      } finally {
        hideAppRequest(prefix);
      }
    }
    if (run !== state.runSeq) return null;
    const auth = (result && result.auth) || result;
    if (!isObject(auth) || str(auth.wallet).toUpperCase() !== wallet) {
      throw new Error('The approval came from a different wallet. Nothing was submitted.');
    }
    if (JSON.stringify(sorted(auth.payload)) !== JSON.stringify(sorted(payload))) {
      throw new Error('A different request was signed. Nothing was submitted.');
    }
    return auth;
  }

  function sorted(value) {
    if (Array.isArray(value)) return value.map(sorted);
    if (!isObject(value)) return value;
    return Object.keys(value).sort().reduce((out, key) => { out[key] = sorted(value[key]); return out; }, {});
  }

  // Builds, signs and submits one action; resolves with the node's token view, or null when cancelled.
  async function run(op, input, name, prefix) {
    const runId = ++state.runSeq;
    const fields = requestFields(op, input);
    state.fee = await feeInfo();
    const payload = signedPayload(op, fields, state.fee);
    const auth = await sign(op, payload, summaryOf(op, fields, name), prefix, runId);
    if (!auth) return null;
    const feeTx = op === 'mint' && walletFeeDue(state.me.balance) ? await signWalletFee(prefix) : null;
    if (runId !== state.runSeq) return null;
    setMsg(prefix + '-msg', 'Submitting to Layer 1…');
    const view = tokenView(await nodePost('/creator-nft/' + op, Object.assign({ auth }, fields)));
    // The NFT stands whatever happens to the fee.
    if (feeTx) {
      await nodePost('/transactions', feeTx).catch((e) => { if (view) view.feeNote = 'The ANET Core Wallet fee was not sent: ' + errorText(e); });
    }
    return view;
  }

  // The ANET Core Wallet fee of a publication: approved in the extension right after it, sent only once Layer 1
  // accepts the NFT (minting is signed only in the extension).
  async function signWalletFee(prefix) {
    const ext = await extensionSigner(state.me.wallet);
    if (!ext) return null;
    setMsg(prefix + '-msg', 'Approve the ANET Core Wallet fee in the ANET Wallet extension…');
    return ext.signTransfer({
      to: WALLET_FEE_ADDRESS, amountAnts: WALLET_FEE_ANTS, feeAnts: FEE_ANTS, payload: { memo: 'ANET Core Wallet fee for publishing a Creator NFT' }, broadcast: false,
    });
  }

  async function feeInfo() {
    if (!Auth || typeof Auth.networkFee !== 'function') return { active: true };
    try { return await Auth.networkFee(); } catch (_) { return { active: true }; }
  }

  // ── Detail ──

  function addRow(dl, label, value, href) {
    const row = el('div', 'mk-row');
    const dt = el('dt', '', label);
    const dd = el('dd');
    if (href) {
      const a = el('a', 'mono', value);
      a.href = href;
      dd.appendChild(a);
    } else {
      dd.textContent = value;
    }
    row.append(dt, dd);
    dl.appendChild(row);
  }

  async function openDetail(tokenId) {
    let token;
    try {
      token = tokenView(await nodeGet('/creator-nft/token/' + tokenId));
    } catch (e) {
      return toast(errorText(e), 'bad');
    }
    const meta = token && (await metadataOf(token));
    if (!token || !meta) return toast('This NFT cannot be shown.', 'bad');
    state.detail = { token, meta };
    renderDetail();
    const dialog = $('mk-detail');
    if (!dialog.open) dialog.showModal();
    $('mk-detail-title').focus();
  }

  function renderDetail() {
    const { token, meta } = state.detail;
    const me = state.me;
    const mine = Boolean(me && me.wallet === token.owner);
    const art = $('mk-detail-art');
    clear(art);
    art.appendChild(zoomButton(token, meta, 'mk-detail-zoom'));
    $('mk-detail-title').textContent = meta.name;
    $('mk-detail-desc').textContent = meta.description;
    $('mk-detail-desc').hidden = !meta.description;
    $('mk-detail-price').textContent = token.price != null ? formatAnet(token.price) + ' ANET' : 'Not for sale';
    const dl = $('mk-detail-facts');
    clear(dl);
    addRow(dl, 'Creator', short(token.creator), '../profile.html?wallet=' + token.creator);
    addRow(dl, 'Owner', mine ? 'You' : short(token.owner), '../profile.html?wallet=' + token.owner);
    addRow(dl, 'Creator royalty', royaltyText(token.royaltyBps));
    if (token.lastSale != null) addRow(dl, 'Last sale', formatAnet(token.lastSale) + ' ANET');
    addRow(dl, 'Sales', fmt(token.sales));
    if (token.mintedHeight != null) addRow(dl, 'Published', 'Block #' + fmt(token.mintedHeight));
    addRow(dl, 'Token ID', token.id, NODE + '/creator-nft/token/' + token.id);

    const buyBox = $('mk-buy-box');
    const ownerBox = $('mk-owner-box');
    buyBox.hidden = mine || token.price == null;
    ownerBox.hidden = !mine;
    setMsg('mk-detail-msg', token.pending ? 'An update to this NFT is confirming on Layer 1.' : '');
    if (!buyBox.hidden) {
      const block = active() ? buyBlock(token, me) : 'Creator NFTs are not active on Layer 1 yet.';
      $('mk-buy').textContent = 'Buy for ' + formatAnet(token.price) + ' ANET';
      $('mk-buy').disabled = Boolean(block) || state.busy;
      $('mk-buy-gate').textContent = block;
      $('mk-buy-gate').hidden = !block;
      $('mk-buy-split').textContent = 'Network fee 0.00025 ANET. The creator receives ' + royaltyText(token.royaltyBps) + ' royalty.';
      $('mk-detail-login').hidden = signedIn();
    }
    if (mine) {
      $('mk-list-price').value = token.price != null ? formatAnet(token.price).replace(/,/g, '') : '';
      $('mk-list').textContent = token.price != null ? 'Change price' : 'List for sale';
      $('mk-cancel').hidden = token.price == null;
      const block = active() ? feeBlock(me) : 'Creator NFTs are not active on Layer 1 yet.';
      $('mk-owner-gate').textContent = block;
      $('mk-owner-gate').hidden = !block;
      ['mk-list', 'mk-cancel', 'mk-send'].forEach((id) => { $(id).disabled = Boolean(block) || state.busy; });
    }
  }

  async function detailAction(op, fields, done) {
    if (state.busy || !state.detail) return;
    state.busy = true;
    renderDetail();
    try {
      const view = await run(op, Object.assign({ token_id: state.detail.token.id }, fields), state.detail.meta.name, 'mk-detail');
      if (!view) return;
      state.detail.token = view;
      setMsg('mk-detail-msg', done, 'good');
      toast(done, 'good');
      refreshAfterChange();
    } catch (e) {
      setMsg('mk-detail-msg', errorText(e), 'bad');
    } finally {
      state.busy = false;
      if (state.detail) renderDetail();
    }
  }

  // ── Publish ──

  function updatePublishButton() {
    const ready = active() && signedIn() && state.me && !feeBlock(state.me) && state.upload && $('mk-name').value.trim() && $('mk-rights').checked;
    $('mk-publish').disabled = !ready || state.busy;
    $('mk-publish').textContent = state.me && walletFeeDue(state.me.balance) ? 'Publish · 0.00075 ANET in fees' : 'Publish · 0.00025 ANET fee';
  }

  function onFile(file) {
    setMsg('mk-publish-msg', '');
    state.upload = null;
    $('mk-drop').classList.remove('has-file');
    $('mk-preview').hidden = true;
    if (!file) return updatePublishButton();
    try {
      checkUpload(file);
    } catch (e) {
      setMsg('mk-publish-msg', e.message, 'bad');
      return updatePublishButton();
    }
    const reader = new global.FileReader();
    reader.onload = () => {
      state.upload = str(reader.result);
      $('mk-drop-sub').textContent = file.name + ' · ' + (Math.ceil((file.size / 1048576) * 10) / 10) + ' MB';
      $('mk-drop').classList.add('has-file');
      $('mk-preview-img').src = state.upload;
      $('mk-preview').hidden = false;
      updatePublishButton();
    };
    reader.onerror = () => setMsg('mk-publish-msg', 'This file could not be read. Choose another image.', 'bad');
    reader.readAsDataURL(file);
  }

  async function onPublish() {
    if ($('mk-publish').disabled) return;
    let bps;
    try {
      bps = royaltyBps($('mk-royalty').value || '0');
    } catch (e) {
      return setMsg('mk-publish-msg', e.message, 'bad');
    }
    state.busy = true;
    updatePublishButton();
    try {
      setMsg('mk-publish-msg', 'Uploading your artwork…');
      const uploaded = await Auth.api('/creator-nft/artwork', {
        body: { image: state.upload, name: $('mk-name').value.trim(), description: $('mk-description').value.trim(), royalty_bps: bps },
      });
      const p = isObject(uploaded) && isObject(uploaded.mint_payload) ? uploaded.mint_payload : {};
      const name = str(uploaded && uploaded.metadata && uploaded.metadata.name) || $('mk-name').value.trim();
      const view = await run('mint', { content_hash: p.content_hash, metadata_hash: p.metadata_hash, royalty_bps: p.royalty_bps }, name, 'mk-publish');
      if (!view) return;
      setMsg('mk-publish-msg', 'Published. “' + name + '” is yours on Layer 1.' + (view.feeNote ? ' ' + view.feeNote : ''), 'good');
      toast('Published on Layer 1.', 'good');
      $('mk-publish-form').reset();
      state.upload = null;
      $('mk-preview').hidden = true;
      $('mk-drop').classList.remove('has-file');
      $('mk-drop-sub').textContent = 'PNG, JPEG or WebP · up to 5 MB';
      refreshAfterChange();
      openDetail(view.id);
    } catch (e) {
      setMsg('mk-publish-msg', errorText(e), 'bad');
    } finally {
      state.busy = false;
      updatePublishButton();
    }
  }

  // ── Wiring ──

  function toast(message, tone) {
    const node = $('mk-toast');
    node.textContent = message;
    node.className = 'notice mk-toast' + (tone ? ' ' + tone : '');
    node.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { node.hidden = true; }, 5000);
  }

  async function refreshAfterChange() {
    await loadAccount();
    loadListings(false);
    // Sealing usually follows within seconds; refresh once more after the next block.
    setTimeout(() => { loadListings(false); loadMine(); if (state.detail) openDetail(state.detail.token.id); }, 15000);
  }

  function showTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.mk-tab').forEach((button) => {
      const on = button.dataset.tab === tab;
      button.setAttribute('aria-selected', String(on));
      button.tabIndex = on ? 0 : -1;
      $(button.getAttribute('aria-controls')).hidden = !on;
    });
    if (tab === 'mine') loadMine();
  }

  document.querySelectorAll('.mk-tab').forEach((button) => button.addEventListener('click', () => showTab(button.dataset.tab)));
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const zoom = target.closest('button.zoom');
    if (zoom && Viewer()) return Viewer().open(zoom);
    const open = target.closest('button.mk-open');
    if (open) openDetail(open.dataset.token);
  });
  ['mk-login', 'mk-detail-login'].forEach((id) => $(id).addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    try {
      await Auth.beginLogin({ clientId: CLIENT_ID, redirectUri: global.location.origin + '/marketplace/', scope: SCOPE });
    } catch (e) {
      event.currentTarget.disabled = false;
      toast(errorText(e, 'Could not start sign-in.'), 'bad');
    }
  }));
  $('mk-logout').addEventListener('click', async () => {
    await Auth.logout();
    state.me = null;
    loadAccount();
    toast('Signed out.', 'good');
  });
  $('mk-more').addEventListener('click', () => loadListings(true));
  $('mk-retry').addEventListener('click', () => loadListings(false));
  $('mk-detail-close').addEventListener('click', () => $('mk-detail').close());
  $('mk-detail').addEventListener('close', () => { state.runSeq++; state.detail = null; });
  $('mk-buy').addEventListener('click', () => {
    const t = state.detail && state.detail.token;
    if (t && t.price != null) detailAction('buy', { price_ants: t.price }, 'Bought. The NFT is yours.');
  });
  $('mk-list-form').addEventListener('submit', (event) => {
    event.preventDefault();
    let price;
    try {
      price = anetToAnts($('mk-list-price').value);
      if (price < MIN_PRICE_ANTS) throw new Error('The price must be at least 0.0001 ANET.');
    } catch (e) {
      return setMsg('mk-detail-msg', e.message, 'bad');
    }
    detailAction('list', { price_ants: price }, 'Listed for ' + formatAnet(price) + ' ANET.');
  });
  $('mk-cancel').addEventListener('click', () => detailAction('cancel', {}, 'Listing cancelled.'));
  $('mk-send-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const to = $('mk-send-to').value.trim().toUpperCase();
    if (state.detail && to === state.detail.token.owner) return setMsg('mk-detail-msg', 'This wallet already owns the NFT.', 'bad');
    detailAction('transfer', { to }, 'Sent to ' + short(to) + '.');
  });
  ['mk-detail-cancel-request', 'mk-publish-cancel-request'].forEach((id) => $(id).addEventListener('click', () => {
    state.runSeq++;
    hideAppRequest(id.startsWith('mk-detail') ? 'mk-detail' : 'mk-publish');
    state.busy = false;
    setMsg(id.startsWith('mk-detail') ? 'mk-detail-msg' : 'mk-publish-msg', 'Request cancelled here. If it is still open in the app, it expires by itself.');
    if (state.detail) renderDetail();
    updatePublishButton();
  }));
  $('mk-file').addEventListener('change', (event) => onFile(event.currentTarget.files && event.currentTarget.files[0]));
  ['dragenter', 'dragover'].forEach((type) => $('mk-drop').addEventListener(type, () => $('mk-drop').classList.add('dragging')));
  ['dragleave', 'drop'].forEach((type) => $('mk-drop').addEventListener(type, () => $('mk-drop').classList.remove('dragging')));
  ['mk-name', 'mk-rights'].forEach((id) => $(id).addEventListener('input', updatePublishButton));
  $('mk-rights').addEventListener('change', updatePublishButton);
  $('mk-publish-form').addEventListener('submit', (event) => {
    event.preventDefault();
    onPublish();
  });

  (async () => {
    if (Auth && typeof Auth.configure === 'function') Auth.configure({ clientId: CLIENT_ID });
    try {
      if (Auth && (await Auth.handleRedirect())) toast('Signed in with A Network.', 'good');
    } catch (e) {
      toast(errorText(e, 'Sign-in failed. Please try again.'), 'bad');
    }
    try {
      state.config = await nodeGet('/creator-nft/config');
    } catch (_) {
      state.config = { active: false };
    }
    state.fee = await feeInfo();
    const tab = str(new URLSearchParams(global.location.search).get('tab'));
    if (tab === 'mine' || tab === 'publish') showTab(tab);
    await loadAccount();
    loadListings(false);
    const token = str(new URLSearchParams(global.location.search).get('token')).toUpperCase();
    if (TOKEN_RE.test(token)) openDetail(token);
  })();
})(typeof window !== 'undefined' ? window : globalThis);
