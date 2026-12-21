/* AnetScan helpers with no DOM and no network, used by assets/js/scan.js and tests/frontend/scan.test.mjs:
 * hash routes, search classification, exact ANTS amounts and shares, CSV, transaction ids and records. */
(function (root) {
  'use strict';

  const PAGES = ['blocks', 'block', 'txs', 'tx', 'accounts', 'address', 'tokens', 'token', 'validators', 'supply', 'dex', 'charts'];
  // Anchors of the former one-page explorer that older links still use.
  const ANCHORS = { blockchain: 'blocks', validators: 'validators', tokens: 'tokens' };

  /** '#/block/12?p=2' → { page: 'block', id: '12', query: { p: '2' } }. '' and '#/' are home, an unknown route
   * is 'notfound', and an in-page anchor that is not a route (#main) is null. */
  function parseRoute(hash) {
    const h = String(hash || '').replace(/^#/, '');
    if (h === '' || h === '/') return { page: 'home', id: '', query: {} };
    if (ANCHORS[h]) return { page: ANCHORS[h], id: '', query: {} };
    if (h[0] !== '/') return null;
    const cut = h.indexOf('?');
    const [page, ...rest] = (cut < 0 ? h : h.slice(0, cut)).slice(1).split('/');
    let id = rest.join('/');
    try { id = decodeURIComponent(id); } catch (_) { id = ''; }
    const query = Object.fromEntries(new URLSearchParams(cut < 0 ? '' : h.slice(cut + 1)));
    return PAGES.includes(page) ? { page, id, query } : { page: 'notfound', id: '', query: {} };
  }

  /** The link of a route: href('tx', hash, { block: 12 }) → '#/tx/<hash>?block=12'. */
  function href(page, id, query) {
    const qs = query ? new URLSearchParams(query).toString() : '';
    return '#/' + page + (id != null && id !== '' ? '/' + encodeURIComponent(id) : '') + (qs ? '?' + qs : '');
  }

  /** What a search is for: { kind, value } with kind block, hash (a block or a transaction), tx, address, name
   * or token, from the text's shape and the filter; null when it can be none of them. */
  function classify(input, filter = 'all') {
    const q = String(input || '').trim();
    const any = filter === 'all';
    const height = q.replace(/^#/, '').replace(/,/g, '');
    const hex = q.replace(/^0x/i, '').toLowerCase();
    if ((any || filter === 'block') && /^\d{1,15}$/.test(height)) return { kind: 'block', value: String(Number(height)) };
    if ((any || filter === 'block' || filter === 'tx') && /^[0-9a-f]{64}$/.test(hex)) return { kind: any ? 'hash' : filter, value: hex };
    if ((any || filter === 'address') && /^ANET[0-9A-F]{20,60}$/i.test(q)) return { kind: 'address', value: q.toUpperCase() };
    if ((any || filter === 'name') && /^[a-z0-9-]{1,62}\.ant$/i.test(q)) return { kind: 'name', value: q.toLowerCase() };
    if (filter === 'name' && /^[a-z0-9-]{1,62}$/i.test(q)) return { kind: 'name', value: q.toLowerCase() + '.ant' };
    if ((any || filter === 'token') && /^[a-z][a-z0-9]{1,11}$/i.test(q)) return { kind: 'token', value: q.toUpperCase() };
    return null;
  }

  /** An integer amount of base units as an exact, grouped decimal: units(2100000000000000) → '21,000,000' ANET,
   * units(25000) → '0.00025' (8 decimals: 1 ANET = 100,000,000 ANTS). '—' for anything but an integer. */
  function units(value, decimals = 8) {
    let n;
    try {
      if (value === null || value === '' || typeof value === 'boolean') throw new TypeError('not an amount');
      n = BigInt(typeof value === 'string' ? value.trim() : value);
    } catch (_) {
      return '—';
    }
    const digits = (n < 0n ? -n : n).toString().padStart(decimals + 1, '0');
    const whole = digits.slice(0, digits.length - decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const frac = digits.slice(digits.length - decimals).replace(/0+$/, '');
    return (n < 0n ? '-' : '') + whole + (frac ? '.' + frac : '');
  }

  /** An integer amount `part` as a percentage of `whole`, exact and rounded half up to 4 decimals:
   * share(13727231652, 25887605686) → '53.0263%'. '<0.0001%' for a smaller part that is not 0; '—' unless both are
   * integers, the part is not negative and the whole is positive. */
  function share(part, whole) {
    const big = (v) => {
      if (v === null || v === '' || typeof v === 'boolean') throw new TypeError('not an amount');
      return BigInt(typeof v === 'string' ? v.trim() : v);
    };
    let p, w;
    try {
      p = big(part);
      w = big(whole);
    } catch (_) {
      return '—';
    }
    if (p < 0n || w <= 0n) return '—';
    const e4 = (p * 2000000n + w) / (2n * w); // the percentage × 10,000
    if (e4 === 0n) return p === 0n ? '0%' : '<0.0001%';
    return `${e4 / 10000n}.${String(e4 % 10000n).padStart(4, '0')}%`;
  }

  /** One CSV field (RFC 4180). A leading = + - @ is neutralised, so a spreadsheet never runs it as a formula. */
  function csvCell(value) {
    let s = String(value == null ? '' : value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  const toCsv = (rows) => rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';

  /** A transaction's id as anet-chain computes it (Transaction::id): its tx_hash when it carries one, else the
   * SHA-256 of its JSON exactly as the node serves it (same field order, no spaces). */
  async function txId(tx) {
    const own = tx && typeof tx.tx_hash === 'string' ? tx.tx_hash.trim() : '';
    if (own) return own.toLowerCase();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(tx)));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // A field of the signed request an event seals: its `auth` attribute is that request's JSON.
  function sealed(attributes, key) {
    try {
      const value = typeof attributes.auth === 'string' ? JSON.parse(attributes.auth)[key] : null;
      return typeof value === 'string' ? value : null;
    } catch (_) {
      return null;
    }
  }

  /** The hashes an event carries, in lowercase, as ANET Core 0.11.1 finds it by GET /transactions/:hash: its tx_hash,
   * the action_hash of the signed request it seals (auth) and, in a NetworkFee record, that of the action that paid. */
  function eventHashes(event) {
    const e = event || {};
    const a = e.attributes || {};
    const paid = e.event_type === 'NetworkFee' ? a.action_hash : null;
    return [e.tx_hash, sealed(a, 'action_hash'), paid].filter((h) => typeof h === 'string' && h.trim() !== '').map((h) => h.trim().toLowerCase());
  }

  /** The record GET /transactions/:hash answers, built from a block that seals `hash` (AnetScan's fallback for a node
   * that cannot answer): `txIndex` is the index of the block transaction with that id, or -1 for an action known by
   * its events, and `tip` the latest height. null when the block holds neither. */
  function recordIn(hash, block, txIndex, tip) {
    const b = block || {};
    const txs = Array.isArray(b.transactions) ? b.transactions : [];
    const transaction = txIndex >= 0 && txIndex < txs.length ? txs[txIndex] : null;
    const events = (Array.isArray(b.events) ? b.events : []).map((e, index) => ({ ...e, index })).filter((e) => eventHashes(e).includes(hash));
    if (!transaction && !events.length) return null;
    const height = Number(b.block_height);
    return {
      hash, kind: transaction ? 'transaction' : 'action', status: 'confirmed',
      block_height: height, block_hash: b.hash || null, block_time: b.epoch_end || null,
      index: transaction ? txIndex : events[0].index, confirmations: Math.max(0, Number(tip) - height) + 1,
      transaction, events,
    };
  }

  /** What a transaction page shows of a GET /transactions/:hash record. A transaction gives its own fields. A signed
   * action gives what its events say: its first event other than the NetworkFee record (else that record, typed by
   * its fee route, as for a DEX swap before AIP-4), the signer of the request it seals, and the fee it paid. */
  function txSummary(record) {
    const r = record || {};
    const t = r.transaction;
    if (t) return { type: t.tx_type, from: t.from, to: t.to, ants: t.amount_ants, fee: t.fee_ants, nonce: t.nonce, memo: t.memo || '', time: t.timestamp || null };
    const events = Array.isArray(r.events) ? r.events : [];
    const paid = events.find((e) => e && e.event_type === 'NetworkFee');
    const main = events.find((e) => e && e.event_type !== 'NetworkFee') || paid || {};
    const a = main.attributes || {};
    const f = (paid && paid.attributes) || {};
    return {
      type: main === paid ? f.route || 'NetworkFee' : main.event_type || null,
      from: sealed(a, 'wallet') || a.from || a.wallet || a.owner || a.trader || a.address || f.payer || null,
      to: a.to || null,
      ants: a.symbol === 'ANET' && a.amount != null ? a.amount : null,
      fee: f.fee_ants != null ? f.fee_ants : null,
      nonce: null, memo: '', time: main.timestamp || null,
    };
  }

  root.AnetScanLib = { parseRoute, href, classify, units, share, csvCell, toCsv, txId, eventHashes, recordIn, txSummary };
})(typeof window !== 'undefined' ? window : globalThis);
