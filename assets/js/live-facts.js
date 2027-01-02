// Live figures for the homepage and the investor overview, read from A Network's public supply and P2P APIs.
// Nothing is estimated: a figure that cannot be read shows "Unavailable". Elements opt in with data-live="<key>".
(function (root) {
  'use strict';
  const API = 'https://api.a-network.net';
  const num = (n, digits = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const finite = (n) => n !== null && n !== undefined && n !== '' && Number.isFinite(Number(n));

  function facts(supply, p2p) {
    const a = supply && supply.anet;
    const w = supply && supply.wanet;
    const t = p2p && p2p.trading;
    const height = a && finite(a.height) ? Number(a.height) : null;
    const activation = t && finite(t.activation_height) ? Number(t.activation_height) : null;
    let p2pStatus = null, p2pSub = null;
    if (t && activation !== null) {
      if (t.open) { p2pStatus = 'Open'; p2pSub = `since Layer 1 block ${num(activation)}`; }
      else if (t.suspended) { p2pStatus = 'Paused'; p2pSub = 'refunds keep working'; }
      else if (height !== null && height >= activation) { p2pStatus = 'Opening'; p2pSub = `at Layer 1 block ${num(activation)}`; }
      else if (height !== null) { p2pStatus = num(activation - height); p2pSub = `blocks until block ${num(activation)}`; }
    }
    return {
      height: height !== null ? num(height) : null,
      issued: a && finite(a.total) ? num(a.total, 2) : null,
      max: a && finite(a.max) ? num(a.max) : null,
      circulating: a && finite(a.circulating) ? num(a.circulating, 2) : null,
      locked: a && a.inputs && finite(a.inputs.locked_ants) ? num(Number(a.inputs.locked_ants) / 1e8, 2) : null,
      burned: a && a.inputs && finite(a.inputs.burned_ants) ? num(Number(a.inputs.burned_ants) / 1e8, 2) : null,
      wanetCirculating: w && finite(w.circulating) ? num(Math.floor(Number(w.circulating))) : null,
      wanetTotal: w && finite(w.total) ? num(Math.floor(Number(w.total))) : null,
      p2p: p2pStatus,
      'p2p-sub': p2pSub,
      readAt: (a && a.read_at) || (w && w.read_at) || null,
    };
  }

  const getJson = (path) => root.fetch(API + path, { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);

  async function load(doc) {
    const nodes = doc.querySelectorAll('[data-live]');
    if (!nodes.length) return null;
    const [supply, p2p] = await Promise.all([getJson('/supply'), getJson('/p2p/offers')]);
    const f = facts(supply, p2p);
    for (const el of nodes) {
      const key = el.getAttribute('data-live');
      if (key === 'read-at') el.textContent = f.readAt ? `Read ${new Date(f.readAt).toUTCString().replace(/:\d\d GMT$/, ' UTC')}` : 'Live figures unavailable right now';
      else el.textContent = f[key] || 'Unavailable';
      el.classList.toggle('is-unavailable', !f[key] && key !== 'read-at');
    }
    return f;
  }

  root.AnetLiveFacts = { facts, load };
  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', () => load(root.document));
    else load(root.document);
  }
})(typeof window !== 'undefined' ? window : globalThis);
