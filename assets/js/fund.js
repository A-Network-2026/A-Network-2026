/*
 * Support page (a-network.net/fund/): the optional $1 lifetime supporter license and Bitcoin donations
 * (anet-chain docs/support/SPEC.md). The donation address and the credential keys are built into this
 * file and never taken from the payment service: a different address from the service stops supporter
 * payments, and credentials are checked in the browser. Service data is written as text, never as HTML.
 * Pure helpers are exported as window.AnetFund (tests/frontend/fund.test.mjs).
 */
(function (global) {
  'use strict';
  const API = 'https://api.a-network.net/support';
  const OFFICIAL = 'bc1qyzdee7vhlcu87calyc4e00ez8l5gh2778tjvn7';
  // Public keys that sign supporter credentials and receipts. Same list as ANET Core (src/support.rs).
  const TRUSTED_KEYS = ['030b2e14fa72c4eb2655d24a8b8c8463f6857150c504e811867523a635b1797a3b'];
  const CODE_PREFIX = 'anet-supporter:';
  const NAME_RE = /^[A-Za-z0-9 ._-]{1,32}$/;
  const DUST = 546;
  const MAX_SATS = 21e14;
  const POLL_MS = 15000;
  const STORE = { requests: 'anet-fund-requests', credential: 'anet-fund-credential', receipts: 'anet-fund-receipts' };

  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const sentence = (text) => { const s = String(text || 'Something went wrong'); return s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.'); };

  function canonicalJson(body) {
    const keys = Object.keys(body).filter((key) => body[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${JSON.stringify(body[key])}`).join(',')}}`;
  }

  function satsToBtc(sats) {
    const n = Math.round(Number(sats));
    const fraction = String(n % 1e8).padStart(8, '0').replace(/0+$/, '');
    return fraction ? `${Math.floor(n / 1e8)}.${fraction}` : String(Math.floor(n / 1e8));
  }

  function bip21(address, sats, label) {
    const params = sats ? [`amount=${satsToBtc(sats)}`] : [];
    params.push(`label=${encodeURIComponent(label || 'A Network')}`);
    return `bitcoin:${address}?${params.join('&')}`;
  }

  // Amount typed by the user → whole sats; 0 when empty, null when not a valid amount.
  function toSats(value, unit, btcUsd) {
    const text = String(value || '').trim().replace(/,/g, '');
    if (!text) return 0;
    if (!/^(\d+\.?\d*|\.\d+)$/.test(text)) return null;
    let sats = null;
    if (unit === 'sats') sats = /^\d+$/.test(text) ? Number(text) : null;
    if (unit === 'btc') {
      const [whole, fraction = ''] = text.split('.');
      sats = fraction.length > 8 ? null : Number(whole || 0) * 1e8 + Number(fraction.padEnd(8, '0'));
    }
    if (unit === 'usd') sats = btcUsd > 0 ? Math.ceil((Number(text) * 1e8) / btcUsd) : null;
    return sats !== null && Number.isSafeInteger(sats) && sats <= MAX_SATS ? sats : null;
  }

  const isTxid = (text) => /^[0-9a-f]{64}$/.test(String(text || ''));

  function toCode(credential) {
    return CODE_PREFIX + global.btoa(canonicalJson(credential)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromCode(code) {
    const body = String(code || '').trim().slice(CODE_PREFIX.length);
    if (!/^[A-Za-z0-9_-]+$/.test(body)) throw new Error('not a supporter code');
    const b64 = body.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(global.atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
  }

  // A code (anet-supporter:…) or the JSON of a downloaded file → the credential object, or null.
  function parseCredential(text) {
    const s = String(text || '').trim();
    if (!s || s.length > 8192) return null;
    try {
      const value = s.startsWith(CODE_PREFIX) ? fromCode(s) : JSON.parse(s);
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch (_) {
      return null;
    }
  }

  // SPEC §4: ECDSA (low-S) over SHA-256 of the canonical JSON without `sig`, by a trusted key.
  function verifyCredential(credential, keys, noble) {
    if (!credential || typeof credential !== 'object' || Array.isArray(credential) || !noble) return false;
    const { sig, ...unsigned } = credential;
    if (typeof sig !== 'string' || !/^[0-9a-f]{128}$/.test(sig)) return false;
    if (typeof unsigned.key !== 'string' || !/^0[23][0-9a-f]{64}$/.test(unsigned.key) || !keys.includes(unsigned.key)) return false;
    try {
      const digest = noble.sha256(noble.utf8ToBytes(canonicalJson(unsigned)));
      return noble.secp256k1.verify(noble.secp256k1.Signature.fromCompact(sig), digest, unsigned.key) === true;
    } catch (_) {
      return false;
    }
  }

  // GET /support/supporter/:id → the status row.
  function statusText(view) {
    const required = Number(view.confirmations_required) || 3;
    const best = Math.max(0, ...(view.payments || []).map((p) => Number(p.confirmations) || 0));
    switch (view.status) {
      case 'confirmed': return { text: 'Confirmed', cls: 'good' };
      case 'confirming': return { text: view.payments ? `Confirming · ${Math.min(best, required)} of ${required}` : 'Confirming', cls: 'warn' };
      case 'pending': return { text: 'Payment seen · not confirmed yet', cls: 'warn' };
      case 'underpaid': return { text: 'Less than the amount received', cls: 'bad' };
      case 'expired': return { text: 'Expired', cls: 'bad' };
      default: return { text: 'Waiting for payment', cls: '' };
    }
  }

  // QR modules as one SVG path, with a 4-module quiet zone.
  function qrModules(text, qrcode) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { size: n + 8, d };
  }

  global.AnetFund = {
    OFFICIAL, TRUSTED_KEYS, canonicalJson, satsToBtc, bip21, toSats, isTxid, toCode, fromCode, parseCredential,
    verifyCredential, statusText, qrModules,
  };

  if (!global.document || !document.getElementById('sup-form')) return;

  // ── Page ──────────────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const noble = global.AnetNoble;
  const expected = { address: OFFICIAL, network: 'bitcoin', keys: TRUSTED_KEYS.slice() };
  let cfg = null;
  let current = null;
  let pollTimer = 0;
  let tickTimer = 0;

  const load = (key, fallback) => { try { return JSON.parse(global.localStorage.getItem(key)) || fallback; } catch (_) { return fallback; } };
  const save = (key, value) => { try { global.localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* private mode */ } };

  function say(id, text, cls) {
    const el = $(id);
    el.textContent = text || '';
    el.className = `msg${cls ? ` ${cls}` : ''}`;
  }

  async function api(path, options) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(API + path, { ...options, signal: ctl.signal });
      const body = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, body };
    } finally {
      clearTimeout(timer);
    }
  }

  function renderQr(el, text) {
    const { size, d } = qrModules(text, global.qrcode);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', '#0b1220');
    svg.appendChild(path);
    el.replaceChildren(svg);
  }

  function download(name, value) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`${JSON.stringify(value, null, 2)}\n`], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function copy(button, text) {
    const label = button.textContent;
    const done = (ok) => { button.textContent = ok ? 'Copied' : 'Copy failed'; setTimeout(() => { button.textContent = label; }, 1500); };
    if (!navigator.clipboard) return done(false);
    navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
  }

  // ── Donations (work without the payment service) ──
  function renderDonation() {
    const unit = $('don-unit').value;
    const price = cfg && cfg.btc_usd;
    const sats = toSats($('don-amount').value, unit, price);
    let uri = bip21(OFFICIAL, 0, 'A Network');
    let note = '';
    if (sats === null) note = unit === 'usd' && !price ? 'No Bitcoin price right now. Use sats or BTC.' : 'Enter a number.';
    else if (sats > 0 && sats < DUST) note = `At least ${DUST} sats.`;
    else if (sats > 0) {
      uri = bip21(OFFICIAL, sats, 'A Network');
      const parts = [unit !== 'sats' && `${num(sats)} sats`, unit !== 'btc' && `${satsToBtc(sats)} BTC`, unit !== 'usd' && price && `≈ $${((sats / 1e8) * price).toFixed(2)}`];
      note = `= ${parts.filter(Boolean).join(' · ')}`;
    }
    $('don-equal').textContent = note;
    $('don-address').textContent = OFFICIAL;
    $('don-open').href = uri;
    renderQr($('don-qr'), uri);
  }

  async function getReceipt() {
    const txid = $('don-txid').value.trim().toLowerCase();
    $('don-result').hidden = true;
    if (!isTxid(txid)) return say('don-msg', 'A transaction ID has 64 characters: 0–9 and a–f.', 'bad');
    say('don-msg', 'Checking…');
    try {
      const { ok, status, body } = await api(`/receipt/${txid}`);
      if (status === 409) return say('don-msg', `Waiting for 3 confirmations (now ${Number(body.confirmations) || 0}).`, 'warn');
      if (!ok) return say('don-msg', sentence(body.error), 'bad');
      const r = body.receipt;
      if (!verifyCredential(r, expected.keys, noble) || r.type !== 'anet-donation-receipt' || r.txid !== txid || r.address !== expected.address) {
        return say('don-msg', 'The receipt’s signature could not be checked. Contact support.', 'bad');
      }
      keepReceipt(r);
      showReceipt(r);
      say('don-msg', 'Verified receipt · saved on this device.', 'good');
    } catch (_) {
      say('don-msg', 'Can’t reach the payment service right now. Try again later.', 'bad');
    }
  }

  function row(label, value) {
    const li = document.createElement('li');
    const a = document.createElement('span');
    a.className = 'row-label';
    a.textContent = label;
    const b = document.createElement('span');
    b.className = 'row-value';
    b.textContent = value;
    li.append(a, b);
    return li;
  }

  function showReceipt(r) {
    const list = $('don-result');
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-alt btn-sm';
    button.textContent = 'Download receipt';
    button.addEventListener('click', () => download(`anet-donation-${r.ref}.json`, r));
    li.append(button);
    list.replaceChildren(row('Receipt', r.ref), row('Amount', `${num(r.amount_sats)} sats`), row('Date', r.issued), li);
    list.hidden = false;
  }

  function keepReceipt(r) {
    const receipts = load(STORE.receipts, []).filter((x) => x.ref !== r.ref);
    receipts.unshift(r);
    save(STORE.receipts, receipts.slice(0, 50));
    renderHistory();
  }

  // ── Supporter license ──
  function setView(which) {
    $('sup-form').hidden = which !== 'form';
    $('sup-pay').hidden = which !== 'pay';
    $('sup-done').hidden = which !== 'done';
  }

  function keepRequest(req) {
    const requests = load(STORE.requests, []).filter((x) => x.id !== req.id);
    requests.unshift(req);
    save(STORE.requests, requests.slice(0, 20));
    renderHistory();
  }

  function acceptCredential(cred) {
    if (!verifyCredential(cred, expected.keys, noble) || cred.type !== 'anet-supporter' || cred.lifetime !== true || cred.network !== expected.network) return false;
    save(STORE.credential, cred);
    return true;
  }

  function showCertificate(cred) {
    clearTimeout(pollTimer);
    current = null;
    setView('done');
    $('cert-name').textContent = cred.name || '';
    $('cert-ref').textContent = cred.ref;
    $('cert-issued').textContent = cred.issued;
    $('cert-check').textContent = 'Verified · signed by A Network';
    $('cert-check').className = 'msg good fund-center';
    $('cert-download').onclick = () => download(`anet-supporter-${cred.ref}.json`, cred);
    $('cert-copy').onclick = (e) => copy(e.currentTarget, toCode(cred));
  }

  function tick() {
    clearTimeout(tickTimer);
    if (!current) return;
    const left = Date.parse(current.expires_at) - Date.now();
    $('sup-left').textContent = left > 0 ? `${Math.ceil(left / 60000)} min left` : 'time is up';
    tickTimer = setTimeout(tick, 30000);
  }

  function showPayment(req) {
    current = req;
    setView('pay');
    say('sup-msg', '');
    const uri = bip21(expected.address, req.amount_sats, 'A Network supporter');
    $('sup-sats').textContent = num(req.amount_sats);
    $('sup-btc').textContent = satsToBtc(req.amount_sats);
    $('sup-usd').textContent = req.btc_usd ? ((req.amount_sats / 1e8) * req.btc_usd).toFixed(2) : '1.00';
    $('sup-address').textContent = expected.address;
    $('sup-open').href = uri;
    $('sup-status').textContent = statusText({ status: req.status }).text;
    renderQr($('sup-qr'), uri);
    tick();
    poll();
  }

  async function poll() {
    clearTimeout(pollTimer);
    const req = current;
    if (!req) return;
    let again = true;
    try {
      const { ok, status, body } = await api(`/supporter/${encodeURIComponent(req.id)}`, { headers: { 'x-support-token': req.token } });
      if (current !== req) return;
      if (status === 404) {
        again = false;
        say('sup-msg', 'The payment service no longer knows this request. Start over, or contact support if you paid.', 'bad');
      } else if (!ok) {
        say('sup-msg', 'Can’t reach the payment service right now. Your request is saved on this device.', 'warn');
      } else {
        say('sup-msg', '');
        const st = statusText(body);
        $('sup-status').textContent = st.text;
        $('sup-status').className = `row-value${st.cls ? ` fund-${st.cls}` : ''}`;
        $('sup-received').textContent = `${num(body.received_sats)} sats`;
        req.status = body.status;
        if (body.credential) {
          if (acceptCredential(body.credential)) {
            req.ref = body.credential.ref;
            keepRequest(req);
            return showCertificate(body.credential);
          }
          say('sup-msg', 'Your credential arrived but its signature could not be checked on this page. Keep this page and contact support.', 'bad');
          again = false;
        }
        if (body.status === 'expired') again = false;
        keepRequest(req);
      }
    } catch (_) {
      say('sup-msg', 'Can’t reach the payment service right now. Your request is saved on this device.', 'warn');
    }
    if (again && current === req) pollTimer = setTimeout(poll, POLL_MS);
  }

  async function startRequest(event) {
    event.preventDefault();
    const name = $('sup-name').value.trim();
    if (name && !NAME_RE.test(name)) return say('sup-msg', 'Name: up to 32 letters, digits, spaces, dots, dashes or underscores.', 'bad');
    const button = $('sup-start');
    button.disabled = true;
    say('sup-msg', '');
    try {
      const { ok, body } = await api('/supporter', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name || undefined, public: $('sup-public').checked }),
      });
      if (!ok) return say('sup-msg', sentence(body.error), 'bad');
      if (body.address !== expected.address || !/^[0-9a-f-]{36}$/.test(body.id) || !/^[0-9a-f]{64}$/.test(body.token)
        || !Number.isSafeInteger(body.amount_sats) || body.amount_sats < DUST || body.amount_sats > 1e6) {
        return say('sup-msg', 'The payment service sent an unexpected answer. Don’t pay; contact support.', 'bad');
      }
      const req = {
        id: body.id, token: body.token, amount_sats: body.amount_sats, btc_usd: Number(body.btc_usd) || null,
        expires_at: body.expires_at, created: new Date().toISOString(), status: 'awaiting', network: expected.network,
      };
      keepRequest(req);
      showPayment(req);
    } catch (_) {
      say('sup-msg', 'Can’t reach the payment service right now. Try again later.', 'bad');
    } finally {
      button.disabled = false;
    }
  }

  async function claim() {
    const txid = $('sup-txid').value.trim().toLowerCase();
    if (!current) return;
    if (!isTxid(txid)) return say('sup-msg', 'A transaction ID has 64 characters: 0–9 and a–f.', 'bad');
    try {
      const { ok, body } = await api(`/supporter/${encodeURIComponent(current.id)}/claim`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-support-token': current.token },
        body: JSON.stringify({ txid }),
      });
      if (!ok) return say('sup-msg', sentence(body.error), 'bad');
      say('sup-msg', 'Claimed. The status updates within a minute.', 'good');
      pollTimer = setTimeout(poll, POLL_MS);
    } catch (_) {
      say('sup-msg', 'Can’t reach the payment service right now. Try again later.', 'bad');
    }
  }

  // ── Restore and history ──
  function restore(text) {
    const cred = parseCredential(text);
    if (!cred) return say('res-msg', 'That isn’t a supporter code or file.', 'bad');
    if (!verifyCredential(cred, expected.keys, noble)) return say('res-msg', 'Not valid: it isn’t signed by A Network.', 'bad');
    if (cred.type === 'anet-donation-receipt') {
      keepReceipt(cred);
      return say('res-msg', 'Verified donation receipt · saved on this device.', 'good');
    }
    if (!acceptCredential(cred)) return say('res-msg', 'Not valid on this network.', 'bad');
    showCertificate(cred);
    say('res-msg', 'Verified · saved on this device.', 'good');
  }

  function historyItem(main, sub, action, onAction) {
    const li = document.createElement('li');
    const text = document.createElement('span');
    text.className = 'row-main';
    const a = document.createElement('span');
    a.textContent = main;
    const b = document.createElement('span');
    b.className = 'row-sub';
    b.textContent = sub;
    text.append(a, b);
    li.append(text);
    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-alt btn-sm';
      button.textContent = action;
      button.addEventListener('click', onAction);
      li.append(button);
    }
    return li;
  }

  function renderHistory() {
    const items = [];
    for (const req of load(STORE.requests, [])) {
      const when = String(req.created || '').slice(0, 10);
      const open = !req.ref && req.network === expected.network && req.status !== 'expired';
      items.push(historyItem(`Supporter · ${num(req.amount_sats)} sats`, `${when} · ${req.ref || statusText(req).text}`,
        open ? 'Open' : '', () => { showPayment(req); $('supporter').scrollIntoView({ behavior: 'smooth' }); }));
    }
    for (const r of load(STORE.receipts, [])) {
      items.push(historyItem(`Donation · ${num(r.amount_sats)} sats`, `${r.issued} · ${r.ref}`, 'Download', () => download(`anet-donation-${r.ref}.json`, r)));
    }
    $('hist-list').replaceChildren(...items);
    $('hist-empty').hidden = items.length > 0;
  }

  // ── Start ──
  async function loadConfig() {
    try {
      const { ok, body } = await api('/config');
      cfg = ok ? body : null;
    } catch (_) {
      cfg = null;
    }
    const alert = $('fund-alert');
    let paused = false;
    const test = cfg && cfg.network && cfg.network !== 'mainnet';
    if (test && /^tb1[02-9ac-hj-np-z]{8,87}$/.test(cfg.address)) {
      expected.address = cfg.address;
      expected.network = cfg.network === 'signet' ? 'bitcoin-signet' : 'bitcoin-testnet';
      expected.keys = TRUSTED_KEYS.concat(cfg.credential_keys || []);
      alert.className = 'notice info';
      alert.textContent = `Test network (${cfg.network}): supporter payments here use test coins, not real Bitcoin.`;
      alert.hidden = false;
    } else if (cfg && cfg.address && (test || cfg.address !== OFFICIAL)) {
      cfg = null;
      paused = true;
      alert.textContent = 'Supporter payments are paused: the payment service shows a different Bitcoin address than this page. Don’t pay it. Donations to the address below are safe.';
      alert.hidden = false;
    }
    const fee = cfg && cfg.fee_estimate;
    if (!cfg || !cfg.enabled) {
      $('sup-start').disabled = true;
      $('sup-fee').textContent = paused ? 'Supporter payments are paused.' : 'Supporter payments open soon. Donations work now.';
    } else if (fee && fee.typical_usd != null) {
      $('sup-fee').textContent = `Bitcoin network fee now: about $${Number(fee.typical_usd).toFixed(2)}, paid by you${fee.typical_usd > 1 ? '. It is more than $1 right now; you may want to wait' : ''}.`;
    }
  }

  function wire() {
    $('sup-form').addEventListener('submit', startRequest);
    $('sup-claim').addEventListener('click', claim);
    $('sup-new').addEventListener('click', () => { clearTimeout(pollTimer); current = null; setView('form'); say('sup-msg', ''); });
    $('cert-print').addEventListener('click', () => global.print());
    $('don-amount').addEventListener('input', renderDonation);
    $('don-unit').addEventListener('change', renderDonation);
    $('don-receipt').addEventListener('click', getReceipt);
    $('res-verify').addEventListener('click', () => restore($('res-code').value));
    $('res-file').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (file) restore(file.size <= 8192 ? await file.text() : '');
    });
    for (const button of document.querySelectorAll('[data-copy]')) {
      button.addEventListener('click', () => copy(button, $(button.dataset.copy).textContent.trim()));
    }
  }

  async function start() {
    wire();
    renderDonation();
    await loadConfig();
    renderDonation();
    const cred = load(STORE.credential, null);
    if (cred && acceptCredential(cred)) showCertificate(cred);
    else {
      const open = load(STORE.requests, []).find((req) => !req.ref && req.network === expected.network
        && req.status !== 'expired' && Date.now() - Date.parse(req.created) < 3 * 86400000);
      if (open && cfg) showPayment(open);
    }
    renderHistory();
  }

  start();
})(typeof window !== 'undefined' ? window : globalThis);
