/* AnetScan helpers with no DOM and no network, used by assets/js/scan.js and tests/frontend/scan.test.mjs:
 * hash routes, search classification, exact ANTS amounts, CSV and transaction ids. */
(function (root) {
  'use strict';

  const PAGES = ['blocks', 'block', 'txs', 'tx', 'address', 'tokens', 'token', 'validators', 'supply', 'dex', 'charts'];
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

  root.AnetScanLib = { parseRoute, href, classify, units, csvCell, toCsv, txId };
})(typeof window !== 'undefined' ? window : globalThis);
