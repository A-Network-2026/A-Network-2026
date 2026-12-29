/* Supported Networks page: renders the table from assets/networks.json (the network registry).
 * Everything from the registry is written with textContent or element attributes, never as HTML.
 * Pure helpers are exported as window.WalletNetworks. */
(function (global) {
  'use strict';

  const REPO_BLOB = 'https://github.com/A-Network-2026/A-Network-2026/blob/main/';
  const CAPS = ['view', 'send', 'receive', 'swap', 'sign'];
  const CAP_LABEL = { view: 'View', send: 'Send', receive: 'Receive', swap: 'Swap', sign: 'Sign' };
  const BASIS_TEXT = {
    official: 'Operated by A Network',
    'official-docs': 'Listed in the network’s own documentation',
    chainlist: 'Listed on chainlist.org; not found in the network’s documentation pages that were checked',
    community: 'Widely used third-party explorer; not confirmed as official',
  };
  const SAFE_URL = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:[/?#][^\s"'<>\\]*)?$/;
  const SAFE_PATH = /^assets\/img\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;
  const FIELD_LABEL = { evm_chain_id: 'Chain id', native_currency: 'Native currency', explorer: 'Explorer', chain_identifier: 'Chain identifier' };

  /** The short name shown for a source link: its host, with the chainlist dataset named for what it is. */
  function sourceName(url) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      return host === 'chainid.network' ? 'chainlist.org data' : host;
    } catch (_) { return 'source'; }
  }

  const isWallet = (n) => Boolean(n.capabilities && n.capabilities.send && n.capabilities.receive && n.capabilities.sign);

  /** One short phrase for what A Network supports on a network. */
  function supportText(n) {
    if (n.availability !== 'live') return 'Planned · not yet supported';
    if (!isWallet(n)) return 'Swap on the DEX only';
    return n.capabilities.swap ? 'Wallet and swap' : 'Wallet only, no swap';
  }

  /** Counts for the summary chips. */
  function summarize(networks) {
    const list = Array.isArray(networks) ? networks : [];
    return {
      total: list.length,
      wallet: list.filter((n) => n.availability === 'live' && isWallet(n)).length,
      swapOnly: list.filter((n) => n.availability === 'live' && !isWallet(n)).length,
      planned: list.filter((n) => n.availability !== 'live').length,
    };
  }

  /** The rows that match a status filter ('all' | 'live' | 'planned') and a search text. */
  function filterNetworks(networks, status, query) {
    const q = String(query || '').trim().toLowerCase();
    return networks.filter((n) => {
      if (status === 'live' && n.availability !== 'live') return false;
      if (status === 'planned' && n.availability === 'live') return false;
      if (!q) return true;
      const hay = [n.name, n.official_name, n.native_currency && n.native_currency.symbol, n.native_currency && n.native_currency.name, n.evm_chain_id == null ? '' : String(n.evm_chain_id), n.chain_identifier || ''].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  global.WalletNetworks = { isWallet, supportText, summarize, filterNetworks, BASIS_TEXT };

  const document = global.document;
  if (!document || !document.getElementById('net-rows')) return;

  const $ = (id) => document.getElementById(id);

  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value == null || value === false) continue;
        if (key === 'text') node.textContent = value;
        else if (key === 'class') node.className = value;
        else node.setAttribute(key, value === true ? '' : String(value));
      }
    }
    for (const kid of kids) if (kid != null) node.append(kid);
    return node;
  }

  function link(href, text) {
    if (!SAFE_URL.test(String(href || ''))) return el('span', { text });
    return el('a', { href, text, target: '_blank', rel: 'noopener noreferrer' });
  }

  const tipId = (n) => 'tip-net-' + n.id;
  const tipButton = (n) => el('button', { type: 'button', class: 'tip-btn', 'aria-label': 'About ' + n.name, 'aria-expanded': 'false', 'aria-controls': tipId(n) });

  function capsList(n) {
    const ul = el('ul', { class: 'caps', 'aria-label': 'What A Network software does on ' + n.name });
    for (const cap of CAPS) {
      const on = Boolean(n.capabilities && n.capabilities[cap]);
      ul.append(el('li', { class: on ? 'on' : 'off' }, document.createTextNode(CAP_LABEL[cap]), el('span', { class: 'sr', text: on ? ': supported' : ': not supported' })));
    }
    return ul;
  }

  function row(n) {
    const tr = el('tr', { 'data-network': n.id, role: 'row' });
    const cell = (label, props, ...kids) => el('td', { ...props, role: 'cell', 'data-label': label }, ...kids);
    const logo = SAFE_PATH.test(String(n.logo && n.logo.path)) ? el('img', { src: n.logo.path, alt: '', width: 28, height: 28, loading: 'lazy', decoding: 'async' }) : null;
    const name = el('span', { class: 'net-name' }, el('b', { text: n.name }), n.official_name && n.official_name !== n.name ? el('small', { text: n.official_name }) : null);
    tr.append(cell(null, null, el('div', { class: 'net' }, logo, name, tipButton(n))));

    const live = n.availability === 'live';
    tr.append(cell('Status', { class: 'wrap' },
      el('span', { class: 'avail ' + (live ? 'avail-live' : 'avail-planned'), text: live ? 'Live' : 'Planned' }),
      el('div', { class: 'hint', text: supportText(n) })));
    tr.append(cell('What A Network software does', null, capsList(n)));

    const cur = n.native_currency || {};
    tr.append(cell('Native currency', { class: 'num nowrap', text: `${cur.symbol || '?'} · ${cur.decimals == null ? '?' : cur.decimals} decimals` }));
    const chainId = n.evm_chain_id != null ? String(n.evm_chain_id) : 'Not EVM';
    tr.append(cell('Chain ID', { class: 'num', text: chainId }));

    const exp = n.explorer || {};
    const note = exp.basis === 'community' ? el('div', { class: 'hint', text: 'not confirmed as official' }) : null;
    tr.append(cell('Explorer', null, link(exp.url, exp.name || 'Explorer'), note));
    return tr;
  }

  function tipFor(n) {
    const tip = el('div', { id: tipId(n), class: 'tip', role: 'dialog', 'aria-labelledby': tipId(n) + '-title', tabindex: '-1', hidden: true },
      el('button', { type: 'button', class: 'tip-close', 'aria-label': 'Close', text: '×' }),
      el('h3', { id: tipId(n) + '-title', text: n.name }));
    const ul = el('ul');
    const add = (...kids) => ul.append(el('li', null, ...kids));
    if (n.official_name && n.official_name !== n.name) add(document.createTextNode('Official name: ' + n.official_name + '.'));
    add(document.createTextNode(n.scope || ''));
    if (n.notes) add(document.createTextNode(n.notes));

    const caps = CAPS.filter((c) => n.capabilities && n.capabilities[c]);
    if (caps.length) {
      const li = el('li', null, document.createTextNode('Evidence in this repository. '));
      caps.forEach((cap, i) => {
        if (i) li.append(document.createTextNode('; '));
        li.append(document.createTextNode(CAP_LABEL[cap] + ': '));
        const items = (n.evidence && n.evidence[cap]) || [];
        items.forEach((item, j) => {
          if (j) li.append(document.createTextNode(', '));
          li.append(link(REPO_BLOB + item.file + '#L' + item.line, item.file + ':' + item.line));
        });
      });
      ul.append(li);
    } else {
      add(document.createTextNode('A Network software does not view, send, receive, swap or sign on this network.'));
    }

    const v = n.verification || {};
    const vli = el('li', null, document.createTextNode(`Data ${v.status === 'verified' ? 'verified' : 'unverified'} on ${v.checked_on || 'an unknown date'}. `));
    const byField = new Map();
    for (const s of Array.isArray(v.sources) ? v.sources : []) {
      if (!byField.has(s.field)) byField.set(s.field, []);
      byField.get(s.field).push(s.url);
    }
    [...byField].forEach(([field, urls], i) => {
      if (i) vli.append(document.createTextNode('; '));
      vli.append(document.createTextNode(FIELD_LABEL[field] || field.replace(/_/g, ' ')), document.createTextNode(': '));
      [...new Set(urls)].forEach((url, j) => {
        if (j) vli.append(document.createTextNode(', '));
        vli.append(link(url, sourceName(url)));
      });
    });
    ul.append(vli);

    const exp = n.explorer || {};
    add(document.createTextNode('Explorer: ' + (BASIS_TEXT[exp.basis] || 'basis not recorded') + '.'));

    const logo = n.logo || {};
    const lli = el('li', null, document.createTextNode('Logo: '));
    if (logo.status === 'licensed') {
      lli.append(document.createTextNode(`${logo.license}, `), link(logo.source_url, 'source file'), document.createTextNode(', '), link(logo.license_url, 'license'), document.createTextNode('. The logo only identifies the network.'));
    } else if (logo.status === 'official') {
      lli.append(document.createTextNode('the official A Network logo.'));
    } else {
      lli.append(document.createTextNode('neutral placeholder; no properly licensed logo source was verified.'));
    }
    ul.append(lli);
    tip.append(ul);
    return tip;
  }

  const state = { all: [], status: 'all', query: '' };

  function render() {
    const rows = $('net-rows');
    const shown = filterNetworks(state.all, state.status, state.query);
    rows.textContent = '';
    for (const n of shown) rows.append(row(n));
    $('net-empty').hidden = shown.length > 0;
    $('net-table-wrap').hidden = shown.length === 0;
    $('net-status').textContent = `Showing ${shown.length} of ${state.all.length} networks.`;
  }

  function setCounts(networks) {
    const s = summarize(networks);
    const box = $('net-counts');
    box.textContent = '';
    const items = [
      [`${s.total} networks listed`, 'plain'],
      [`${s.wallet} with wallet support`, 'good'],
      [`${s.swapOnly} swap only`, ''],
      [`${s.planned} planned, not yet supported`, 'plain'],
    ];
    for (const [text, cls] of items) box.append(el('li', { class: cls, text }));
  }

  function fail() {
    $('net-status').textContent = '';
    const box = $('net-error');
    box.hidden = false;
    box.textContent = 'Data unavailable. The network registry could not be loaded. You can read it as ';
    box.append(localLink('assets/networks.json', 'networks.json'), document.createTextNode('.'));
    $('net-controls').hidden = true;
    $('net-table-wrap').hidden = true;
  }

  function localLink(href, text) { return el('a', { href, text }); }

  async function load() {
    try {
      const res = await fetch('assets/networks.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data || !Array.isArray(data.networks) || !data.networks.length) throw new Error('empty registry');
      state.all = data.networks;
      const tips = $('net-tips');
      for (const n of state.all) tips.append(tipFor(n));
      setCounts(state.all);
      $('net-checked').textContent = data.checked_on || '';
      $('net-controls').hidden = false;
      $('net-busy').setAttribute('aria-busy', 'false');
      render();
    } catch (_) {
      fail();
    }
  }

  document.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.status = btn.getAttribute('data-filter');
      document.querySelectorAll('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      render();
    });
  });
  $('net-search').addEventListener('input', (event) => { state.query = event.target.value; render(); });

  load();
})(window);
