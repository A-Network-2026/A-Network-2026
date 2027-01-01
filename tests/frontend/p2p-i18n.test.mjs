// anet-extension/lib/p2p-i18n.js and its language files — the P2P market in the user's language, on the DEX page's P2P
// tab and in the wallet app's P2P screens: every language has every key, the same placeholders and numbers, keeps token
// symbols, names and addresses as they are, writes Arabic and Urdu right to left with those left to right, shows the
// English original under each safety message, and every user-visible English string of the P2P code is in the catalog.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { read, ROOT } from './harness.mjs';

const ctx = { console, URL };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('anet-extension/lib/p2p-i18n.js'), ctx, { filename: 'p2p-i18n.js' });
const I = ctx.AnetP2PI18n;
const LANGS = I.LANGS.map((l) => l.code).filter((c) => c !== 'en');
const file = (code) => `anet-extension/lib/p2p-i18n-${code}.js`;
for (const code of LANGS) {
  if (fs.existsSync(`${ROOT}/${file(code)}`)) vm.runInContext(read(file(code)), ctx, { filename: file(code) });
}
const EN = I.EN;
const KEYS = Object.keys(EN);

const plain = (v) => JSON.parse(JSON.stringify(v));
const numbers = (s) => String(s).match(/\d+(?:[.,]\d+)*/g) || [];
const tags = (s) => (String(s).match(/<[^>]+>/g) || []).sort();
const countOf = (s, part) => String(s).split(part).length - 1;
// Kept as they are in every language, where the English has them: symbols, names, contracts, addresses, hosts.
const PROTECTED = [
  'ANET (L1)', 'wANET (BNB Chain)', 'wANET', 'USDT', 'USDC', 'ANET', 'ANTS', 'BNB Chain', 'BNB', 'ANET Core Wallet', 'AnetAtomicSwap',
  'A Network', 'Layer 1', 'P2P', 'DEX', 'AIP-2', 'AIP-5', 'PancakeSwap', 'BscScan', 'ANET/WBNB', 'api.a-network.net/p2p', 'api.a-network.net',
  'explorer.a-network.net', '0x674b…63a5', 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52', 'Chrome Web Store', 'Connect BNB / ETH',
  'Member Portal', 'EVM Reserve Treasury',
];
// Digits other than 0-9 (Arabic-Indic, Devanagari, Bengali, Thai): numbers are never translated.
const NATIVE_DIGITS = /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59\uFF10-\uFF19]/;

test('the English catalog: unique texts, safety keys that exist, every approval message shown with its English original', () => {
  assert.ok(KEYS.length > 350, `${KEYS.length} keys`);
  assert.equal(new Set(Object.values(EN)).size, KEYS.length, 'each English text once');
  for (const key of I.SAFE) assert.ok(key in EN, key);
  // Anything that tells the user to approve (or not), but the names of the Approve button and step.
  for (const [key, en] of Object.entries(EN)) {
    if (/approv/i.test(en) && !['approve', 'cApproveTitle'].includes(key)) assert.ok(I.SAFE.includes(key), `${key} is a safety message`);
  }
  assert.deepEqual(plain(I.LANGS.map((l) => l.code)), ['en', 'fil', 'hi', 'ur', 'bn', 'id', 'ms', 'vi', 'th', 'zh-Hans', 'ko', 'ja', 'ar', 'tr', 'ru', 'es', 'pt', 'fr', 'sw', 'pcm']);
  assert.deepEqual(plain(I.LANGS.filter((l) => l.dir === 'rtl').map((l) => l.code)), ['ur', 'ar']);
});

for (const code of LANGS) {
  test(`${code}: every key, the same placeholders, numbers, symbols, names and markup as English`, () => {
    assert.ok(fs.existsSync(`${ROOT}/${file(code)}`), `${file(code)} exists`);
    const words = I.words(code);
    assert.ok(words, `${code} registered`);
    assert.deepEqual(Object.keys(words).sort(), [...KEYS].sort(), 'the same keys as English');
    for (const key of KEYS) {
      const en = EN[key];
      const t = words[key];
      assert.equal(typeof t, 'string', key);
      assert.ok(t.trim(), `${key} is not empty`);
      assert.deepEqual(I.placeholders(t), I.placeholders(en), `${key}: placeholders`);
      for (const n of new Set(numbers(en))) assert.ok(countOf(numbers(t).join(' '), n) >= 0 && numbers(t).filter((x) => x === n).length >= numbers(en).filter((x) => x === n).length, `${key}: keeps ${n}`);
      assert.ok(!NATIVE_DIGITS.test(t), `${key}: digits 0-9 only`);
      for (const p of PROTECTED) if (en.includes(p)) assert.ok(t.includes(p), `${key}: keeps "${p}"`);
      assert.deepEqual(tags(t), tags(en), `${key}: the same markup`);
      assert.ok(!/&[a-z#][a-z0-9]*;/i.test(t), `${key}: no entities`);
    }
    const rtl = I.dirOf(code) === 'rtl';
    assert.ok(words.back.startsWith(rtl ? '→' : '←'), 'Back points the way the language reads');
  });
}

test('right to left: Arabic and Urdu isolate amounts, addresses and symbols; the others are left to right and untouched', () => {
  for (const code of LANGS) {
    const tr = I.translator(code);
    assert.equal(tr.dir, ['ar', 'ur'].includes(code) ? 'rtl' : 'ltr', code);
    assert.equal(tr.lang, code);
  }
  for (const code of ['ar', 'ur']) {
    const tr = I.translator(code);
    const text = tr.text('Your offer: {amount} ANET (L1) left', { amount: '1,234.5' });
    // The amount and its symbol, one left-to-right piece that does not break (U+2066 … U+2069, no-break spaces).
    assert.ok(text.includes('\u20661,234.5\u00A0ANET\u00A0(L1)\u2069'), JSON.stringify(text));
    const html = tr.html('Buy from {seller}', { seller: 'ANET0F4B…CA44' });
    assert.match(html, /<bdi dir="ltr">ANET0F4B…CA44<\/bdi>/);
    // The fee address sits whole inside one left-to-right isolate (with its neighbouring Latin words, if any).
    assert.match(tr.staticHtml('tipSell8'), /<bdi dir="ltr">[^<]*ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52[^<]*<\/bdi>/);
  }
  const fil = I.translator('fil');
  assert.equal(fil.text('Buy from {seller}', { seller: 'ANET0F4B…CA44' }), I.words('fil').buyFrom.replace('{seller}', 'ANET0F4B…CA44'));
  assert.ok(!/[\u2066-\u2069]/.test(fil.text('Your offer: {amount} ANET (L1) left', { amount: '5' })), 'no isolates left to right');
});

test('messages already in English are found by their template, nested errors and unlock dates included; unknown ones stay English', () => {
  const ru = I.translator('ru');
  const w = I.words('ru');
  assert.equal(ru.text('Refund from block 60,100'), w.rcRefundBlock.replace('{block}', '60,100'), 'the longer template wins');
  assert.equal(ru.text('Switch ANET Core Wallet to ANET0F4B…CA44, then try again.'), w.errSwitchWallet.replace('{wallet}', 'ANET0F4B…CA44'));
  assert.equal(ru.text('ANET (L1) locked. The ANET Core Wallet fee was not sent: P2P is busy. Try again in a minute.'),
    w.feeNotSentWeb.replace('{error}', w.errBusy));
  assert.equal(ru.text('The quote\'s buyer wallet does not match the offer. Nothing was sent.'), w.errQuoteField.replace('{field}', w.fBuyerWallet));
  assert.equal(ru.text('This ANET (L1) is still vesting and keeps its unlock dates: 1.5 on 2027-03-01, 2 on 2027-04-01. Claim it?'),
    w.cfVestingClaim.replace('{dates}', `${w.unlockWeb.replace('{amount}', '1.5').replace('{date}', '2027-03-01')}, ${w.unlockWeb.replace('{amount}', '2').replace('{date}', '2027-04-01')}`));
  assert.equal(ru.text('User rejected the request.'), 'User rejected the request.');
  assert.equal(I.translator('en').text('Buy from {seller}', { seller: 'X' }), 'Buy from X');
});

test('safety messages: the translation with the English original under it (13px, the .p2p-en line); English once in English', () => {
  for (const code of LANGS) {
    const tr = I.translator(code);
    for (const key of I.SAFE) {
      const html = tr.staticHtml(key);
      assert.ok(html.includes('<span class="p2p-en" lang="en" dir="ltr">'), `${code} ${key}`);
      assert.ok(html.includes(EN[key].includes('<') ? EN[key] : EN[key].replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')), `${code} ${key}: English`);
    }
    const p = tr.parts('This trade pays another address. Do not approve it.');
    assert.deepEqual([p.safe, p.english], [true, 'This trade pays another address. Do not approve it.'], code);
    assert.notEqual(p.text, p.english, `${code}: translated`);
  }
  const en = I.translator('en');
  assert.equal(en.html('This trade pays another address. Do not approve it.'), 'This trade pays another address. Do not approve it.');
  assert.equal(en.parts('This trade pays another address. Do not approve it.').safe, false);
  for (const css of [read('assets/css/dex.css'), read('anet-extension/popup.css')]) assert.match(css, /\.p2p-en \{[^}]*font-size: 13px/);
});

test('the language: the saved choice, else the device\'s first offered language, else English', () => {
  assert.equal(I.detect(['ru-RU', 'en']), 'ru');
  assert.equal(I.detect(['de-DE', 'fil-PH']), 'fil', 'the first offered one');
  assert.equal(I.detect(['en-US', 'ar']), 'en');
  assert.equal(I.detect(['tl']), 'fil');
  assert.equal(I.detect(['zh-CN']), 'zh-Hans');
  assert.equal(I.detect(['zh-TW']), 'en', 'Traditional Chinese is not offered');
  assert.equal(I.detect(['pt-BR']), 'pt');
  assert.equal(I.detect(['pcm-NG']), 'pcm');
  assert.equal(I.detect(['de-DE']), 'en');
  assert.equal(I.detect([]), 'en');
  assert.equal(I.pick('ur', ['ru']), 'ur');
  assert.equal(I.pick('xx', ['ru']), 'ru', 'an unknown saved value is ignored');
  assert.equal(I.KEY, 'anet:p2p:lang');
});

test('apply(): fixed words and attributes of a page translated in place', () => {
  const el = (attrs, html = '') => ({ attrs: { ...attrs }, innerHTML: html, getAttribute(k) { return this.attrs[k] ?? null; }, setAttribute(k, v) { this.attrs[k] = v; } });
  const items = { k: [el({ 'data-p2p-k': 'tipSell7' })], t: [el({ 'data-p2p-t': 'Buy' })], aria: [el({ 'data-p2p-aria': 'About P2P' })], title: [el({ 'data-p2p-title': 'Refresh' })] };
  const scope = { querySelectorAll: (sel) => ({ '[data-p2p-k]': items.k, '[data-p2p-t]': items.t, '[data-p2p-aria]': items.aria, '[data-p2p-title]': items.title }[sel]) };
  const tr = I.translator('es');
  I.apply(scope, tr);
  const w = I.words('es');
  assert.ok(items.k[0].innerHTML.startsWith(w.tipSell7) && items.k[0].innerHTML.includes('class="p2p-en"'));
  assert.equal(items.t[0].innerHTML, w.buy);
  assert.equal(items.aria[0].attrs['aria-label'], w.aboutP2p);
  assert.equal(items.title[0].attrs.title, w.refresh);
  const box = el({});
  I.setLang(box, I.translator('ar'));
  assert.deepEqual([box.attrs.lang, box.attrs.dir], ['ar', 'rtl']);
});

/* ── Every user-visible English string of the P2P code and pages is in the catalog ── */

const EN_TEXTS = new Set(Object.values(EN));
// A template's shape: its placeholders as {}, values side by side (an amount and its symbol) as one.
const shape = (s) => String(s).replace(/\{[a-zA-Z][a-zA-Z0-9]*\}/g, '{}').replace(/\{\}(?: \{\})+/g, '{}');
const SHAPES = new Set(Object.values(EN).map(shape));
const unquote = (q) => q.slice(1, -1).replace(/\\'/g, '\'').replace(/\\n/g, '\n');
const fromTemplate = (t) => t.slice(1, -1).replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '{}');
// The first argument of each call to `name(`: the source text up to its top-level comma or closing bracket.
function firstArgs(src, name) {
  const out = [];
  const re = new RegExp(`(?<![\\w.$])${name}\\(`, 'g');
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 0;
    let i = m.index + m[0].length;
    const start = i;
    for (let quote = null; i < src.length; i++) {
      const c = src[i];
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
      if (c === '\'' || c === '`' || c === '"') quote = c;
      else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) { if (depth === 0) break; depth--; } else if (c === ',' && depth === 0) break;
    }
    out.push(src.slice(start, i));
  }
  return out;
}
// UI words in an argument: quoted sentences and labels (not ids, classes or codes), and template literals.
function texts(arg) {
  const found = [];
  for (const q of arg.match(/'(?:[^'\\]|\\.)*'/g) || []) {
    const s = unquote(q);
    if (/\s/.test(s) || /^[A-Z][a-z]+$/.test(s) || /^…$/.test(s) || s.endsWith('…')) found.push(s);
  }
  for (const t of arg.match(/`(?:[^`\\]|\\.)*`/g) || []) found.push(fromTemplate(t));
  return found;
}
function assertInCatalog(src, calls, where) {
  let checked = 0;
  for (const name of calls) {
    for (const arg of firstArgs(src, name)) {
      for (const s of texts(arg)) {
        if (s === '' || s === '…' || s === '—') continue;
        checked++;
        assert.ok(EN_TEXTS.has(s) || SHAPES.has(shape(s)), `${where}: ${name}(${JSON.stringify(s)}) is in the catalog`);
      }
    }
  }
  return checked;
}

test('the DEX page\'s P2P code asks for catalog words only', () => {
  const src = read('assets/js/dex-p2p.js');
  const page = src.slice(src.indexOf('/* ── Page ── */'));
  const n = assertInCatalog(page, ['T', 'H', 'HM', 'fixed', 'setStatus', 'notify', 'ask', 'Error'], 'dex-p2p.js');
  // The second argument of tip(): its label.
  for (const m of page.matchAll(/tip\('tip-[\w-]+', '([^']+)'\)/g)) assert.ok(EN_TEXTS.has(m[1]), `tip label ${m[1]}`);
  // Status lines: setStatus(id, text) — its second argument.
  for (const m of page.matchAll(/setStatus\('[\w-]+', ('(?:[^'\\]|\\.)+'|`[^`]+`)/g)) {
    const s = m[1].startsWith('`') ? fromTemplate(m[1]) : unquote(m[1]);
    assert.ok(EN_TEXTS.has(s) || SHAPES.has(shape(s)), `setStatus ${s}`);
  }
  // The rules' words (the page shows them through H/T): API errors, trade states, next steps, thrown errors.
  for (const m of src.matchAll(/(?:throw new Error|new Error)\((`[^`]+`|'(?:[^'\\]|\\.)+')/g)) {
    const s = m[1].startsWith('`') ? fromTemplate(m[1]) : unquote(m[1]);
    if (s === '{}' || /^[a-z]+$/.test(s)) continue; // a message passed on, or an internal reason
    assert.ok(EN_TEXTS.has(s) || SHAPES.has(shape(s)), `Error: ${s}`);
  }
  const rules = src.slice(src.indexOf('const API_ERRORS'), src.indexOf('function plainError'));
  for (const m of rules.matchAll(/: '((?:[^'\\]|\\.)+)'/g)) assert.ok(EN_TEXTS.has(unquote(`'${m[1]}'`)), `API error ${m[1]}`);
  const status = src.slice(src.indexOf('const STATUS = {'), src.indexOf('/** What `t` needs from you now'));
  for (const m of status.matchAll(/\['([^']+)', '/g)) assert.ok(EN_TEXTS.has(m[1]), `state ${m[1]}`);
  const steps = src.slice(src.indexOf('function nextStep(t)'), src.indexOf('function renderTrades()'));
  for (const s of texts(steps)) if (!/^(?:backup|claim|refund|accept|collect)$/.test(s)) assert.ok(EN_TEXTS.has(s) || SHAPES.has(shape(s)), `next step ${s}`);
  assert.ok(n > 60, `${n} strings checked`);
});

test('the wallet app\'s P2P code and rules ask for catalog words only', () => {
  const src = read('anet-extension/p2p.js');
  const n = assertInCatalog(src, ['T', 'put', 'say', 'finish', 'line', 'fail', 'Error'], 'p2p.js');
  for (const m of src.matchAll(/empty\(list, '([^']+)'\)/g)) assert.ok(EN_TEXTS.has(m[1]), `empty ${m[1]}`);
  for (const m of src.matchAll(/\{ text: '([^']+)' \}/g)) assert.ok(EN_TEXTS.has(m[1]), `step ${m[1]}`);
  // The confirm screen: note, warning, button and row names.
  for (const arg of firstArgs(src, 'confirmStep')) {
    for (const m of arg.matchAll(/(?:note|warn|button): (?:[^'`\n]*\? )?('(?:[^'\\]|\\.)+'|`(?:[^`\\]|\\.)+`)/g)) {
      const s = m[1].startsWith('`') ? fromTemplate(m[1]) : unquote(m[1]);
      for (const part of s.split('{}').length > 1 && s.startsWith('{}') ? [s.replace(/^\{\}/, '')] : [s]) {
        assert.ok(EN_TEXTS.has(part) || SHAPES.has(shape(part)) || EN_TEXTS.has(`Step 2 of 2. ${part}`), `confirm ${part}`);
      }
    }
    for (const m of arg.matchAll(/\['([^']+)', /g)) assert.ok(EN_TEXTS.has(m[1]) || ['BNB Chain'].includes(m[1]), `row ${m[1]}`);
  }
  const api = src.slice(src.indexOf('const API_ERRORS'), src.indexOf('function plainError'));
  for (const m of api.matchAll(/: '((?:[^'\\]|\\.)+)'/g)) assert.ok(EN_TEXTS.has(unquote(`'${m[1]}'`)), `API error ${m[1]}`);
  assert.ok(n > 60, `${n} strings checked`);

  const lib = read('anet-extension/lib/p2p.js');
  // A step with a date (`at`) is shown as "<text> {date}".
  for (const m of lib.matchAll(/text: '((?:[^'\\]|\\.)+)'/g)) assert.ok(EN_TEXTS.has(unquote(`'${m[1]}'`)) || EN_TEXTS.has(`${m[1]} {date}`), `lib step ${m[1]}`);
  for (const m of lib.matchAll(/button: '([^']+)'/g)) assert.ok(EN_TEXTS.has(m[1]), `lib button ${m[1]}`);
  for (const m of lib.matchAll(/\['([^']+)', '(?:amber|green|red|)'\]/g)) assert.ok(EN_TEXTS.has(m[1]), `lib state ${m[1]}`);
  for (const m of lib.matchAll(/new Error\((`[^`]+`|'(?:[^'\\]|\\.)+')/g)) {
    const s = m[1].startsWith('`') ? fromTemplate(m[1]) : unquote(m[1]);
    assert.ok(EN_TEXTS.has(s) || SHAPES.has(shape(s)), `lib Error ${s}`);
  }
  assert.ok(EN_TEXTS.has(`Refund from {date}`) && EN_TEXTS.has('Refund from {date}.'), 'steps that end with a date');
});

test('dex.html and popup.html: each translated element holds its catalog English', () => {
  const decode = (s) => s.replace(/&amp;/g, '&');
  for (const [page, min] of [['dex.html', 50], ['anet-extension/popup.html', 30]]) {
    const html = read(page);
    let n = 0;
    for (const m of html.matchAll(/<(\w+)[^>]*\sdata-p2p-k="(\w+)"[^>]*>([\s\S]*?)<\/\1>/g)) {
      n++;
      assert.equal(decode(m[3]), EN[m[2]], `${page} ${m[2]}`);
    }
    for (const m of html.matchAll(/\sdata-p2p-(?:t|aria|title)="([^"]+)"/g)) { n++; assert.ok(EN_TEXTS.has(decode(m[1])), `${page}: ${m[1]}`); }
    assert.ok(n >= min, `${page}: ${n}`);
  }
  // The wallet loads the dictionary and every language before its P2P screen; the DEX page loads the dictionary.
  const popup = read('anet-extension/popup.html');
  const order = [...popup.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.ok(order.indexOf('lib/p2p-i18n.js') > -1 && order.indexOf('lib/p2p-i18n.js') < order.indexOf('p2p.js'));
  for (const code of LANGS) {
    const at = order.indexOf(`lib/p2p-i18n-${code}.js`);
    assert.ok(at > order.indexOf('lib/p2p-i18n.js') && at < order.indexOf('p2p.js'), code);
  }
  const dex = read('dex.html');
  const at = (src) => dex.indexOf(`<script src="${src}`);
  assert.ok(at('anet-extension/lib/p2p-i18n.js') > -1 && at('anet-extension/lib/p2p-i18n.js') < at('assets/js/dex-p2p.js'));
  assert.ok(!dex.includes('class="p2p-lang"'), 'the picker replaces the Chrome-translate row');
  assert.match(dex, /<div id="tip-lang" class="tip"[\s\S]*?Translate\./, 'its tip stays, for languages not listed');
});
