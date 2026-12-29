// wallet/ (wallet.a-network.net, also served at a-network.net/wallet/): the network registry, the pages' links,
// their Content Security Policy friendliness and the honesty of their labels. No network access.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { read, ROOT } from './harness.mjs';

const WALLET = path.join(ROOT, 'wallet');
const registry = JSON.parse(read('wallet/assets/networks.json'));
const CAPS = ['view', 'send', 'receive', 'swap', 'sign'];
const page = (file) => read(`wallet/${file}`);
const sha256 = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel)) && fs.statSync(path.join(ROOT, rel)).isFile();

const PAGES = [
  'index.html', 'download.html', 'features.html', 'networks.html', 'buy.html', 'sell.html', 'swap.html', 'send.html', 'receive.html',
  'portfolio.html', 'anet-pay.html', 'virtual-card.html', 'digital-accounts.html', 'merchant-services.html', 'developers.html',
  'security.html', 'quantum-security.html', 'fees.html', 'countries.html', 'support.html', 'legal.html', 'release-notes.html', 'status.html',
];
const files = fs.readdirSync(WALLET).filter((f) => f.endsWith('.html')).sort();

// Chain ids as listed by chainlist.org on 2026-12-20 (Monad and Sei on 2026-12-29; networks.json says which official pages agree).
const EVM_IDS = {
  ethereum: 1, 'bnb-smart-chain': 56, polygon: 137, 'arbitrum-one': 42161, 'arbitrum-nova': 42170, optimism: 10, base: 8453,
  'avalanche-c-chain': 43114, linea: 59144, scroll: 534352, 'zksync-era': 324, gnosis: 100, sonic: 146, celo: 42220, cronos: 25,
  opbnb: 204, mantle: 5000, blast: 81457, monad: 143, sei: 1329,
};
const OTHER = ['bitcoin', 'solana', 'tron', 'ton', 'sui', 'aptos', 'xrp-ledger', 'cardano', 'litecoin', 'dogecoin', 'stellar', 'cosmos', 'polkadot', 'near', 'tezos', 'algorand'];

test('the site has exactly the pages of the brief', () => {
  assert.deepEqual(files, [...PAGES].sort());
});

test('networks.json lists ANET (L1) and every requested network with a complete, typed record', () => {
  const ids = registry.networks.map((n) => n.id);
  assert.deepEqual(ids, ['anet-l1', ...Object.keys(EVM_IDS), ...OTHER]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(registry.schema_version, 1);
  assert.deepEqual(Object.keys(registry.capability_definitions).sort(), [...CAPS].sort());
  const https = /^https:\/\/[^\s"'<>]+$/;
  for (const n of registry.networks) {
    const at = `network ${n.id}`;
    assert.match(n.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, at);
    for (const key of ['name', 'official_name', 'scope']) assert.ok(typeof n[key] === 'string' && n[key].trim(), `${at}: ${key}`);
    assert.ok(['anet', 'evm', 'other'].includes(n.family), at);
    assert.ok(typeof n.native_currency.symbol === 'string' && n.native_currency.symbol && typeof n.native_currency.name === 'string', at);
    assert.ok(Number.isInteger(n.native_currency.decimals) && n.native_currency.decimals >= 0 && n.native_currency.decimals <= 24, at);
    if (n.family === 'evm') assert.equal(n.evm_chain_id, EVM_IDS[n.id], `${at}: EVM chain id`);
    else assert.equal(n.evm_chain_id, null, `${at}: not an EVM chain`);
    assert.match(n.explorer.url, https, at);
    assert.ok(['official', 'official-docs', 'chainlist', 'community'].includes(n.explorer.basis), at);
    assert.ok(['live', 'planned'].includes(n.availability), at);
    assert.deepEqual(Object.keys(n.capabilities), CAPS, at);
    for (const cap of CAPS) assert.equal(typeof n.capabilities[cap], 'boolean', `${at}: ${cap}`);
    // Verification: a "verified" record names the sources of every fact it claims.
    const v = n.verification;
    assert.match(v.checked_on, /^\d{4}-\d{2}-\d{2}$/, at);
    assert.ok(['verified', 'unverified'].includes(v.status), at);
    const fields = new Set(v.sources.map((s) => s.field));
    for (const s of v.sources) assert.match(s.url, https, at);
    if (v.status === 'verified') {
      assert.ok(fields.has('native_currency'), `${at}: a source for the native currency`);
      if (n.family === 'evm') assert.ok(fields.has('evm_chain_id'), `${at}: a source for the chain id`);
      if (['official-docs', 'chainlist'].includes(n.explorer.basis)) assert.ok(fields.has('explorer'), `${at}: a source for the explorer`);
    }
  }
  const evm = registry.networks.filter((n) => n.family === 'evm').map((n) => n.evm_chain_id);
  assert.equal(new Set(evm).size, evm.length, 'chain ids are unique');
});

test('no capability is true without evidence in this repository, and planned networks support nothing', () => {
  let proven = 0;
  for (const n of registry.networks) {
    const at = `network ${n.id}`;
    const claimed = CAPS.filter((cap) => n.capabilities[cap]);
    assert.deepEqual(Object.keys(n.evidence).sort(), [...claimed].sort(), `${at}: evidence exactly for the true capabilities`);
    for (const cap of claimed) {
      assert.ok(Array.isArray(n.evidence[cap]) && n.evidence[cap].length > 0, `${at}: ${cap} needs evidence`);
      for (const item of n.evidence[cap]) {
        assert.ok(!item.file.includes('..') && !path.isAbsolute(item.file), `${at}: ${item.file}`);
        assert.ok(exists(item.file), `${at}: ${item.file} does not exist`);
        const lines = read(item.file).split('\n');
        assert.ok(Number.isInteger(item.line) && item.line >= 1 && item.line <= lines.length, `${at}: ${item.file}:${item.line}`);
        assert.ok(item.symbol && lines[item.line - 1].includes(item.symbol), `${at}: ${item.file}:${item.line} no longer contains ${item.symbol}`);
        proven += 1;
      }
    }
    if (n.availability === 'planned') assert.deepEqual(claimed, [], `${at}: a planned network supports nothing yet`);
    else assert.ok(claimed.length > 0, `${at}: live needs at least one capability`);
  }
  assert.ok(proven >= 10);
  // Wallet networks (ANET Core Wallet 1.10.0): another one must come with evidence and new wording on the pages.
  const wallets = registry.networks.filter((n) => n.capabilities.send || n.capabilities.receive || n.capabilities.sign).map((n) => n.id);
  assert.deepEqual(wallets, ['anet-l1', 'ethereum', 'bnb-smart-chain', 'polygon', 'arbitrum-one', 'optimism', 'base', 'avalanche-c-chain',
    'linea', 'zksync-era', 'monad', 'sei']);
  assert.deepEqual(registry.networks.filter((n) => n.availability === 'live').map((n) => n.id), [...wallets, 'solana']);
  // Swaps: BNB Smart Chain and Ethereum, and inside the wallet where KyberSwap serves the network (not zkSync Era or Sei).
  assert.deepEqual(registry.networks.filter((n) => n.family === 'evm' && n.capabilities.swap).map((n) => n.id),
    ['ethereum', 'bnb-smart-chain', 'polygon', 'arbitrum-one', 'optimism', 'base', 'avalanche-c-chain', 'linea', 'monad']);
});

test('logos are the official one, CC0 files pinned to a commit, or a placeholder; SVGs are sanitized', () => {
  assert.equal(sha256('wallet/assets/img/a-network-logo.png'), sha256('logo.png'), 'official logo, unchanged');
  assert.equal(sha256('wallet/assets/img/apple-touch-icon.png'), sha256('apple-touch-icon.png'));
  const used = new Set();
  for (const n of registry.networks) {
    const logo = n.logo;
    used.add(logo.path);
    assert.ok(exists(`wallet/${logo.path}`), `${n.id}: ${logo.path}`);
    assert.equal(sha256(`wallet/${logo.path}`), logo.sha256, `${n.id}: logo changed`);
    if (logo.status === 'licensed') {
      assert.equal(logo.license, 'CC0-1.0', n.id);
      assert.match(logo.source_url, /^https:\/\/raw\.githubusercontent\.com\/spothq\/cryptocurrency-icons\/[0-9a-f]{40}\/svg\/color\/[a-z]+\.svg$/, n.id);
      assert.match(logo.license_url, /^https:\/\/github\.com\/spothq\/cryptocurrency-icons\/blob\/[0-9a-f]{40}\/LICENSE\.md$/, n.id);
    } else if (logo.status === 'placeholder') {
      assert.equal(logo.path, 'assets/img/networks/placeholder.svg');
      assert.equal(logo.source_url, null);
    } else {
      assert.equal(n.id, 'anet-l1');
      assert.equal(logo.status, 'official');
    }
  }
  const allowed = new Set(['svg', 'g', 'circle', 'path', 'defs', 'filter', 'feOffset', 'feGaussianBlur', 'feColorMatrix', 'use']);
  for (const file of fs.readdirSync(path.join(WALLET, 'assets/img/networks'))) {
    assert.ok(used.has(`assets/img/networks/${file}`), `${file} is not in the registry`);
    const svg = read(`wallet/assets/img/networks/${file}`);
    for (const [, tag] of svg.matchAll(/<\s*([A-Za-z][\w:-]*)/g)) assert.ok(allowed.has(tag), `${file}: <${tag}> is not allowed`);
    assert.doesNotMatch(svg, /\son[a-z]+\s*=|javascript:|data:|@import|<!ENTITY/i, file);
    for (const [, ref] of svg.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/g)) assert.match(ref, /^#/, `${file}: external reference`);
    for (const [, ref] of svg.matchAll(/url\(\s*["']?([^)"']*)/g)) assert.match(ref, /^#/, `${file}: external url()`);
    const urls = [...svg.matchAll(/https?:\/\/[^\s"')]+/g)].map((m) => m[0]);
    assert.deepEqual(urls.filter((u) => !['http://www.w3.org/2000/svg', 'http://www.w3.org/1999/xlink'].includes(u)), [], `${file}: external address`);
  }
});

// Resolves a link found on a wallet page to a file of this repository (or null for hosts that are not checked here).
function target(href, from) {
  const hash = href.includes('#') ? href.slice(href.indexOf('#') + 1) : '';
  const clean = href.replace(/[?#].*$/, '');
  if (/^https?:\/\//.test(href)) {
    const url = new URL(href);
    if (url.hostname === 'a-network.net') {
      const p = decodeURIComponent(url.pathname).replace(/^\//, '');
      return { file: !p || p.endsWith('/') ? `${p}index.html` : p, hash };
    }
    const repo = href.match(/^https:\/\/github\.com\/A-Network-2026\/A-Network-2026\/(?:blob|tree)\/main\/([^?#]+)/);
    if (repo) return { file: repo[1].replace(/\/$/, ''), hash: '', any: true };
    return null;
  }
  return { file: path.posix.normalize(path.posix.join('wallet', path.posix.dirname(from), clean || from)), hash };
}

test('every link, script, stylesheet and image on every page resolves to a file, with relative links only', () => {
  const HOSTS = new Set(['a-network.net', 'explorer.a-network.net', 'api.a-network.net', 'github.com', 'apps.apple.com', 'play.google.com', 'chromewebstore.google.com', 'anet-private-mainnet.onrender.com']);
  let checked = 0;
  for (const file of PAGES) {
    const html = page(file);
    for (const [, tag, attrs] of html.matchAll(/<(a|link|script|img)\b([^>]*)>/g)) {
      const value = (attrs.match(/\s(?:href|src)="([^"]*)"/) || [])[1];
      if (value === undefined || value.startsWith('mailto:')) continue;
      if (value.startsWith('#')) {
        assert.ok(html.includes(`id="${value.slice(1)}"`), `${file}: ${value}`);
        continue;
      }
      if (tag === 'link' && /rel="canonical"/.test(attrs)) {
        assert.equal(value, 'https://wallet.a-network.net/' + (file === 'index.html' ? '' : file), `${file}: canonical`);
        continue;
      }
      if (/^https?:/.test(value)) {
        assert.ok(value.startsWith('https://'), `${file}: ${value} must be https`);
        assert.ok(HOSTS.has(new URL(value).hostname), `${file}: third-party host in ${value}`);
      } else {
        assert.ok(!value.startsWith('/') && !value.includes('../'), `${file}: ${value} must stay inside wallet/ (it must also work at the subdomain root)`);
      }
      const t = target(value, file);
      if (!t) continue; // another repository or host: not checked here
      assert.ok(t.any ? fs.existsSync(path.join(ROOT, t.file)) : exists(t.file), `${file}: ${value} -> ${t.file} does not exist`);
      if (t.hash && /\.html$/.test(t.file)) assert.ok(read(t.file).includes(`id="${t.hash}"`), `${file}: ${value} has no #${t.hash}`);
      checked += 1;
    }
  }
  assert.ok(checked > 300, `only ${checked} links checked`);
  // The Legal Center links only to documents already published on a-network.net.
  const main = page('legal.html').match(/<main[\s\S]*?<\/main>/)[0];
  const hrefs = [...main.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 8);
  for (const href of hrefs) assert.match(href, /^https:\/\/a-network\.net\/[\w./-]+(?:#[\w-]+)?$/, `legal.html: ${href}`);
  for (const doc of ['privacy.html', 'marketplace-terms.html', 'nft-identity-terms.html', 'nft-payment-policy.html', 'badge-policy.html', 'delete-account.html']) {
    assert.ok(hrefs.includes(`https://a-network.net/${doc}`), `legal.html lacks ${doc}`);
  }
});

test('every page has the same app bar and footer, and the footer reaches every page', () => {
  const part = (html, re) => (html.match(re) || [''])[0].replace(/ aria-current="page"/g, '').replace(/\s*<p class="footer-page-note">[\s\S]*?<\/p>/, '');
  const header = part(page('index.html'), /<header class="appbar">[\s\S]*?<\/header>/);
  const footer = part(page('index.html'), /<footer class="site-footer">[\s\S]*?<\/footer>/);
  assert.ok(header && footer);
  for (const file of PAGES) {
    assert.equal(part(page(file), /<header class="appbar">[\s\S]*?<\/header>/), header, file);
    assert.equal(part(page(file), /<footer class="site-footer">[\s\S]*?<\/footer>/), footer, file);
  }
  for (const file of PAGES.filter((f) => f !== 'index.html')) assert.ok(footer.includes(`href="${file}"`), `footer lacks ${file}`);
  assert.ok(header.includes('href="index.html"'));
});

test('no page has inline event handlers, inline scripts or styles, and each sends a strict CSP', () => {
  const CONNECT = {
    'networks.html': [],
    'download.html': ['https://api.github.com'],
    'status.html': ['https://explorer.a-network.net', 'https://anet-private-mainnet.onrender.com'],
  };
  for (const file of PAGES) {
    const html = page(file);
    assert.doesNotMatch(html, /<[^>]+\son[a-z]+\s*=/i, `${file}: inline on*= handler`);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/i, `${file}: inline script`);
    assert.doesNotMatch(html, /<style\b|\sstyle\s*=|javascript:/i, `${file}: inline style`);
    const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
    assert.ok(csp, `${file}: CSP`);
    const policy = Object.fromEntries(csp[1].split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    assert.deepEqual(policy['default-src'], ["'none'"], file);
    assert.deepEqual(policy['script-src'], ["'self'"], file);
    assert.deepEqual(policy['style-src'], ["'self'"], file);
    assert.deepEqual(policy['object-src'], ["'none'"], file);
    assert.deepEqual(policy['connect-src'], ["'self'", ...(CONNECT[file] || [])], file);
  }
  for (const f of fs.readdirSync(path.join(WALLET, 'assets/js'))) {
    const js = read(`wallet/assets/js/${f}`);
    assert.doesNotMatch(js, /\beval\s*\(|new Function\b|document\.write|innerHTML|insertAdjacentHTML|outerHTML/, `${f}: unsafe DOM or code evaluation`);
    assert.doesNotMatch(js, /https?:\/\/(?!explorer\.a-network\.net|anet-private-mainnet\.onrender\.com|api\.github\.com|github\.com\/A-Network-2026|www\.w3\.org)/, `${f}: third-party address`);
  }
  for (const f of fs.readdirSync(path.join(WALLET, 'assets/css'))) assert.doesNotMatch(read(`wallet/assets/css/${f}`), /@import|url\(\s*["']?https?:/, f);
});

test('every (i) button has its popover', () => {
  for (const file of PAGES) {
    const html = page(file);
    const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    for (const [, id] of html.matchAll(/aria-controls="(tip-[\w-]+)"/g)) {
      if (file === 'networks.html' && id.startsWith('tip-net-')) continue; // built from networks.json by assets/js/networks.js
      assert.ok(ids.has(id), `${file}: #${id}`);
    }
    for (const [, id] of html.matchAll(/<div id="(tip-[\w-]+)" class="tip" role="dialog" aria-labelledby="([^"]+)"/g).map((m) => [m[0], m[1]])) assert.ok(html.includes(`aria-controls="${id}"`), `${file}: unused ${id}`);
  }
});

test('availability labels: unavailable services are never shown as live', () => {
  const css = { approval: 'avail-approval', planned: 'avail-planned', live: 'avail-live' };
  const expected = {
    'buy.html': 'approval', 'sell.html': 'approval', 'anet-pay.html': 'approval', 'virtual-card.html': 'approval',
    'digital-accounts.html': 'approval', 'merchant-services.html': 'approval', 'quantum-security.html': 'planned',
    'download.html': 'live', 'swap.html': 'live', 'send.html': 'live', 'receive.html': 'live', 'portfolio.html': 'live',
    'developers.html': 'live', 'status.html': 'live',
  };
  for (const [file, label] of Object.entries(expected)) {
    const row = page(file).match(/<p class="avail-row">[\s\S]*?<\/p>/);
    assert.ok(row, `${file}: availability label`);
    assert.ok(row[0].includes(`class="avail ${css[label]}"`), `${file} should be ${label}`);
  }
  assert.match(page('index.html'), /Your Keys\. Your Assets\. Your Freedom\./);
  // The labels the brief defines, each with its tip on the home page.
  for (const text of ['Live', 'Built, not live', 'Planned', 'Needs approval']) assert.ok(page('index.html').includes(`>${text}</span>`), text);
});

// Text of an HTML file as the reader sees it: tags removed (inline ones without leaving a gap), entities decoded, white space collapsed.
const text = (html) => html.replace(/<\/?(?:code|strong|em|span|a|b|i)\b[^>]*>/gi, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');

test('the Fees page quotes whitepaper.html word for word, and the Terms sentence is word for word too', () => {
  const whitepaper = text(read('whitepaper.html'));
  const quotes = [...page('fees.html').matchAll(/<blockquote class="quote"><p>([\s\S]*?)<\/p><\/blockquote>/g)].map((m) => text(m[1]).trim());
  assert.ok(quotes.length >= 8);
  for (const q of quotes) assert.ok(whitepaper.includes(q), `not in whitepaper.html: ${q}`);
  assert.ok(text(read('terms.html')).includes('You must be legally permitted to use the service in your jurisdiction.'));
  assert.ok(text(page('countries.html')).includes('You must be legally permitted to use the service in your jurisdiction.'));
  // The fixed numbers the page and the code share.
  assert.match(read('anet-extension/lib/network-fee.js'), /fixed_fee_ants: 25000/);
  assert.match(read('assets/js/dex-onchain.js'), /numerator: 875n/);
  assert.match(read('assets/js/dex-p2p.js'), /const FEE_BPS = 25n/);
  assert.match(read('assets/js/identity-portal.js'), /NFT_PRICES = \['20', '40'\]/);
});

test('every <q> quotation on a page is word for word from a published document', () => {
  const documents = ['whitepaper.html', 'terms.html'].map((f) => text(read(f)));
  let count = 0;
  for (const file of PAGES) {
    for (const [, inner] of page(file).matchAll(/<q>([\s\S]*?)<\/q>/g)) {
      count += 1;
      const quoted = text(inner).trim();
      assert.ok(documents.some((d) => d.includes(quoted)), `${file}: not in a published document: ${quoted}`);
    }
  }
  assert.ok(count >= 2, 'send.html and countries.html quote the whitepaper and the Terms');
});

test('the Status page reads exactly the two public endpoints and shows Data unavailable otherwise', () => {
  const js = read('wallet/assets/js/status.js');
  assert.ok(js.includes("'https://explorer.a-network.net/health'") && js.includes("'https://anet-private-mainnet.onrender.com/node/status'"));
  assert.ok(js.includes("'Data unavailable'"));
  assert.doesNotMatch(js, /method\s*:\s*['"](?!GET)/i);
});
