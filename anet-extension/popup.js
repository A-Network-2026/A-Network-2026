/**
 * ANET Core Wallet — popup logic
 * ANET L1 (mainnet, or the testnet once test networks are shown) reuses window.AnetWallet (same key derivation +
 * signing the L1 verifies) and signs ANRC-20 transfers and pool swaps itself (lib/anet-l1.js); the EVM networks
 * (lib/evm-core.js CHAINS: BNB Smart Chain, Ethereum, Base and more) use the keyring's EVM account (lib/keyring.js)
 * through A Network's RPC relay. Swap on BNB Smart Chain goes through A Network's fee router (lib/swap.js), on the
 * networks KyberSwap serves through its router (lib/kyber.js). The keys stay encrypted in this extension's storage
 * and are only decrypted in memory here to sign; they are never sent anywhere.
 */
'use strict';

// The Layer 1 network shown last (lib/anet-l1.js: mainnet, or the testnet once test networks are shown). Each is
// pinned to its own chain id: the chain id the node reports is checked against it, never adopted.
let API_BASE = AnetL1.NETWORKS.anet.api;
let CHAIN_ID = AnetL1.NETWORKS.anet.chainId;
let SCAN = AnetL1.NETWORKS.anet.scan; // AnetScan, on the testnet for the testnet
const ANTS_PER_ANET = 100000000;
const DEFAULT_ASSET_DECIMALS = 8;
let backupKeyHex = ''; // the secret on the backup screen (recovery phrase or private key)
let tokenMetaCache = null;
let FEE_INFO = null; // GET /network/fee; null → legacy rules
let net = 'anet'; // the popup's network: 'anet' | 'anet-test' (Layer 1) | an EVM chain id of lib/evm-core.js CHAINS ('56', '1', '8453', …)
let showTestnets = false; // Settings → Show test networks
let hideZero = false; // Settings → Hide tokens without balance
let sendPlan = null; // what the send confirm screen signs
let userTokens = {}; // imported tokens per chain (lib/user-tokens.js), from chrome.storage.local
let l1Assets = {}; // ANRC-20 balances of the shown Layer 1 account (GET /accounts/:address asset_balances)
let l1Pools = null; // GET /dex/pools of the shown Layer 1 network

const $ = (id) => document.getElementById(id);
const W = () => window.AnetWallet;
const K = () => window.AnetKeyring;
const EVM = () => window.AnetEvmCore;
const KY = () => window.AnetKyber;
const isChainId = (v) => !!EVM() && /^\d+$/.test(String(v)) && Object.prototype.hasOwnProperty.call(EVM().CHAINS, String(v));
const isEvm = () => isChainId(net);
const isTestnet = () => net === 'anet-test';
const testNetwork = () => isTestnet() || (isEvm() && evmChain().testnet); // ANET Testnet or an EVM test network
const l1Name = () => (AnetL1.NETWORKS[net] || AnetL1.NETWORKS.anet).name;
const scan = (path) => `${SCAN}#/${path}`;
const evmChain = () => EVM().CHAINS[Number(net)];
// The chain's tokens: the wallet's own, then the ones the user imported.
const chainTokens = (chain) => [...chain.tokens, ...AnetUserTokens.list(userTokens, chain.id)];
const TIP_PHRASE = "From your recovery phrase, path m/44'/60'/0'/0/0: the same phrase shows this address in other wallets. One address for every EVM network.";
const TIP_KEY = 'This wallet has no recovery phrase, so this address uses the same private key as your ANET address: importing that key in another wallet shows it. One address for every EVM network.';
const TIP_DERIVED = (i) => `From your recovery phrase, path m/44'/60'/0'/0/${i}: other wallets show this address for the same path, and the same key signs on ANET Layer 1. One address for every EVM network.`;

/* ── helpers ─────────────────────────────────────────────────────── */
function toast(msg, type = '') {
  const t = $('toast');
  t.textContent = msg; t.className = 'toast ' + type; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3200);
}
let currentView = '';
function show(viewId) {
  currentView = viewId;
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== viewId; });
  $('lock-btn').hidden = !(W() && W().isUnlocked()) || viewId === 'view-backup';
  $('menu-btn').hidden = $('lock-btn').hidden;
  $('acct-btn').hidden = $('lock-btn').hidden; // the open account replaces the title while unlocked
  $('hdr-title').hidden = !$('acct-btn').hidden;
  if (!$('acct-btn').hidden) renderAccountBadge();
}
function shortAddr(a) { return a ? a.slice(0, 8) + '…' + a.slice(-6) : ''; }
const tiny = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
function toggleTip(id, open) {
  $(id).hidden = !open;
  document.querySelectorAll(`[data-tip="${id}"]`).forEach((b) => b.setAttribute('aria-expanded', String(open)));
}
function fmt(n, dp = 4) {
  if (n == null || !isFinite(n)) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: dp });
}

// '' while the node is on the pinned chain, else why nothing may be signed. An unreachable node is not a mismatch.
async function chainError() {
  try {
    const res = await fetch(`${API_BASE}/sync/head`);
    const data = await res.json();
    if (data && data.chain_id && String(data.chain_id) !== CHAIN_ID) {
      return `The node reports chain "${String(data.chain_id).slice(0, 60)}", but this wallet only signs for ${CHAIN_ID}. Nothing was signed.`;
    }
  } catch (_) {}
  return '';
}

/* ── routing ─────────────────────────────────────────────────────── */
async function route() {
  const w = W();
  if (!w) { toast('Wallet module failed to load', 'err'); return; }
  if (!w.isUnlocked() && K()) { try { await K().resume(); } catch (_) {} } // unlocked elsewhere, before auto-lock
  if (w.isUnlocked()) { openDashboard(); return; }
  if (w.hasVault()) {
    $('unlock-addr').textContent = K() ? K().activeAddress() : w.vaultAddress();
    show('view-unlock');
    offerBioUnlock();
    return;
  }
  show('view-onboarding');
}

// A phrase with capital letters or extra spaces opens a different wallet than its standard form: the user picks one.
function choosePhraseForm(secret) {
  const standard = W().standardPhrase(secret);
  if (!standard) return secret;
  const useStandard = window.confirm(
    'Your phrase has capital letters or extra spaces, and each version opens a different wallet.\n\n' +
    `OK: standard form (lowercase, single spaces)\n${W().previewAddress(standard)}\n\n` +
    `Cancel: exactly as typed\n${W().previewAddress(secret)}\n\n` +
    'Phrases the A Network app creates today use the standard form.');
  return useStandard ? standard : secret;
}

// The check under an import box ('import' or 'account-import'): a private key or a valid BIP-39 phrase passes. Any
// other text passes only when ticked as an older A Network app phrase, and then shows the ANET address it opens.
function secretCheck(prefix) {
  const box = $(`${prefix}-secret`), legacy = $(`${prefix}-legacy`), line = $(`${prefix}-check`);
  const r = K().inspectSecret(box.value);
  $(`${prefix}-legacy-row`).hidden = r.kind !== 'invalid';
  if (r.kind !== 'invalid') legacy.checked = false;
  const ok = r.kind === 'key' || r.kind === 'phrase' || (r.kind === 'invalid' && legacy.checked);
  let text = '';
  if (r.kind === 'key') text = 'Private key';
  else if (r.kind === 'phrase') text = `Valid recovery phrase · ${r.words} words`;
  else if (r.kind === 'invalid' && legacy.checked) {
    try { text = `Opens ${W().previewAddress(box.value.trim())}`; } catch (_) { text = r.problem; }
  } else if (r.kind === 'invalid') text = r.problem;
  line.className = `fine ${ok ? 'ok' : r.kind === 'invalid' ? 'err' : ''}`;
  line.textContent = text;
  return ok;
}

/* ── onboarding: welcome → password → recovery phrase → confirm 3 words → ready (or import) ── */
let backupFresh = false; // a new wallet's phrase must be confirmed before the wallet opens
let quiz = null; // { words, blanks: [3 positions], filled: [] }

function initOnboarding() {
  $('start-create').addEventListener('click', () => show('view-create'));
  $('start-import').addEventListener('click', () => show('view-import'));
  $('create-back').addEventListener('click', () => show('view-onboarding'));
  $('import-back').addEventListener('click', () => show('view-onboarding'));
  document.querySelectorAll('[data-eye]').forEach((b) => b.addEventListener('click', () => {
    const input = $(b.dataset.eye), shown = input.type === 'text';
    input.type = shown ? 'password' : 'text';
    b.setAttribute('aria-label', shown ? 'Show password' : 'Hide password');
  }));
  // Each button waits for a long enough password, typed twice, and the acknowledgment that nobody can reset it.
  const gate = (ids, btn, extra = () => true, watch = []) => {
    const check = () => { const ok = extra(); $(btn).disabled = !($(ids[0]).value.length >= 8 && $(ids[0]).value === $(ids[1]).value && $(ids[2]).checked && ok); };
    [...ids, ...watch].forEach((id) => ['input', 'change'].forEach((t) => $(id).addEventListener(t, check)));
  };
  gate(['create-pw', 'create-pw2', 'create-ack'], 'create-btn');
  gate(['import-pw', 'import-pw2', 'import-ack'], 'import-btn', () => secretCheck('import'), ['import-secret', 'import-legacy']);

  // A new wallet is a 12-word BIP-39 phrase: ANET from the phrase as in the A Network app, EVM from m/44'/60'/0'/0/0.
  $('create-btn').addEventListener('click', async () => {
    const pw = $('create-pw').value;
    if (pw.length < 8 || pw !== $('create-pw2').value) return toast('The passwords do not match', 'err');
    const btn = $('create-btn'); btn.disabled = true;
    try {
      const phrase = await K().create(pw);
      ['create-pw', 'create-pw2'].forEach((id) => { $(id).value = ''; });
      $('create-ack').checked = false;
      showBackup('phrase', phrase, true);
    } catch (e) { toast(e.message || 'Create failed', 'err'); btn.disabled = false; }
  });

  $('import-btn').addEventListener('click', async () => {
    let secret = $('import-secret').value.trim();
    const pw = $('import-pw').value;
    if (!secret) return toast('Enter your recovery phrase or key', 'err');
    if (!secretCheck('import')) return toast(K().inspectSecret(secret).problem, 'err');
    if (pw.length < 8 || pw !== $('import-pw2').value) return toast('The passwords do not match', 'err');
    try {
      secret = choosePhraseForm(secret);
      await K().importSecret(secret, pw, { legacy: $('import-legacy').checked });
      ['import-secret', 'import-pw', 'import-pw2'].forEach((id) => { $(id).value = ''; });
      $('import-ack').checked = false;
      $('import-legacy').checked = false;
      secretCheck('import');
      toast('Wallet imported', 'ok');
      openDashboard();
    } catch (e) { toast(e.message || 'Import failed', 'err'); }
  });

  $('backup-reveal').addEventListener('click', () => {
    $('backup-key').classList.remove('blurred');
    $('backup-reveal').hidden = true;
    $('copy-key-btn').disabled = false;
    $('backup-done-btn').disabled = false;
  });
  $('copy-key-btn').addEventListener('click', () => { navigator.clipboard.writeText(backupKeyHex); toast('Copied. Clear your clipboard after saving it.', 'ok'); });
  $('backup-done-btn').addEventListener('click', () => {
    if (backupFresh) { startQuiz(); return; }
    endBackup();
    openDashboard();
  });
  $('confirm-back').addEventListener('click', () => show('view-backup'));
  $('quiz-btn').addEventListener('click', () => { endBackup(); show('view-ready'); });
  $('ready-btn').addEventListener('click', openDashboard);
  document.querySelectorAll('[data-tip]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    toggleTip(b.dataset.tip, $(b.dataset.tip).hidden);
  }));
}

function endBackup() {
  backupKeyHex = ''; backupFresh = false; quiz = null;
  $('backup-key').textContent = '';
  $('quiz-grid').textContent = '';
}

// The backup screen: a phrase as numbered words, a key as text, hidden until Reveal. A new wallet goes on to the check.
function showBackup(kind, secret, fresh, account) {
  backupKeyHex = secret;
  backupFresh = !!fresh && kind === 'phrase';
  $('backup-title').textContent = kind === 'phrase' ? 'Save your recovery phrase' : 'Your private key';
  $('backup-text').textContent = kind === 'phrase'
    ? 'Write the 12 words down in order and keep them offline. Anyone with them controls your funds.'
    : account ? "This account's private key. Keep it offline: anyone with it controls this account's funds."
      : 'This wallet has no recovery phrase. Keep this key offline: anyone with it controls your funds.';
  const box = $('backup-key');
  box.textContent = '';
  box.className = kind === 'phrase' ? 'key-box words blurred' : 'key-box blurred';
  if (kind === 'phrase') {
    String(secret).split(/\s+/).forEach((w, i) => {
      const cell = document.createElement('span');
      const n = document.createElement('b'); n.textContent = String(i + 1);
      cell.append(n, document.createTextNode(w));
      box.appendChild(cell);
    });
  } else box.textContent = secret;
  $('backup-reveal').hidden = false;
  $('copy-key-btn').disabled = true;
  $('backup-done-btn').disabled = true;
  $('backup-done-btn').textContent = backupFresh ? 'Continue' : 'Done';
  show('view-backup');
}

// Three random words of the new phrase are left blank; the user taps them in order.
function startQuiz() {
  const words = String(backupKeyHex).split(/\s+/);
  const blanks = new Set();
  const r = new Uint32Array(1);
  while (blanks.size < 3) { crypto.getRandomValues(r); blanks.add(r[0] % words.length); }
  quiz = { words, blanks: [...blanks].sort((a, b) => a - b), filled: [] };
  renderQuiz();
  show('view-confirm');
}

function renderQuiz() {
  const grid = $('quiz-grid');
  grid.textContent = '';
  quiz.words.forEach((w, i) => {
    const k = quiz.blanks.indexOf(i);
    const cell = document.createElement('span');
    const n = document.createElement('b'); n.textContent = String(i + 1);
    cell.append(n, document.createTextNode(k < 0 ? w : (quiz.filled[k] || '')));
    if (k >= 0) cell.className = quiz.filled[k] ? 'blank filled' : k === quiz.filled.length ? 'blank next' : 'blank';
    grid.appendChild(cell);
  });
  const choices = $('quiz-choices');
  choices.textContent = '';
  const used = quiz.filled.slice();
  quiz.blanks.map((i) => quiz.words[i]).sort().forEach((w) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = w;
    const at = used.indexOf(w);
    if (at >= 0) { used.splice(at, 1); b.disabled = true; }
    b.addEventListener('click', () => {
      const want = quiz.words[quiz.blanks[quiz.filled.length]];
      if (w !== want) { toast(`That is not word ${quiz.blanks[quiz.filled.length] + 1}. Check your written phrase.`, 'err'); return; }
      quiz.filled.push(w);
      renderQuiz();
    });
    choices.appendChild(b);
  });
  $('quiz-btn').disabled = quiz.filled.length < quiz.blanks.length;
}

/* ── unlock ──────────────────────────────────────────────────────── */
function initUnlock() {
  const doUnlock = async () => {
    const btn = $('unlock-btn'); btn.disabled = true;
    try {
      await K().unlock($('unlock-pw').value);
      $('unlock-pw').value = '';
      openDashboard();
    } catch (e) { toast('Wrong password', 'err'); } finally { btn.disabled = false; }
  };
  $('unlock-btn').addEventListener('click', doUnlock);
  $('unlock-pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') doUnlock(); });
  $('unlock-bio').addEventListener('click', unlockWithBio);
  $('forget-btn').addEventListener('click', async () => {
    if (!confirm('Remove this wallet from this browser? Make sure you have your recovery phrase or key backed up.')) return;
    if (APP()) await APP().bio('disable').catch(() => {});
    await K().forget(); route();
  });
}

/* ── biometric unlock: the Android and iOS app only (anet-wallet-app/lib/biometric_unlock.dart). The app keeps the
   password behind the phone's fingerprint, face or PIN check and hands it back only after that check. ── */
const APP = () => window.AnetApp || null;
let bioAsked = false; // asked once each time the wallet locks
async function bioOn() {
  try { return !!(APP() && (await APP().bio('status')).enabled); } catch (_) { return false; }
}
async function offerBioUnlock() {
  const on = await bioOn();
  $('unlock-bio').hidden = !on;
  if (on && !bioAsked) { bioAsked = true; await unlockWithBio(); }
}
async function unlockWithBio() {
  let pw = null;
  try { pw = await APP().bio('unlock'); } catch (_) {}
  if (!pw) return; // cancelled or not recognized: the password still unlocks
  try {
    await K().unlock(pw);
    openDashboard();
  } catch (_) {
    // The password changed since: turn it off rather than keep a password that no longer opens the wallet.
    await APP().bio('disable').catch(() => {});
    $('unlock-bio').hidden = true;
    toast('Biometric unlock is off. Unlock with your password, then turn it on again in Settings.', 'err');
  }
}
// Before a send or swap is signed, when the user turned that on: the same phone check.
async function bioConfirmed() {
  if (!APP() || !(await chrome.storage.local.get('bioSign')).bioSign || !(await bioOn())) return true;
  try { return !!(await APP().bio('unlock')); } catch (_) { return false; }
}

/* ── dashboard ───────────────────────────────────────────────────── */
async function openDashboard() {
  show('view-dashboard');
  renderAccount();
  if (isEvm()) { loadEvmBalance(); return; }
  const addr = W().currentAddress();
  loadBalance(addr);
  showPrimaryName(addr);
}

// The address of the popup's network: ANET… on L1, the EVM account on the EVM networks.
function currentAddress() { return isEvm() ? K().evmAddress() : W().currentAddress(); }

// A network's logo: ANET's (no id), icons/chain-<id>.svg (a test network shows its network's), else the generic one.
const LOGO_OF = { 11155111: 1, 84532: 8453, 97: 56, 421614: 42161, 11155420: 10, 80002: 137, 10143: 143, 43113: 43114 };
function chainIcon(img, id) {
  img.onerror = id == null ? null : () => { img.onerror = null; img.src = 'icons/chain.svg'; };
  img.src = id == null ? 'icons/icon-32.png' : `icons/chain-${LOGO_OF[id] || id}.svg`;
}

// The networks to choose from: ANET L1 (and its testnet), the EVM networks, then their test networks once shown;
// the current network always.
function networkList() {
  const shown = (value, test) => !test || showTestnets || value === net;
  const evm = EVM() ? EVM().CHAIN_LIST.map((c) => ({ value: String(c.id), name: c.name, id: c.id, test: !!c.testnet })) : [];
  return [{ value: 'anet', name: 'ANET L1', id: null, test: false }, { value: 'anet-test', name: 'ANET Testnet', id: null, test: true },
    ...evm.filter((n) => !n.test), ...evm.filter((n) => n.test)].filter((n) => shown(n.value, n.test));
}

function renderNetworks() {
  const sel = $('net-select');
  sel.textContent = '';
  [...networkList(), { value: 'sol', name: 'Solana · coming soon', disabled: true }].forEach((n) => {
    const o = document.createElement('option');
    o.value = n.value; o.textContent = n.name; o.disabled = !!n.disabled;
    sel.appendChild(o);
  });
  sel.value = net;
}

function renderAccount() {
  const addr = currentAddress();
  renderNetworks();
  chainIcon($('net-icon'), isEvm() ? net : null);
  $('dash-addr').textContent = addr ? addr.slice(0, isEvm() ? 6 : 8) + '…' + addr.slice(-4) : '';
  $('dash-addr').title = addr;
  $('asset-list').textContent = ''; // the other network's rows never linger while this one loads
  $('activity-list').textContent = '';
  showTab(dashTab);
  $('evm-tip-btn').hidden = !isEvm();
  const src = K() ? K().evmSource() : '', acct = K() ? K().activeAccount() : null;
  $('evm-tip-text').textContent = src === 'phrase' ? TIP_PHRASE : src === 'derived' && acct ? TIP_DERIVED(acct.index) : TIP_KEY;
  toggleTip('evm-tip', false);
  $('test-pill').hidden = !testNetwork();
  $('names-link').hidden = isEvm() || isTestnet();
  // Test networks have no market (their coins have no value), except ANET Testnet's P2P practice market in the app.
  $('nav-trade').hidden = testNetwork() && !p2pPractice();
  $('nav-swap').hidden = !canSwap(); // Layer 1 pools, BNB Smart Chain and the KyberSwap networks
  $('nav-faucet').hidden = !(isTestnet() || (isEvm() && evmChain().id === 97)); // ANET Testnet and BNB Smart Chain Testnet
  $('import-token-btn').hidden = false;
}

async function loadEvmBalance() {
  const chain = evmChain(), id = chain.id, addr = K().evmAddress();
  $('bal-lbl').textContent = chain.symbol;
  $('bal-anet').textContent = '…';
  $('bal-usd').hidden = true;
  $('bal-ants').textContent = chain.name;
  $('dash-name').hidden = true;
  showLocked({ locked: 0, next: null });
  $('asset-list').textContent = '';
  const native = tokenRow({ symbol: chain.symbol, name: chain.symbol === 'ETH' ? 'Ether' : chain.symbol, sub: chain.name, amount: '…', asset: { chainId: id } });
  try {
    const wei = BigInt(await EVM().rpc(id, 'eth_getBalance', [addr, 'latest']));
    if (Number(net) !== id) return;
    $('bal-anet').textContent = EVM().formatUnits(wei, 18, 5);
    native.textContent = EVM().formatUnits(wei, 18, 6);
    await loadPrices();
    if (Number(net) !== id) return;
    const exact = EVM().formatUnits(wei, 18, 18);
    showBalanceUsd(chain.symbol, exact);
    showUsd(native, chain.symbol, exact);
  } catch (_) {
    if (Number(net) !== id) return;
    $('bal-anet').textContent = '—';
    $('bal-ants').textContent = `${chain.name}: balance unavailable`;
    native.textContent = '—';
  }
  chainTokens(chain).forEach((t) => {
    const amt = tokenRow({ symbol: t.symbol, name: t.symbol, sub: chain.name, amount: '…', badge: id, asset: { chainId: id, address: t.address } });
    const row = amt.row; // Hide tokens without balance: shown once the balance is not 0
    if (hideZero) row.hidden = true;
    EVM().tokenBalance(id, t.address, addr)
      .then((v) => { amt.textContent = EVM().formatUnits(v, t.decimals, 4); showUsd(amt, t.symbol, EVM().formatUnits(v, t.decimals, t.decimals)); if (hideZero) row.hidden = v === 0n; })
      .catch(() => { amt.textContent = '—'; if (hideZero) row.hidden = false; });
  });
}

// The official logos (A Network's own; the others as the DEX shows them, assets/img/tokens).
const TOKEN_LOGOS = {
  ANET: 'icons/icon-128.png', WANET: 'icons/icon-128.png', BNB: 'icons/tokens/bnb.png', TBNB: 'icons/tokens/bnb.png', ETH: 'icons/tokens/eth.png',
  USDT: 'icons/tokens/usdt.png', USDC: 'icons/tokens/usdc.png', POL: 'icons/tokens/pol.svg', AVAX: 'icons/tokens/avax.svg', SEI: 'icons/tokens/sei.svg', MON: 'icons/chain-143.svg',
};
const tokenLogo = (symbol) => TOKEN_LOGOS[String(symbol || '').replace(/^test\s+/i, '').toUpperCase()] || '';
// A token without a logo: its first letters on a color of its own.
function initials(el, symbol) {
  const s = String(symbol || '?');
  const hue = [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  el.classList.add('initials');
  el.textContent = s.slice(0, 2).toUpperCase();
  el.style.background = `hsl(${hue} 75% 55% / 0.16)`;
  el.style.color = `hsl(${hue} 70% 50%)`;
}
// The token pickers (Swap, Send) show the chosen token's logo.
function pickLogos() {
  ['swap-from', 'swap-to', 'send-asset'].forEach((id) => {
    const sel = $(id), img = $(`${id}-logo`), opt = sel.selectedOptions && sel.selectedOptions[0];
    const src = opt ? tokenLogo(opt.textContent) : '';
    img.hidden = !src || sel.hidden;
    if (src) img.src = src;
  });
}

// One row of a token list (the Tokens tab unless `list`): logo (a token carries the badge of its network, `badge`
// its chain id), name, network and amount. Returns the amount.
function tokenRow({ symbol, name, sub, amount, badge, asset }, list = $('asset-list')) {
  const row = document.createElement('div'); row.className = 'asset-row';
  if (asset) { // a dashboard token: tap for its price, chart and details
    row.classList.add('tap'); row.tabIndex = 0; row.setAttribute('role', 'button');
    const open = () => openAsset({ ...asset, symbol, name, sub, badge, amount: amt.textContent });
    row.addEventListener('click', open);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(); });
  }
  const icon = document.createElement('span'); icon.className = 'tok';
  const logo = tokenLogo(symbol);
  if (logo) { const img = document.createElement('img'); img.src = logo; img.alt = ''; icon.appendChild(img); } else initials(icon, symbol);
  if (badge) { const b = document.createElement('img'); b.className = 'badge'; b.alt = ''; chainIcon(b, badge); icon.appendChild(b); }
  const text = document.createElement('span'); text.className = 'tok-text';
  const nm = document.createElement('b'); nm.textContent = name;
  const sb = document.createElement('small'); sb.textContent = sub;
  text.append(nm, sb);
  const right = document.createElement('span'); right.className = 'tok-right';
  const amt = document.createElement('span'); amt.className = 'tok-amt private'; amt.textContent = amount;
  const usd = document.createElement('small'); usd.className = 'tok-usd private'; usd.hidden = true;
  amt.usdEl = usd;
  amt.row = row; amt.right = right;
  right.append(amt, usd);
  row.append(icon, text, right);
  list.appendChild(row);
  return amt;
}

/* ── Privacy mode: amounts hidden on screen (blurred) until shown again; kept on this device ── */
function setPrivacy(on, save = true) {
  if (document.body) document.body.classList.toggle('privacy', !!on);
  $('privacy-btn').setAttribute('aria-pressed', String(!!on));
  $('privacy-btn').setAttribute('aria-label', on ? 'Show amounts' : 'Hide amounts');
  if (save) chrome.storage.local.set({ 'acw:privacy': !!on });
}

/* ── Portfolio (lib/portfolio.js): every account on Layer 1 and the EVM mainnets, read at most every 5 minutes ── */
let pfCache = null; // { at, holdings, failed }
async function readHoldings() {
  const out = [], tasks = [];
  let failed = 0;
  const l1 = AnetL1.NETWORKS.anet.api;
  for (const a of K().accounts()) {
    tasks.push(async () => {
      const d = await (await fetch(`${l1}/accounts/${encodeURIComponent(a.address)}`)).json();
      const b = AnetVesting.balances(d.error ? {} : d);
      out.push({ account: a.name, network: 'A Network Layer 1', address: a.address, symbol: 'ANET', amount: String(b.total / ANTS_PER_ANET), spendable: b.spendable, locked: b.locked });
    });
    if (!a.evm) continue;
    for (const chain of Object.values(EVM().CHAINS).filter((c) => !c.testnet)) {
      tasks.push(async () => {
        const wei = BigInt(await EVM().rpc(chain.id, 'eth_getBalance', [a.evm, 'latest']));
        out.push({ account: a.name, network: chain.name, chainId: chain.id, address: a.evm, symbol: chain.symbol, amount: EVM().formatUnits(wei, 18, 18).replace(/,/g, '') });
      });
      for (const t of chainTokens(chain)) {
        tasks.push(async () => {
          const v = await EVM().tokenBalance(chain.id, t.address, a.evm);
          out.push({ account: a.name, network: chain.name, chainId: chain.id, address: a.evm, symbol: t.symbol, amount: EVM().formatUnits(v, t.decimals, t.decimals).replace(/,/g, '') });
        });
      }
    }
  }
  // Six at a time: few requests in flight on a slow phone connection.
  for (let i = 0; i < tasks.length; i += 6) {
    const done = await Promise.allSettled(tasks.slice(i, i + 6).map((t) => t()));
    failed += done.filter((r) => r.status === 'rejected').length;
  }
  return { holdings: out, failed };
}
async function openPortfolio(force) {
  show('view-portfolio');
  if (!K() || !window.AnetPortfolio) return;
  $('pf-total').textContent = '…'; $('pf-note').textContent = 'Reading balances…';
  if (force || !pfCache || Date.now() - pfCache.at > 5 * 60_000) pfCache = { at: Date.now(), ...(await readHoldings()) };
  await loadPrices();
  const s = AnetPortfolio.summarize(pfCache.holdings, (h) => (PX() ? PX().priceOf(PRICES, h.symbol) : null));
  $('pf-total').textContent = PX() ? PX().fmtUsd(s.total) || '$0.00' : '—';
  const unpricedAnet = s.unpriced.filter((r) => r.symbol === 'ANET').reduce((n, r) => n + Number(r.amount), 0);
  $('pf-note').textContent = [unpricedAnet > 0 ? `+ ${fmt(unpricedAnet, 8)} ANET (no verified market price)` : '',
    s.unpriced.some((r) => r.symbol !== 'ANET') ? 'Other unpriced tokens listed below' : '',
    s.stale ? 'Some prices may be out of date' : '', pfCache.failed ? `${pfCache.failed} balances could not be read` : ''].filter(Boolean).join(' · ');
  const alloc = $('pf-alloc'); alloc.textContent = '';
  s.allocation.slice(0, 6).forEach((x) => {
    const row = document.createElement('div'); row.className = 'alloc-row';
    const label = document.createElement('span'); label.textContent = `${x.symbol} ${x.pct.toFixed(1)}%`;
    const bar = document.createElement('span'); bar.className = 'alloc-bar'; bar.style.width = `${Math.max(2, x.pct)}%`;
    row.append(label, bar); alloc.appendChild(row);
  });
  const box = $('pf-accounts'); box.textContent = '';
  for (const acct of s.accounts) {
    const h = document.createElement('h4'); h.className = 'pf-acct';
    const n = document.createElement('span'); n.textContent = acct.account;
    const v = document.createElement('span'); v.className = 'private'; v.textContent = PX() ? PX().fmtUsd(acct.usd) || '$0.00' : '';
    h.append(n, v); box.appendChild(h);
    const list = document.createElement('div'); list.className = 'asset-list'; box.appendChild(list);
    for (const r of acct.rows) {
      const sub = r.symbol === 'ANET' && r.locked > 0 ? `${r.network} · ${fmt(r.spendable / ANTS_PER_ANET, 8)} spendable, ${fmt(r.locked / ANTS_PER_ANET, 8)} vesting` : r.network;
      const amt = tokenRow({ symbol: r.symbol, name: r.symbol, sub, amount: Number(r.amount) < 0.000001 ? '< 0.000001' : fmt(Number(r.amount), 6), badge: r.chainId }, list);
      amt.usdEl.textContent = r.usd != null ? PX().fmtUsd(r.usd) : r.symbol === 'ANET' ? 'No verified price' : 'No price';
      amt.usdEl.hidden = false;
    }
  }
}

/* ── Token approvals (lib/approvals.js): granted through this wallet, live allowance, revoke ── */
function spenderLabel(a) {
  const s = String(a.spender).toLowerCase();
  if (KY() && s === KY().ROUTER.toLowerCase()) return 'KyberSwap router';
  if (S() && s === S().FEE_ROUTER.toLowerCase()) return 'A Network fee router';
  if (s === '0x674b4843193178e9b449aebdddd86b43eab763a5') return 'A Network P2P swap';
  return shortAddr(a.spender);
}
async function openApprovals() {
  show('view-approvals');
  const list = $('approvals-list'); list.textContent = '';
  const owner = K() ? K().evmAddress() : '';
  const items = owner && window.AnetApprovals ? await AnetApprovals.list(owner) : [];
  $('approvals-empty').hidden = items.length > 0;
  for (const a of items) {
    const chain = EVM().CHAINS[a.chainId];
    if (!chain) continue;
    const amt = tokenRow({ symbol: a.symbol || 'Token', name: a.symbol || shortAddr(a.token), sub: `${chain.name} · ${spenderLabel(a)}`, amount: '…', badge: a.chainId }, list);
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn small'; btn.textContent = 'Revoke'; btn.hidden = true;
    btn.addEventListener('click', () => revokeApproval(a, btn, amt));
    amt.right.appendChild(btn);
    showAllowance(a, amt, btn);
  }
}
async function showAllowance(a, amt, btn) {
  try {
    const v = await AnetApprovals.live(EVM().rpc, a);
    let text = v === 0n ? 'None' : a.kind === 'all' ? 'All items' : EVM().isUnlimited(v) ? 'Unlimited' : '';
    if (!text) { const t = await EVM().tokenInfo(a.chainId, a.token).catch(() => null); text = t && t.decimals != null ? `${EVM().formatUnits(v, t.decimals, 6)} ${a.symbol}` : 'Approved'; }
    amt.textContent = text;
    amt.classList.toggle('warn', v !== 0n && (a.kind === 'all' || EVM().isUnlimited(v)));
    btn.hidden = v === 0n;
  } catch (_) { amt.textContent = 'Unavailable'; btn.hidden = true; }
}
async function revokeApproval(a, btn, amt) {
  const chain = EVM().CHAINS[a.chainId], owner = K().evmAddress();
  if (String(owner).toLowerCase() !== String(a.owner).toLowerCase()) return toast('Open the account that granted this approval.', 'err');
  if (!window.confirm(`Revoke the ${a.symbol || 'token'} approval for ${spenderLabel(a)} on ${chain.name}? This sends a transaction and pays its network fee.`)) return;
  if (!(await bioConfirmed())) return toast('Not confirmed. Nothing was sent.', 'err');
  btn.disabled = true; btn.textContent = 'Revoking…';
  try {
    const prep = await EVM().prepareTx(a.chainId, { from: owner, ...AnetApprovals.revokeTx(a) });
    if (prep.request.gasLimit == null) throw new Error(`This revoke would fail: ${prep.estimateError}`);
    prep.request.nonce = Number(BigInt(await EVM().rpc(a.chainId, 'eth_getTransactionCount', [owner, 'pending'])));
    const hash = await K().broadcast(a.chainId, await K().signTransaction(prep.request));
    AnetEvmHistory.record(a.chainId, { hash, from: owner, title: 'Revoke', detail: `${a.symbol || 'Token'} approval for ${spenderLabel(a)}` });
    toast('Revoke sent. The allowance shows zero once it is mined.', 'ok');
    btn.textContent = 'Sent';
    amt.textContent = 'Revoking';
  } catch (e) { toast(e.message || 'Revoke failed', 'err'); btn.disabled = false; btn.textContent = 'Revoke'; }
}

/* ── Asset details: price, a chart drawn only from real history (lib/prices.js), balance, value and contract ── */
const CHART_PERIODS = [['1h', '1H'], ['24h', '24H'], ['7d', '7D'], ['30d', '30D'], ['90d', '90D'], ['1y', '1Y'], ['all', 'All']];
let assetOpen = null;
async function openAsset(a) {
  assetOpen = a;
  const logo = $('asset-logo'); logo.textContent = ''; logo.className = 'tok';
  const src = tokenLogo(a.symbol);
  if (src) { const img = document.createElement('img'); img.src = src; img.alt = ''; logo.appendChild(img); } else initials(logo, a.symbol);
  $('asset-name').textContent = a.name;
  $('asset-net').textContent = a.l1 ? l1Name() : (EVM().CHAINS[a.chainId] || {}).name || '';
  show('view-asset');
  await loadPrices();
  if (assetOpen !== a) return;
  const p = PX() ? PX().priceOf(PRICES, a.symbol, { testnet: onTestNetwork() }) : null;
  $('asset-price').textContent = p && p.usd != null ? PX().fmtPrice(p.usd) : '';
  const ch = p && typeof p.change === 'number' ? p.change : null;
  $('asset-change').textContent = ch == null ? '' : `${ch >= 0 ? '+' : ''}${ch.toFixed(2)}% (24h)`;
  $('asset-change').className = `asset-change ${ch == null ? '' : ch >= 0 ? 'up' : 'down'}`;
  const note = $('asset-price-note');
  note.textContent = p && p.note ? `${p.note}: no completed native ANET trades yet. wANET on BNB Smart Chain is a separate asset.`
    : onTestNetwork() ? 'Test network coins have no value.'
      : !p ? 'No price for this token.'
        : [p.stale ? `Price from ${new Date(p.at).toLocaleString()}: it may be out of date.` : '', p.liquidity ? `Pool liquidity ${PX().fmtUsd(p.liquidity)}: small pools move easily.` : ''].filter(Boolean).join(' ');
  note.hidden = !note.textContent;
  const value = p && p.usd != null ? PX().value(a.amount, p) : null;
  const chain = a.chainId ? EVM().CHAINS[a.chainId] : null;
  setAssetRows([['Balance', `${a.amount} ${a.symbol}`], ...(value != null ? [['Value', PX().fmtUsd(value)]] : []), ['Network', $('asset-net').textContent],
    ...(a.address ? [['Contract', a.address]] : []), ...(p && p.source ? [['Price source', `${p.source} via A Network`]] : [])]);
  const periods = $('asset-periods'); periods.textContent = '';
  $('asset-chart').textContent = '';
  if (!p || p.usd == null) { $('asset-chart').hidden = true; periods.hidden = true; return; }
  $('asset-chart').hidden = false; periods.hidden = false;
  CHART_PERIODS.forEach(([period, label]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'period'; b.textContent = label; b.dataset.period = period;
    b.addEventListener('click', () => drawAssetChart(a, period));
    periods.appendChild(b);
  });
  if (chain && chain.testnet) return;
  drawAssetChart(a, '24h');
}
function setAssetRows(rows) {
  const dl = $('asset-rows'); dl.textContent = '';
  rows.forEach(([k, v]) => { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); });
}
async function drawAssetChart(a, period) {
  document.querySelectorAll('#asset-periods .period').forEach((b) => b.classList.toggle('active', b.dataset.period === period));
  const box = $('asset-chart');
  box.textContent = 'Loading…';
  const h = PX() ? await PX().history(a.symbol, period) : null;
  if (assetOpen !== a) return;
  if (!h) {
    box.textContent = 'No price history for this period.';
    const b = [...document.querySelectorAll('#asset-periods .period')].find((x) => x.dataset.period === period);
    if (b) b.disabled = true;
    return;
  }
  box.textContent = '';
  box.appendChild(chartSvg(h.points));
  const first = h.points[0][1], last = h.points[h.points.length - 1][1];
  box.setAttribute('aria-label', `Price over ${period}: from ${PX().fmtPrice(first)} to ${PX().fmtPrice(last)}`);
}
// A line chart of real points only: no smoothing, no filled gaps.
function chartSvg(points) {
  const W = 320, H = 140, NS = 'http://www.w3.org/2000/svg';
  const ts = points.map((p) => p[0]), ps = points.map((p) => p[1]);
  const t0 = Math.min(...ts), t1 = Math.max(...ts), lo = Math.min(...ps), hi = Math.max(...ps);
  const x = (t) => (t1 === t0 ? 0 : ((t - t0) / (t1 - t0)) * W), y = (v) => (hi === lo ? H / 2 : H - 6 - ((v - lo) / (hi - lo)) * (H - 12));
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  const up = ps[ps.length - 1] >= ps[0];
  const area = document.createElementNS(NS, 'path'); area.setAttribute('d', `${d}L${W},${H}L0,${H}Z`); area.setAttribute('class', `area ${up ? 'up' : 'down'}`);
  const line = document.createElementNS(NS, 'path'); line.setAttribute('d', d); line.setAttribute('class', `line ${up ? 'up' : 'down'}`);
  svg.append(area, line);
  return svg;
}

/* ── USD values (lib/prices.js): display only; ANET (Layer 1) has no verified market price ── */
let PRICES = null;
const PX = () => window.AnetPrices || null;
const onTestNetwork = () => isTestnet() || (isEvm() && !!evmChain().testnet);
async function loadPrices() { if (PX()) { try { PRICES = await PX().load(); } catch (_) {} } return PRICES; }
// The USD line under an amount (`amt` from tokenRow): its value, or for ANET the no-price note; nothing on test networks.
function showUsd(amt, symbol, amount) {
  const el = amt && amt.usdEl;
  if (!el || !PX()) return;
  const p = PX().priceOf(PRICES, symbol, { testnet: onTestNetwork() });
  const v = p && p.usd != null ? PX().value(amount, p) : null;
  el.textContent = p && p.note ? 'No verified price' : v != null ? PX().fmtUsd(v) : '';
  el.title = p && p.note ? p.note : p && p.stale ? `Price from ${new Date(p.at).toLocaleString()}: it may be out of date` : '';
  el.classList.toggle('stale', !!(p && p.stale));
  el.hidden = !el.textContent;
}
// Under the balance: its USD value, or for ANET the no-price note.
function showBalanceUsd(symbol, amount) {
  const el = $('bal-usd');
  const p = PX() ? PX().priceOf(PRICES, symbol, { testnet: onTestNetwork() }) : null;
  const v = p && p.usd != null ? PX().value(amount, p) : null;
  el.textContent = p && p.note ? p.note : v != null ? `≈ ${PX().fmtUsd(v)}${p.stale ? ' · price may be out of date' : ''}` : '';
  el.hidden = !el.textContent;
}

/* ── Tokens / Activity tabs ── */
let dashTab = 'tokens';
function showTab(tab) {
  dashTab = tab === 'activity' ? 'activity' : 'tokens';
  [['tab-tokens', 'tokens'], ['tab-activity', 'activity']].forEach(([id, name]) => {
    $(id).classList.toggle('active', name === dashTab);
    $(id).setAttribute('aria-selected', String(name === dashTab));
  });
  $('asset-list').hidden = dashTab !== 'tokens';
  $('activity-list').hidden = dashTab !== 'activity';
  toggleTip('tip-history', false);
  if (dashTab === 'activity') loadActivity();
}

const ARROW = {
  out: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M8.5 7H17v8.5"/></svg>',
  in: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 7L7 17"/><path d="M15.5 17H7V8.5"/></svg>',
};

function listNote(text, href, label) {
  const p = document.createElement('p'); p.className = 'empty'; p.textContent = text;
  if (href) { const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = label; p.append(' ', a); }
  $('activity-list').appendChild(p);
  return p;
}

// ANET L1: transfers, ANRC-20 transfers and swaps from GET /accounts/:address/activity, newest first, each on AnetScan.
// EVM networks: the network's history from A Network's RPC (lib/evm-history.js; where Ankr indexes it) merged with
// what this wallet sent, each on the network's explorer.
const L1_ACTIVITY = ['wallet_transfer', 'TokenTransferred', 'SwapExecuted'];
async function loadActivity() {
  const list = $('activity-list');
  list.textContent = '';
  if (isEvm()) return loadEvmActivity();
  const addr = W().currentAddress(), api = API_BASE;
  listNote('Loading…');
  try {
    const res = await fetch(`${api}/accounts/${encodeURIComponent(addr)}/activity?limit=50`);
    const data = await res.json().catch(() => ({}));
    await loadTokenMetadata(); // token decimals for the amounts
    if (isEvm() || API_BASE !== api || dashTab !== 'activity' || W().currentAddress() !== addr) return;
    list.textContent = '';
    const rows = (Array.isArray(data.history) ? data.history : [])
      .filter((h) => L1_ACTIVITY.includes(h.transaction_type) && (h.transaction_type === 'SwapExecuted' || h.direction === 'incoming' || h.direction === 'outgoing'))
      .filter((h) => !(h.transaction_type === 'TokenTransferred' && tokenOf(h).symbol === 'ANET')) // the node's copy of an ANET transfer
      .slice(0, 20);
    if (!rows.length) return listNote('No activity yet.');
    rows.forEach((h) => list.appendChild(activityRow(h)));
    listNote('', scan(`address/${encodeURIComponent(addr)}`), 'View all on AnetScan');
  } catch (_) {
    list.textContent = '';
    listNote('Activity is unavailable right now. Try Refresh.');
  }
}

// One Activity row: icon, title, detail and amount; a link when there is a transaction (or block) to open.
function actRow({ href, out, title, detail, amount, when }) {
  const row = document.createElement(href ? 'a' : 'div');
  row.className = 'asset-row act';
  if (href) { row.href = href; row.target = '_blank'; row.rel = 'noopener'; }
  const icon = document.createElement('span'); icon.className = `tok act-ico ${out ? 'out' : 'in'}`; icon.innerHTML = ARROW[out ? 'out' : 'in'];
  const text = document.createElement('span'); text.className = 'tok-text';
  const t = document.createElement('b'); t.textContent = title;
  const sub = document.createElement('small'); sub.textContent = detail;
  text.append(t, sub);
  const amt = document.createElement('span'); amt.className = `tok-amt ${out ? '' : 'plus'}`;
  amt.textContent = amount;
  const st = document.createElement('small'); st.textContent = when;
  amt.appendChild(st);
  row.append(icon, text, amt);
  return row;
}

const dayText = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };

// The token and amount of a TokenTransferred event (its attributes, else its description).
function tokenOf(h) {
  const ea = h.event_attributes || {}, m = /^(\d+) (\S+) token transfer/.exec(String(h.description || ''));
  return { symbol: String(ea.symbol || (m ? m[2] : '')).toUpperCase(), amount: String(ea.amount || (m ? m[1] : '')) };
}

// ANRC-20 transfers and swaps are signed actions: no transaction hash, but the action's hash, which AnetScan opens.
function actionHash(h) {
  try { return String(JSON.parse((h.event_attributes || {}).auth || '{}').action_hash || ''); } catch (_) { return ''; }
}

function activityRow(h) {
  const when = h.status !== 'confirmed' ? 'Pending' : dayText(h.confirmed_at || h.created_at);
  const hash = h.tx_hash || actionHash(h);
  const href = hash ? scan(`tx/${encodeURIComponent(hash)}`) : h.block_number ? scan(`block/${encodeURIComponent(h.block_number)}`) : '';
  const decimals = (symbol) => (symbol === 'ANET' ? 8 : decimalsOf((tokenMetaCache || {})[symbol], symbol));
  if (h.transaction_type === 'SwapExecuted') {
    const ea = h.event_attributes || {};
    const [from, to] = (String(ea.direction || '') || (/swap (\S+)->(\S+)/i.exec(String(h.description || '')) || []).slice(1).join('->')).split('->');
    const amount = to && ea.amount_out ? `+${AnetL1.fromUnits(ea.amount_out, decimals(to))} ${l1Sym(to)}` : '';
    return actRow({ href, out: false, title: 'Swap', detail: from && to ? `${from} → ${to}` : 'Layer 1 DEX', amount, when });
  }
  const out = h.direction === 'outgoing';
  const party = String(out ? h.to_address : h.from_address);
  const detail = `${out ? 'To' : 'From'} ${party.slice(0, 8)}…${party.slice(-4)}`;
  if (h.transaction_type === 'TokenTransferred') {
    const t = tokenOf(h);
    const amount = t.amount ? `${out ? '−' : '+'}${AnetL1.fromUnits(t.amount, decimals(t.symbol))} ${t.symbol}` : '';
    return actRow({ href, out, title: out ? 'Sent token' : 'Received token', detail, amount, when });
  }
  const fee = out && h.to_address === AnetWalletFee.FEE_WALLET;
  return actRow({ href, out, title: fee ? 'Wallet fee' : out ? 'Sent' : 'Received', detail, amount: `${out ? '−' : '+'}${anetText(Number(h.amount) || 0)}`, when });
}

// A transaction on an EVM network, on its explorer: the network's row (direction, amount) or this wallet's entry.
function evmActivityRow(chain, e) {
  const when = e.pending ? 'Pending' : e.failed ? 'Failed' : dayText(e.at);
  return actRow({ href: EVM().explorerTx(chain.id, e.hash), out: e.out !== false, title: e.title, detail: e.detail, amount: e.amount || '', when });
}

// The network's history where A Network's RPC indexes it, merged with this device's list (alone when the history
// cannot be read), then the explorer and, for the history, where it comes from.
async function loadEvmActivity() {
  const list = $('activity-list'), chain = evmChain(), addr = K().evmAddress(), indexed = AnetEvmHistory.indexed(chain.id);
  if (indexed) listNote('Loading…');
  let store = {}, rows = null, failed = false;
  try { store = (await chrome.storage.local.get(AnetEvmHistory.KEY))[AnetEvmHistory.KEY] || {}; } catch (_) {}
  if (indexed) {
    try { rows = await AnetEvmHistory.remote(chain, addr, chainTokens(chain)); } catch (_) { failed = true; }
  }
  if (!isEvm() || evmChain() !== chain || dashTab !== 'activity') return;
  list.textContent = '';
  const all = AnetEvmHistory.merge(AnetEvmHistory.list(store, chain.id, addr, (K().accounts()[0] || {}).evm), rows);
  all.forEach((e) => list.appendChild(evmActivityRow(chain, e)));
  const explorer = EVM().explorerAddress(chain.id, addr);
  if (!indexed) {
    return listNote(all.length ? `Sent from this wallet. Received transfers are on ${chain.explorerName}.` : `Nothing sent from this wallet on ${chain.name} yet.`,
      explorer, `Open ${chain.explorerName}`);
  }
  const note = listNote(failed ? 'The full history is unavailable right now. Try Refresh.' : all.length ? '' : 'No transactions yet.', explorer, `View all on ${chain.explorerName}`);
  const tip = document.createElement('button');
  tip.type = 'button'; tip.className = 'tip-btn'; tip.dataset.tip = 'tip-history';
  tip.setAttribute('aria-label', 'About this history'); tip.setAttribute('aria-expanded', 'false');
  tip.addEventListener('click', () => toggleTip('tip-history', $('tip-history').hidden));
  note.append(' ', tip);
}

async function evmAvailable(chain, token) {
  const addr = K().evmAddress();
  if (token) return EVM().tokenBalance(chain.id, token.address, addr);
  return BigInt(await EVM().rpc(chain.id, 'eth_getBalance', [addr, 'latest']));
}

/* Same rules as the node (anet-chain docs/ANT_DOMAINS_SPEC.md §1). */
function normalizeAntName(input) {
  const lower = String(input || '').trim().replace(/[A-Z]/g, (ch) => ch.toLowerCase());
  const label = lower.endsWith('.ant') ? lower.slice(0, -4) : lower;
  if (!/^[a-z0-9-]{1,62}$/.test(label) || label.startsWith('-') || label.endsWith('-') || label.includes('--')) {
    throw new Error('Invalid .ant name');
  }
  return label + '.ant';
}

async function showPrimaryName(addr) {
  for (const id of ['dash-name', 'receive-name']) $(id).hidden = true;
  try {
    const res = await fetch(`${API_BASE}/domains/reverse/${encodeURIComponent(addr)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.name || isEvm()) return;
    for (const id of ['dash-name', 'receive-name']) {
      $(id).textContent = `Your .ant name: ${data.name}`;
      $(id).hidden = false;
    }
  } catch (_) {}
}

/* A .ant name resolves to the wallet it currently points to; transfers are
   always signed to that address, never to the name. */
async function resolveRecipient(input) {
  const raw = String(input || '').trim();
  if (!/\.ant$/i.test(raw)) {
    const to = raw.toUpperCase();
    if (!W().isValidAddress(to)) throw new Error('Enter a valid ANET address or .ant name');
    return { to, name: '' };
  }
  const name = normalizeAntName(raw);
  const res = await fetch(`${API_BASE}/domains/name/${encodeURIComponent(name)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Name lookup failed');
  if (!data.registered || !W().isValidAddress(data.resolver || '')) throw new Error(`${name} is not registered`);
  return { to: data.resolver, name };
}

async function nextNonce(addr) {
  const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(addr)}/activity?limit=1`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Number.isSafeInteger(data.next_nonce)) throw new Error(data.error || 'Could not read your next transaction nonce');
  return data.next_nonce;
}

async function loadBalance(addr) {
  const api = API_BASE;
  $('bal-lbl').textContent = isTestnet() ? 'Test ANET' : 'ANET';
  $('bal-anet').textContent = '…';
  showBalanceUsd('ANET', null);
  try {
    const res = await fetch(`${api}/accounts/${encodeURIComponent(addr)}`);
    const data = await res.json().catch(() => ({}));
    if (isEvm() || API_BASE !== api) return; // switched network meanwhile
    // AIP-2: the balance shown (and Send's MAX) is the spendable part; locked ANET gets its own line.
    const bal = AnetVesting.balances(data);
    const ants = bal.spendable;
    const anet = ants / ANTS_PER_ANET;
    $('bal-anet').textContent = fmt(anet, 4);
    $('bal-ants').textContent = fmt(ants, 0) + ' ANTS';
    showLocked(bal);
    showSwapLocked(api, addr);
    $('send-avail').dataset.ants = String(ants);
    l1Assets = Object.fromEntries(Object.entries(data.asset_balances || {}).map(([s, u]) => [String(s).toUpperCase(), u]));
    await renderAssets(l1Assets, ants);
    showL1SendAsset();
  } catch (e) {
    if (isEvm() || API_BASE !== api) return;
    $('bal-anet').textContent = '—';
    $('bal-ants').textContent = 'balance unavailable';
    showLocked({ locked: 0, next: null });
    l1Assets = {};
    await renderAssets({}, null);
  }
}

// AIP-5: ANET this wallet locked in open swaps (held by the swap escrow until claimed, or refunded from its expiry block).
async function showSwapLocked(api, addr) {
  $('bal-swap').hidden = true;
  try {
    const d = await (await fetch(`${api}/htlc?wallet=${encodeURIComponent(addr)}&status=open`)).json();
    if (isEvm() || API_BASE !== api) return;
    const mine = (Array.isArray(d.locks) ? d.locks : []).filter((l) => String(l.sender).toUpperCase() === String(addr).toUpperCase());
    const ants = mine.reduce((n, l) => n + (Number.isSafeInteger(l.amount_ants) ? l.amount_ants : 0), 0);
    $('bal-swap-amt').textContent = fmt(ants / ANTS_PER_ANET, 8);
    $('bal-swap').hidden = !(ants > 0);
  } catch (_) { /* older nodes: no swap locks to show */ }
}

function showLocked({ locked, next }) {
  $('bal-locked').hidden = !(locked > 0);
  $('bal-locked-amt').textContent = fmt(locked / ANTS_PER_ANET, 8);
  $('locked-next').hidden = !next;
  $('locked-next').textContent = next ? `Next unlock: ${fmt(next.ants / ANTS_PER_ANET, 8)} ANET on ${next.date}.` : '';
  if (!(locked > 0)) toggleLockedTip(false);
}

function toggleLockedTip(open) {
  $('locked-tip').hidden = !open;
  $('locked-tip-btn').setAttribute('aria-expanded', String(open));
}

// GET /tokens/anrc20 of the shown Layer 1 network, by symbol. Only a full answer is kept, with the node it came from;
// a failure is asked again next time.
let tokenMetaApi = '';
async function loadTokenMetadata() {
  const api = API_BASE;
  if (tokenMetaCache && tokenMetaApi === api) return tokenMetaCache;
  try {
    const res = await fetch(`${api}/tokens/anrc20`);
    const rows = res.ok ? await res.json().catch(() => null) : null;
    if (!Array.isArray(rows)) return {};
    const meta = rows.reduce((acc, token) => {
      const symbol = String(token.symbol || '').toUpperCase();
      if (symbol) acc[symbol] = token;
      return acc;
    }, {});
    if (API_BASE === api) { tokenMetaCache = meta; tokenMetaApi = api; }
    return meta;
  } catch (_) {
    return {};
  }
}

// The decimals a signed ANRC-20 amount is built with: the node's token list, else the imported token, else the
// token itself (GET /tokens/anrc20/:symbol). Never a default: without an answer nothing is signed.
async function signingDecimals(symbol) {
  const known = (await loadTokenMetadata())[symbol] || AnetUserTokens.list(userTokens, CHAIN_ID).find((t) => t.symbol === symbol);
  let d = Number(known && known.decimals);
  if (!(known && Number.isInteger(d))) {
    try {
      const res = await fetch(`${API_BASE}/tokens/anrc20/${encodeURIComponent(symbol)}`);
      d = res.ok ? Number((await res.json()).decimals) : NaN;
    } catch (_) { d = NaN; }
  }
  if (!Number.isInteger(d) || d < 0 || d > 18) throw new Error(`The decimals of ${symbol} could not be read from Layer 1. Try again.`);
  return d;
}

// An ANRC-20 token's decimals for display (GET /tokens/anrc20); the Layer 1 default when the node does not list it.
function decimalsOf(meta, symbol) {
  const d = Number(meta && meta.decimals);
  return Number.isInteger(d) && d >= 0 && d <= 18 ? d : String(symbol).toUpperCase() === 'WANET' ? 8 : DEFAULT_ASSET_DECIMALS;
}

const l1Units = (symbol) => AnetL1.big((l1Assets || {})[symbol]);
// The ANRC-20 tokens of the shown Layer 1 account: those it holds, then those the user imported (even at 0).
function l1Tokens() {
  const held = Object.keys(l1Assets || {}).filter((s) => l1Units(s) > 0n);
  return [...new Set([...held, ...AnetUserTokens.list(userTokens, CHAIN_ID).map((t) => t.symbol)])].sort();
}

async function renderAssets(rawBalances, ants) {
  const list = $('asset-list');
  if (!list) return;
  const meta = await loadTokenMetadata();
  if (isEvm()) return;
  list.textContent = '';
  // The balance card says ANET has no verified market price; the row keeps its room for "spendable".
  tokenRow({ symbol: 'ANET', name: isTestnet() ? 'Test ANET' : 'ANET', sub: `${l1Name()} · spendable`, amount: ants == null ? '—' : fmt(ants / ANTS_PER_ANET, 8), asset: { l1: true } });
  l1Tokens().filter((symbol) => !hideZero || l1Units(symbol) > 0n).forEach((symbol) => tokenRow({
    symbol, name: symbol,
    sub: AnetL1.isArchived(CHAIN_ID, symbol) ? 'Archived test token · ANRC-20' : `ANRC-20 · ${l1Name()}`,
    amount: AnetL1.fromUnits(l1Units(symbol), decimalsOf(meta[symbol], symbol)),
  }));
}

function initDashboard() {
  $('copy-addr-btn').addEventListener('click', () => { navigator.clipboard.writeText(currentAddress()); toast('Address copied', 'ok'); });
  $('refresh-btn').addEventListener('click', openDashboard);
  $('tab-tokens').addEventListener('click', () => showTab('tokens'));
  $('tab-activity').addEventListener('click', () => showTab('activity'));
  $('locked-tip-btn').addEventListener('click', () => toggleLockedTip($('locked-tip').hidden));
  $('lock-btn').addEventListener('click', doLock);
  $('net-select').addEventListener('change', (e) => switchNetwork(e.target.value));
  $('nav-receive').addEventListener('click', openReceive);
  $('receive-back').addEventListener('click', openDashboard);
  $('receive-copy').addEventListener('click', () => { navigator.clipboard.writeText(currentAddress()); toast('Address copied', 'ok'); });
  $('nav-send').addEventListener('click', openSend);
  $('import-token-btn').addEventListener('click', openImport);
  $('it-back').addEventListener('click', openDashboard);
  $('it-address').addEventListener('input', checkImport);
  $('it-add').addEventListener('click', addImport);
  $('send-asset').addEventListener('change', () => { pickLogos(); return isEvm() ? showEvmAvailable() : showL1SendAsset(); });
  $('send-back').addEventListener('click', openDashboard);
  $('send-max').addEventListener('click', async () => {
    if (isEvm()) { $('send-amount').value = await evmMax(); return; }
    const symbol = l1SendSymbol();
    if (symbol !== 'ANET') { $('send-amount').value = AnetL1.fromUnits(l1Units(symbol), decimalsOf((tokenMetaCache || {})[symbol], symbol), false); return; }
    const max = Number($('send-avail').dataset.ants || 0) - anetSendPlan(0).total;
    $('send-amount').value = (Math.max(0, max) / ANTS_PER_ANET).toFixed(8);
  });
  $('send-btn').addEventListener('click', doSend);
  $('sc-ok').addEventListener('click', confirmSend);
  $('sc-cancel').addEventListener('click', () => show('view-send'));
  $('sc-poison-ack').addEventListener('change', () => { $('sc-ok').disabled = !$('sc-poison-ack').checked; });
  $('sc-done').addEventListener('click', openDashboard);
  $('nav-trade').addEventListener('click', openTrade);
  $('trade-back').addEventListener('click', openDashboard);
  $('trade-swap').addEventListener('click', openSwap);
  $('asset-back').addEventListener('click', () => { assetOpen = null; openDashboard(); });
  $('asset-receive').addEventListener('click', openReceive);
  $('asset-swap').addEventListener('click', openSwap);
  $('asset-send').addEventListener('click', async () => {
    const sym = assetOpen && assetOpen.symbol;
    await openSend();
    const opt = [...$('send-asset').options].find((o) => o.textContent.trim().toUpperCase() === String(sym || '').toUpperCase());
    if (opt) { $('send-asset').value = opt.value; $('send-asset').dispatchEvent(new Event('change')); }
  });
  $('nav-swap').addEventListener('click', openSwap);
  $('swap-back').addEventListener('click', openDashboard);
  ['swap-from', 'swap-to', 'swap-amount'].forEach((id) => $(id).addEventListener('input', refreshSwap));
  $('swap-max').addEventListener('click', swapMax);
  $('swap-usd-toggle').addEventListener('click', () => setSwapUsd(!swapInUsd));
  $('swap-usd-toggle').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') setSwapUsd(!swapInUsd); });
  $('swap-usd').addEventListener('input', (e) => { updateSwapUsd(e); refreshSwap({ target: $('swap-amount') }); });
  $('swap-btn').addEventListener('click', reviewSwap);
  $('swc-ok').addEventListener('click', confirmSwap);
  $('swc-cancel').addEventListener('click', () => { show('view-swap'); renderSwapQuote(); });
  $('swc-done').addEventListener('click', openDashboard);
  $('reveal-btn').addEventListener('click', () => doReveal());
  $('sites-btn').addEventListener('click', openSites);
  $('sites-back').addEventListener('click', openDashboard);
  $('nav-faucet').addEventListener('click', openFaucet);
  $('faucet-back').addEventListener('click', openDashboard);
  $('faucet-claim').addEventListener('click', claimFaucet);
}

async function doLock() {
  if (K()) await K().lock(); else W().lock();
  route();
}

// An EVM network is also the chain the connected sites use (they hear chainChanged).
async function switchNetwork(value) {
  if (signing) { $('net-select').value = net; return toast('Wait until the transaction is sent.', 'err'); }
  const v = String(value);
  net = isChainId(v) || (v === 'anet-test' && showTestnets) ? v : 'anet';
  if (!isEvm()) useL1(net);
  const set = { popupNet: net };
  if (isEvm()) set.evmChainId = Number(net);
  try { await chrome.storage.local.set(set); } catch (_) {}
  openDashboard();
}

// Points the Layer 1 screens at mainnet or the testnet; what was read from the other one is dropped.
function useL1(id) {
  const n = AnetL1.NETWORKS[id] || AnetL1.NETWORKS.anet;
  if (n.api === API_BASE) return;
  API_BASE = n.api; CHAIN_ID = n.chainId; SCAN = n.scan;
  FEE_INFO = null; tokenMetaCache = null; l1Pools = null; l1Assets = {};
}

/* ── Trade: Swap here; the P2P market, the DEX and the chart on their own pages ── */
// On ANET Testnet the app's Trade opens the P2P practice market (Testnet) directly.
function p2pPractice() {
  return isTestnet() && Boolean(APP() && window.AnetP2PScreen);
}
function openTrade() {
  if (p2pPractice()) return window.AnetP2PScreen.practice();
  $('trade-swap').hidden = !canSwap();
  $('trade-swap-sub').textContent = !isEvm() ? 'In this wallet · Layer 1 pools' : evmSwapKind() === 'kyber' ? `In this wallet · KyberSwap on ${evmChain().name}` : `In this wallet · ${evmChain().name}`;
  toggleTip('tip-trade', false);
  show('view-trade');
}

/* ── Import tokens: ERC-20 / BEP-20 by address, ANRC-20 (Layer 1) by symbol ── */
let importToken = null; // what Import adds, once the chain answered like a token
const importKey = () => (isEvm() ? evmChain().id : CHAIN_ID);
const importNetName = () => (isEvm() ? evmChain().name : l1Name());

async function loadUserTokens() {
  try { userTokens = (await chrome.storage.local.get(AnetUserTokens.KEY))[AnetUserTokens.KEY] || {}; } catch (_) { userTokens = {}; }
}
async function saveUserTokens(store) {
  userTokens = store;
  await chrome.storage.local.set({ [AnetUserTokens.KEY]: store });
}

function openImport() {
  const l1 = !isEvm();
  $('it-title').textContent = `Import tokens · ${importNetName()}`;
  $('it-label').textContent = l1 ? 'Token symbol' : 'Token contract address';
  $('it-address').placeholder = l1 ? 'ABC' : '0x…';
  $('it-address').value = '';
  $('it-tip-btn').dataset.tip = l1 ? 'tip-import-l1' : 'tip-import';
  showImportCheck({});
  renderImported();
  toggleTip('tip-import', false);
  toggleTip('tip-import-l1', false);
  show('view-import-token');
}

function showImportCheck({ error, token, busy }) {
  importToken = token || null;
  $('it-add').disabled = !token;
  const info = $('it-info');
  info.className = error ? 'info err' : 'info';
  info.textContent = error || (busy ? 'Reading the token…' : '');
  const rows = $('it-preview');
  rows.textContent = '';
  rows.hidden = !token;
  if (token) [['Token', token.symbol], ...(token.name ? [['Name', token.name]] : []), ['Decimals', String(token.decimals)], ['Network', importNetName()]].forEach(([k, v]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    rows.append(dt, dd);
  });
}

// EVM: the contract is read once the address is complete (bytecode, symbol, decimals). Layer 1: the node's token.
async function checkImport() {
  if (!isEvm()) return checkImportL1();
  const chain = evmChain(), address = $('it-address').value.trim();
  const imported = AnetUserTokens.list(userTokens, chain.id);
  if (!address) return showImportCheck({});
  const pre = AnetUserTokens.check(chain, imported, address);
  if (pre.error) return showImportCheck(pre);
  showImportCheck({ busy: true });
  const [code, info] = await Promise.all([
    EVM().rpc(chain.id, 'eth_getCode', [address, 'latest']).catch(() => null),
    EVM().tokenInfo(chain.id, address).catch(() => null),
  ]);
  if ($('it-address').value.trim() !== address || evmChain() !== chain) return; // the address or network changed meanwhile
  if (code == null) return showImportCheck({ error: `${chain.name} could not be reached. Try again.` });
  showImportCheck(AnetUserTokens.check(chain, imported, address, info || {}, code));
}

async function checkImportL1() {
  const symbol = $('it-address').value.trim().toUpperCase(), api = API_BASE;
  const imported = AnetUserTokens.list(userTokens, CHAIN_ID);
  if (!symbol) return showImportCheck({});
  const pre = AnetUserTokens.checkL1(imported, symbol);
  if (pre.error) return showImportCheck(pre);
  showImportCheck({ busy: true });
  let info;
  try {
    const res = await fetch(`${api}/tokens/anrc20/${encodeURIComponent(symbol)}`);
    info = res.ok ? await res.json() : res.status === 404 ? null : undefined;
  } catch (_) { info = undefined; }
  if ($('it-address').value.trim().toUpperCase() !== symbol || API_BASE !== api || isEvm()) return;
  if (info === undefined) return showImportCheck({ error: `${l1Name()} could not be reached. Try again.` });
  const checked = AnetUserTokens.checkL1(imported, symbol, info);
  showImportCheck(checked);
  if (checked.token && AnetL1.isArchived(CHAIN_ID, symbol)) $('it-info').textContent = 'An archived test token of 2026: it stays on Layer 1 but is not in use.';
}

async function addImport() {
  const token = importToken, key = importKey();
  if (!token) return;
  try { await saveUserTokens(AnetUserTokens.add(userTokens, key, token)); } catch (_) { return showImportCheck({ error: 'The token could not be saved.' }); }
  toast(`${token.symbol} imported`, 'ok');
  openDashboard();
}

function renderImported() {
  const list = $('it-list'), key = importKey(), tokens = AnetUserTokens.list(userTokens, key);
  list.textContent = '';
  list.hidden = !tokens.length;
  tokens.forEach((t) => {
    const btn = document.createElement('button'); btn.className = 'btn link danger'; btn.textContent = 'Remove';
    btn.setAttribute('aria-label', `Remove ${t.symbol}`);
    btn.addEventListener('click', async () => {
      try { await saveUserTokens(AnetUserTokens.remove(userTokens, key, t.address || t.symbol)); } catch (_) {}
      renderImported();
    });
    tokenRow({ symbol: t.symbol, name: t.symbol, sub: t.address ? shortAddr(t.address) : t.name || 'ANRC-20', amount: '' }, list).appendChild(btn);
  });
}

function openReceive() {
  const evm = isEvm();
  $('receive-title').textContent = evm ? `Receive on ${evmChain().name}` : isTestnet() ? 'Receive test ANET' : 'Receive ANET';
  $('receive-note').textContent = evm
    ? `Your address on ${evmChain().name}, the same on every EVM network. Send only assets of ${evmChain().name} to it here.`
    : isTestnet()
      ? 'Your address on the A Network testnet. Test ANET has no value: Get test ANET on the home screen sends you 1, once a year.'
      : 'Share this address to receive ANET / ANTS and ANRC-20 tokens on Layer 1.';
  $('receive-addr').textContent = currentAddress();
  if (evm) $('receive-name').hidden = true;
  show('view-receive');
}

// Layer 1 Send: ANET, or an ANRC-20 token the account holds or imported (the fees are paid in ANET either way).
const l1SendSymbol = () => (!$('send-asset').hidden && $('send-asset').value) || 'ANET';

async function openSend() {
  const evm = isEvm();
  $('send-info').textContent = ''; $('send-info').className = 'info';
  $('send-to-lbl').textContent = evm ? 'Recipient (0x…)' : 'Recipient address or .ant name';
  $('send-to').placeholder = evm ? '0x…' : 'ANET… or name.ant';
  $('send-amount-lbl').textContent = 'Amount';
  $('send-fee').hidden = true;
  toggleTip('tip-send-fee', false);
  const sel = $('send-asset');
  sel.textContent = '';
  if (!evm) {
    const tokens = l1Tokens();
    [['ANET', isTestnet() ? 'Test ANET' : 'ANET'], ...tokens.map((s) => [s, s])].forEach(([value, label]) => {
      const o = document.createElement('option'); o.value = value; o.textContent = label; sel.appendChild(o);
    });
    sel.value = 'ANET';
    sel.hidden = !tokens.length; $('send-asset-lbl').hidden = !tokens.length;
    pickLogos();
    $('send-title').textContent = isTestnet() ? 'Send on Testnet' : 'Send on Layer 1';
    show('view-send');
    loadBalance(W().currentAddress());
    loadTokenMetadata();
    if (!FEE_INFO) FEE_INFO = await AnetNetworkFee.load(API_BASE);
    showL1SendAsset();
    $('send-fee-amt').textContent = anetText(anetSendPlan(0).total);
    $('send-fee').hidden = false;
    return;
  }
  $('send-asset').hidden = false; $('send-asset-lbl').hidden = false;
  const chain = evmChain();
  $('send-title').textContent = `Send on ${chain.name}`;
  [{ symbol: chain.symbol, address: 'native' }, ...chainTokens(chain)].forEach((t) => {
    const o = document.createElement('option'); o.value = t.address; o.textContent = t.symbol; sel.appendChild(o);
  });
  show('view-send');
  pickLogos();
  showEvmAvailable();
}

// The amount label and "Available" line of the chosen Layer 1 asset.
function showL1SendAsset() {
  const symbol = l1SendSymbol();
  $('send-amount-lbl').textContent = `Amount (${symbol === 'ANET' && isTestnet() ? 'test ANET' : symbol})`;
  $('send-avail').textContent = symbol === 'ANET'
    ? `Available: ${anetText(Number($('send-avail').dataset.ants || 0))}`
    : `Available: ${AnetL1.fromUnits(l1Units(symbol), decimalsOf((tokenMetaCache || {})[symbol], symbol))} ${symbol}`;
}

function sendToken() { return chainTokens(evmChain()).find((t) => t.address === $('send-asset').value) || null; }

// "Available: …" of a token (null: the native coin) under Send or Swap.
async function showEvmAvailable(el = 'send-avail', token = sendToken()) {
  const chain = evmChain();
  $(el).textContent = 'Available: …';
  try {
    const v = await evmAvailable(chain, token);
    $(el).textContent = `Available: ${EVM().formatUnits(v, token ? token.decimals : 18, 6)} ${token ? token.symbol : chain.symbol}`;
  } catch (_) { $(el).textContent = 'Balance unavailable'; }
}

// All of a token; the native coin minus twice a plain transfer's fee at today's gas price.
async function evmMax() {
  const chain = evmChain(), token = sendToken();
  try {
    let v = await evmAvailable(chain, token);
    if (!token) v -= 21000n * 2n * BigInt(await EVM().rpc(chain.id, 'eth_gasPrice', []));
    return v > 0n ? EVM().formatUnits(v, token ? token.decimals : 18, 18).replace(/,/g, '') : '0';
  } catch (_) { return ''; }
}

async function doSend() { return isEvm() ? reviewSendEvm() : l1SendSymbol() === 'ANET' ? reviewSendAnet() : reviewSendToken(l1SendSymbol()); }
async function confirmSend() {
  if (!(await bioConfirmed())) return toast('Not confirmed. Nothing was sent.', 'err');
  if (sendPlan && sendPlan.kind === 'evm') return confirmSendEvm();
  return sendPlan && sendPlan.kind === 'token' ? confirmSendToken() : confirmSendAnet();
}

// A Send that cannot go ahead: the reason stays under the form.
function sendError(message) {
  const info = $('send-info');
  info.className = 'info err';
  info.textContent = message;
}

// "1.5" → 150000000 ANTS; null unless a positive amount with at most 8 decimals (no float rounding).
function toAnts(text) {
  const m = /^(\d{1,9})(?:\.(\d{1,8}))?$/.exec(String(text == null ? '' : text).trim());
  if (!m) return null;
  const ants = Number(m[1]) * ANTS_PER_ANET + Number((m[2] || '').padEnd(8, '0'));
  return Number.isSafeInteger(ants) && ants > 0 ? ants : null;
}

// 150075000 → "1.50075 ANET"
function anetText(ants) {
  const whole = Math.floor(ants / ANTS_PER_ANET);
  const frac = String(ants % ANTS_PER_ANET).padStart(8, '0').replace(/0+$/, '');
  return `${whole.toLocaleString('en-US')}${frac ? `.${frac}` : ''} ANET`;
}

// What an ANET Send of `amountAnts` costs from this wallet: a network fee per transfer and the wallet fee.
function anetSendPlan(amountAnts) {
  return AnetWalletFee.plan(W().currentAddress(), amountAnts, AnetNetworkFee.transferFeeAnts(FEE_INFO));
}

// The Layer 1 account (GET /accounts/:address); a wallet Layer 1 has never seen is empty.
async function l1Account(addr) {
  const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(addr)}`);
  if (res.status === 404) return {};
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Your balance could not be read. Try again.');
  return data;
}

// Spendable ANTS now (AIP-2: unlocked and not committed to queued transfers); a wallet Layer 1 has never seen holds 0.
async function spendableAnts(addr) {
  return AnetVesting.balances(await l1Account(addr)).spendable;
}

// A token balance of the account, read now, as a BigInt.
async function tokenUnitsNow(addr, symbol) {
  const assets = (await l1Account(addr)).asset_balances || {};
  const key = Object.keys(assets).find((s) => s.toUpperCase() === symbol);
  return AnetL1.big(key ? assets[key] : 0);
}

async function broadcastAnet(signed) {
  const res = await fetch(`${API_BASE}/transactions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(signed),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || 'Transaction rejected');
  return String(data.transaction_id || signed.tx_hash);
}

// Action nonces rise strictly per wallet (the approval window keeps the same counter: approve.js).
async function nextActionNonce(wallet) {
  const key = 'lastActionNonce:' + String(wallet).toUpperCase();
  let last = 0;
  try { last = Number((await chrome.storage.local.get(key))[key]) || 0; } catch (_) {}
  const nonce = Math.max(Date.now(), last + 1);
  try { await chrome.storage.local.set({ [key]: nonce }); } catch (_) {}
  return nonce;
}

// A confirm in progress: the network cannot change until it ends (switchNetwork, Show test networks).
let signing = false;
// The Layer 1 network a plan was reviewed on, kept with the plan and checked again right before every signature.
const l1Here = () => ({ api: API_BASE, chainId: CHAIN_ID, sender: W().currentAddress() });
const ACCOUNT_CHANGED = 'The account changed after you reviewed this. Nothing was signed: go back and review it again.';
function sameL1(p) {
  if (p.api !== API_BASE || p.chainId !== CHAIN_ID) throw new Error('The network changed after you reviewed this. Nothing was signed: go back and review it again.');
  if (p.sender && p.sender !== W().currentAddress()) throw new Error(ACCOUNT_CHANGED);
}
// EVM plans: the account that reviewed them signs them, checked right before the signature.
function sameEvmSender(p) {
  if (!p.sender || String(K().evmAddress()).toLowerCase() !== String(p.sender).toLowerCase()) throw new Error(ACCOUNT_CHANGED);
}

// Signs a Layer 1 action request (lib/anet-l1.js) on the plan's network and posts it; returns its hash.
async function sendL1Action(p, build) {
  const nonce = await nextActionNonce(W().currentAddress());
  sameL1(p);
  const req = build((type, payload) => W().signAction(type, payload, p.chainId, nonce));
  const res = await fetch(p.api + req.path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req.body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendlyL1Error(data.error || data.message || 'Refused by Layer 1'));
  return String(data.action_hash || data.tx_hash || req.body.auth.action_hash || '');
}

// The node's refusal, in words a user can act on.
function friendlyL1Error(message) {
  return /sessions before spending mined|native DEX/i.test(message)
    ? 'The Layer 1 DEX opens to every wallet at block 60,000. Until then only wallets with 1,000 sessions can swap.'
    : message;
}

// The ANET Core Wallet fee (lib/wallet-fee.js) of plan `p` as a transfer of its own, sent once Layer 1 accepted what
// it pays for: `nonce` is the transfer's next nonce when the caller knows it (nonce + 1 after an ANET transfer).
async function payWalletFee(p, subject, what, nonce, el = 'sc-info') {
  if (!p.plan.walletFee) return;
  try {
    const n = nonce != null ? nonce : await nextNonce(W().currentAddress());
    sameL1(p);
    const feeTx = W().signTransfer({
      to: AnetWalletFee.FEE_WALLET, amountAnts: p.plan.walletFee, nonce: n, feeAnts: p.fee, chainId: p.chainId,
      payload: { memo: AnetWalletFee.memo(subject) },
    });
    report(`ANET Core Wallet fee: ${anetText(p.plan.walletFee)}.`, await broadcastAnet(feeTx), el);
  } catch (e) {
    report(`The ANET Core Wallet fee was not sent (${e.message || 'refused'}). Your ${what} is not affected.`, '', el);
  }
}

async function reviewSendEvm() {
  const chain = evmChain(), token = sendToken(), from = K().evmAddress();
  const to = $('send-to').value.trim();
  $('send-info').textContent = ''; $('send-info').className = 'info';
  if (!EVM().isAddress(to)) return sendError('Enter a valid 0x address.');
  let amount;
  try { amount = EVM().parseUnits($('send-amount').value, token ? token.decimals : 18); } catch (e) { return sendError(e.message); }
  if (amount <= 0n) return sendError('Enter an amount.');
  const tx = token
    ? { from, to: token.address, value: '0x0', data: EVM().encodeTransfer(to, amount) }
    : { from, to, value: EVM().toHex(amount), data: '0x' };
  const btn = $('send-btn'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const prep = await EVM().prepareTx(chain.id, tx);
    if (prep.request.gasLimit == null) throw new Error(`This transfer would fail: ${prep.estimateError}`);
    const sym = token ? token.symbol : chain.symbol;
    sendPlan = { kind: 'evm', chain, to, sym, amountText: EVM().formatUnits(amount, token ? token.decimals : 18, 8), prep, sender: from };
    showSendConfirm();
  } catch (e) {
    sendError(e.message || 'Send failed');
  } finally { btn.disabled = false; btn.textContent = 'Review'; }
}

// ANET L1: Send moves spendable ANET only, and the fees come from it too, so the wallet fee can always follow.
async function reviewSendAnet() {
  $('send-info').textContent = ''; $('send-info').className = 'info';
  const amountAnts = toAnts($('send-amount').value);
  if (!amountAnts) return sendError('Enter an amount in ANET (up to 8 decimals).');
  const btn = $('send-btn'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    const target = await resolveRecipient($('send-to').value);
    FEE_INFO = await AnetNetworkFee.load(API_BASE);
    const fee = AnetNetworkFee.transferFeeAnts(FEE_INFO);
    const plan = AnetWalletFee.plan(W().currentAddress(), amountAnts, fee);
    const spendable = await spendableAnts(W().currentAddress());
    if (plan.total > spendable) {
      throw new Error(`Not enough spendable ANET. With fees this send needs ${anetText(plan.total)}; you have ${anetText(spendable)}.`);
    }
    sendPlan = { kind: 'anet', ...l1Here(), target, amountAnts, fee, plan };
    showSendConfirm();
  } catch (e) {
    sendError(e.message || 'Send failed');
  } finally { btn.disabled = false; btn.textContent = 'Review'; }
}

// An ANRC-20 token: the token transfer (an action with the network fee), then the wallet fee, both paid in ANET.
async function reviewSendToken(symbol) {
  $('send-info').textContent = ''; $('send-info').className = 'info';
  let decimals;
  try { decimals = await signingDecimals(symbol); } catch (e) { return sendError(e.message); }
  const amount = AnetL1.toUnits($('send-amount').value, decimals);
  if (!amount) return sendError(`Enter an amount of ${symbol} (up to ${decimals} decimals).`);
  const btn = $('send-btn'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    const target = await resolveRecipient($('send-to').value);
    if (target.to === W().currentAddress()) throw new Error('Send the token to another address.');
    FEE_INFO = await AnetNetworkFee.load(API_BASE);
    const fee = AnetNetworkFee.transferFeeAnts(FEE_INFO);
    const plan = AnetWalletFee.plan(W().currentAddress(), 0, fee);
    await checkTokenSend(symbol, amount, plan, decimals);
    sendPlan = { kind: 'token', ...l1Here(), target, symbol, decimals, amount, fee, plan };
    showSendConfirm();
  } catch (e) {
    sendError(e.message || 'Send failed');
  } finally { btn.disabled = false; btn.textContent = 'Review'; }
}

// The token and the ANET for the fees, read now.
async function checkTokenSend(symbol, amount, plan, decimals) {
  const addr = W().currentAddress();
  const [units, spendable] = await Promise.all([tokenUnitsNow(addr, symbol), spendableAnts(addr)]);
  if (BigInt(amount) > units) throw new Error(`Not enough ${symbol}: you have ${AnetL1.fromUnits(units, decimals)}.`);
  if (plan.total > spendable) throw new Error(`Not enough spendable ANET for the fees: they need ${anetText(plan.total)}; you have ${anetText(spendable)}.`);
}

function showSendConfirm() {
  const p = sendPlan;
  let rows;
  if (p.kind === 'anet') {
    $('sc-amount').textContent = anetText(p.amountAnts);
    $('sc-to').textContent = `to ${p.target.name || shortAddr(p.target.to)}`;
    rows = [
      ['Network', l1Name()],
      ['To', p.target.name ? `${p.target.name}\n${p.target.to}` : p.target.to],
      ['Amount', anetText(p.amountAnts)],
      ['Network fee', p.plan.walletFee ? `${anetText(p.plan.networkFees)}\n2 transfers` : anetText(p.plan.networkFees)],
      ...(p.plan.walletFee ? [['ANET Core Wallet fee', anetText(p.plan.walletFee)]] : []),
      ['Total', anetText(p.plan.total), 'total'],
    ];
  } else if (p.kind === 'token') {
    const amount = `${AnetL1.fromUnits(p.amount, p.decimals)} ${p.symbol}`;
    $('sc-amount').textContent = amount;
    $('sc-to').textContent = `to ${p.target.name || shortAddr(p.target.to)}`;
    rows = [
      ['Network', l1Name()],
      ['To', p.target.name ? `${p.target.name}\n${p.target.to}` : p.target.to],
      ['Amount', amount],
      ['Network fee', p.plan.walletFee ? `${anetText(p.plan.networkFees)}\ntoken transfer + fee transfer` : anetText(p.plan.networkFees)],
      ...(p.plan.walletFee ? [['ANET Core Wallet fee', anetText(p.plan.walletFee)]] : []),
      ['Fees total', anetText(p.plan.total), 'total'],
    ];
  } else {
    $('sc-amount').textContent = `${p.amountText} ${p.sym}`;
    $('sc-to').textContent = `to ${shortAddr(p.to)}`;
    rows = [
      ['Network', p.chain.name],
      ['To', p.to],
      ['Amount', `${p.amountText} ${p.sym}`],
      ['Network fee', `≈ ${EVM().formatUnits(p.prep.feeWei, 18, 8)} ${p.chain.symbol}\nat most`],
    ];
  }
  const dl = $('sc-rows');
  dl.textContent = '';
  rows.forEach(([k, v, cls]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    if (cls) { dt.className = cls; dd.className = cls; }
    dl.append(dt, dd);
  });
  $('sc-fee-note').hidden = !((p.kind === 'anet' || p.kind === 'token') && p.plan.walletFee);
  toggleTip('tip-sc-fee', false);
  $('sc-info').textContent = ''; $('sc-info').className = 'info';
  const similar = lookAlike(p.kind === 'evm' ? p.to : p.target.to);
  $('sc-poison').hidden = !similar;
  $('sc-poison-ack').checked = false;
  $('sc-poison-text').textContent = similar ? `Look-alike address: it starts and ends like ${similar}, which you used before, but it is different.` : '';
  $('sc-buttons').hidden = false;
  $('sc-ok').disabled = !!similar; $('sc-cancel').disabled = false;
  $('sc-done').hidden = true;
  show('view-send-confirm');
}

/* Look-alike addresses (S10): scammers send dust from an address that starts and ends like one you used, so that it
   is copied from your history. Known: this wallet's accounts and the last 50 addresses it sent to. */
const RECIPIENTS_KEY = 'acw:recipients';
let knownRecipients = [];
async function loadRecipients() {
  try { const list = (await chrome.storage.local.get(RECIPIENTS_KEY))[RECIPIENTS_KEY]; knownRecipients = Array.isArray(list) ? list : []; } catch (_) {}
}
async function rememberRecipient(addr) {
  const a = String(addr || '').trim();
  if (!a) return;
  knownRecipients = [a, ...knownRecipients.filter((x) => String(x).toLowerCase() !== a.toLowerCase())].slice(0, 50);
  try { await chrome.storage.local.set({ [RECIPIENTS_KEY]: knownRecipients }); } catch (_) {}
}
// A known address with the same first and last 4 characters as `addr` but not `addr` itself, else ''.
function lookAlike(addr) {
  const core = (a) => String(a || '').trim().toLowerCase().replace(/^(0x|anet)/, '');
  const c = core(addr);
  if (c.length < 12) return '';
  const own = K() && K().accounts ? K().accounts().flatMap((a) => [a.address, a.evm]) : [];
  return [...own, ...knownRecipients].filter(Boolean).find((k) => {
    const x = core(k);
    return x !== c && x.length === c.length && x.slice(0, 4) === c.slice(0, 4) && x.slice(-4) === c.slice(-4);
  }) || '';
}

// One line of a result, with the transaction on AnetScan when there is one (Send's screen unless `el`).
function report(text, hash, el = 'sc-info') {
  const line = document.createElement('p');
  line.textContent = hash ? `${text} ` : text;
  if (hash) {
    const link = document.createElement('a');
    link.href = scan(`tx/${encodeURIComponent(hash)}`); link.target = '_blank'; link.rel = 'noopener';
    link.textContent = `${hash.slice(0, 12)}…`;
    line.appendChild(link);
  }
  $(el).appendChild(line);
}

// The transfer, then (nonce + 1) the ANET Core Wallet fee: the fee is signed and sent only once Layer 1 has accepted
// the transfer, so a refused transfer never pays it.
async function confirmSendAnet() {
  const p = sendPlan, info = $('sc-info');
  let sent = '';
  $('sc-ok').disabled = true; $('sc-cancel').disabled = true;
  info.className = 'info'; info.textContent = 'Signing on this device…';
  signing = true;
  try {
    sameL1(p);
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    if (p.target.name && (await resolveRecipient(p.target.name)).to !== p.target.to) {
      throw new Error(`${p.target.name} now points to a different wallet. Cancel and review the send again.`);
    }
    // Checked again here: what Review read may have changed, and the fee must still be covered after the transfer.
    if (p.plan.total > await spendableAnts(W().currentAddress())) {
      throw new Error('Your spendable ANET changed and no longer covers this send with its fees. Cancel and review it again.');
    }
    const nonce = await nextNonce(W().currentAddress());
    sameL1(p);
    const signed = W().signTransfer({ to: p.target.to, amountAnts: p.amountAnts, nonce, feeAnts: p.fee, chainId: p.chainId });
    info.textContent = 'Sending to A Network Layer 1…';
    sent = await broadcastAnet(signed);
    $('sc-buttons').hidden = true;
    info.className = 'info ok'; info.textContent = '';
    report(`Sent ${anetText(p.amountAnts)} to ${p.target.name || shortAddr(p.target.to)}. Pending until the next block.`, sent);
    rememberRecipient(p.target.to);
    await payWalletFee(p, sent, 'transfer', nonce + 1);
    toast('Transfer submitted', 'ok');
    $('send-to').value = ''; $('send-amount').value = '';
  } catch (e) {
    if (!sent) { info.className = 'info err'; info.textContent = e.message || 'Send failed'; $('sc-ok').disabled = false; $('sc-cancel').disabled = false; return; }
  } finally { signing = false; }
  $('sc-done').hidden = false;
}

// The ANRC-20 transfer (signed anrc20_transfer), then the wallet fee once Layer 1 accepted it.
async function confirmSendToken() {
  const p = sendPlan, info = $('sc-info');
  let sent = '';
  $('sc-ok').disabled = true; $('sc-cancel').disabled = true;
  info.className = 'info'; info.textContent = 'Signing on this device…';
  signing = true;
  try {
    sameL1(p);
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    if (p.target.name && (await resolveRecipient(p.target.name)).to !== p.target.to) {
      throw new Error(`${p.target.name} now points to a different wallet. Cancel and review the send again.`);
    }
    await checkTokenSend(p.symbol, p.amount, p.plan, p.decimals);
    FEE_INFO = await AnetNetworkFee.load(p.api);
    info.textContent = 'Sending to A Network Layer 1…';
    sent = await sendL1Action(p, (sign) => AnetL1.tokenTransfer(sign, { to: p.target.to, symbol: p.symbol, amount: p.amount }, FEE_INFO)) || 'sent';
    $('sc-buttons').hidden = true;
    info.className = 'info ok'; info.textContent = '';
    report(`Sent ${AnetL1.fromUnits(p.amount, p.decimals)} ${p.symbol} to ${p.target.name || shortAddr(p.target.to)}. Pending until the next block.`, sent === 'sent' ? '' : sent);
    rememberRecipient(p.target.to);
    await payWalletFee(p, `${p.symbol} ${sent}`, 'token transfer');
    toast('Token transfer submitted', 'ok');
    $('send-to').value = ''; $('send-amount').value = '';
  } catch (e) {
    if (!sent) { info.className = 'info err'; info.textContent = e.message || 'Send failed'; $('sc-ok').disabled = false; $('sc-cancel').disabled = false; return; }
  } finally { signing = false; }
  $('sc-done').hidden = false;
}

async function confirmSendEvm() {
  const p = sendPlan, info = $('sc-info');
  let sent = false;
  $('sc-ok').disabled = true; $('sc-cancel').disabled = true;
  info.className = 'info'; info.textContent = 'Signing on this device…';
  signing = true;
  try {
    sameEvmSender(p);
    p.prep.request.nonce = Number(BigInt(await EVM().rpc(p.chain.id, 'eth_getTransactionCount', [p.sender, 'pending'])));
    sameEvmSender(p);
    const hash = await K().broadcast(p.chain.id, await K().signTransaction(p.prep.request));
    sent = true;
    AnetEvmHistory.record(p.chain.id, { hash, from: K().evmAddress(), title: 'Sent', detail: `${p.amountText} ${p.sym} to ${shortAddr(p.to)}` });
    rememberRecipient(p.to);
    $('sc-buttons').hidden = true;
    info.className = 'info ok'; info.textContent = `Sent ${p.amountText} ${p.sym}. `;
    info.appendChild(txLink(p.chain.id, hash));
    toast('Transaction sent', 'ok');
    $('send-to').value = ''; $('send-amount').value = '';
  } catch (e) {
    if (!sent) { info.className = 'info err'; info.textContent = e.message || 'Send failed'; $('sc-ok').disabled = false; $('sc-cancel').disabled = false; return; }
  } finally { signing = false; }
  $('sc-done').hidden = false;
}

// A transaction's link on its network's explorer.
function txLink(chainId, hash) {
  const link = document.createElement('a');
  link.href = EVM().explorerTx(chainId, hash); link.target = '_blank'; link.rel = 'noopener';
  link.textContent = `${hash.slice(0, 18)}… on ${EVM().CHAINS[chainId].explorerName}`;
  return link;
}

// The receipt of a transaction, or null when it is not mined within about 90 seconds.
async function waitReceipt(chainId, hash) {
  for (let i = 0; i < 30; i++) {
    const receipt = await EVM().rpc(chainId, 'eth_getTransactionReceipt', [hash]).catch(() => null);
    if (receipt) return receipt;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  return null;
}

/* ── swap on the EVM networks: BNB Smart Chain through A Network's fee router (lib/swap.js), the KyberSwap networks
   through KyberSwap's router (lib/kyber.js), both with the A Network fee of 0.875 % ── */
const S = () => window.AnetSwap;
let swapPlan = null; // what the confirm screen signs
let swapTimer = 0;
let swapSeq = 0;
// How the shown EVM network swaps: 'router' (BNB Smart Chain), 'kyber', or '' (it does not).
const evmSwapKind = () => (!isEvm() ? '' : net === '56' ? 'router' : KY() && KY().supports(Number(net)) ? 'kyber' : '');
const canSwap = () => !isEvm() || !!evmSwapKind();
// The fee router's assets (BNB and its tokens), else the network's coin and tokens, imported ones too.
const swapAssets = () => (evmSwapKind() === 'router' ? S().assets() : [{ symbol: evmChain().symbol, address: null, decimals: 18 }, ...chainTokens(evmChain())]);
const swapAsset = (id) => swapAssets()[Number($(id).value)];
const units = (v, asset) => `${EVM().formatUnits(v, asset.decimals, 8)} ${asset.symbol}`;
const coin = (wei, chain = evmChain()) => `${EVM().formatUnits(wei, 18, 8)} ${chain.symbol}`;
const impactText = (pct) => (pct == null ? '—' : pct < 0.01 ? '<0.01 %' : `${pct.toFixed(2)} %`);

function openSwap() {
  if (!isEvm()) return openL1Swap();
  const kind = evmSwapKind();
  if (!kind) return toast('Swap is not available on this network.', 'err');
  swapLabels(kind);
  const assets = swapAssets();
  ['swap-from', 'swap-to'].forEach((id, i) => {
    const sel = $(id);
    sel.textContent = '';
    assets.forEach((a, n) => {
      const o = document.createElement('option'); o.value = String(n); o.textContent = a.symbol; sel.appendChild(o);
    });
    sel.value = String(Math.min(i, assets.length - 1)); // the coin → the first token
  });
  $('swap-amount').value = '';
  $('swap-info').textContent = '';
  show('view-swap');
  pickLogos();
  setSwapUsd(false);
  loadPrices().then(() => updateSwapUsd());
  renderSwapQuote();
}

/* Swap in US dollars: on an EVM network with a price for the asset paid, the token amount follows the dollar amount at
   the current price. The quote, minimum and fees on Review stay in token units, exactly as signed. */
let swapInUsd = false;
function swapPrice() {
  if (!isEvm() || onTestNetwork() || !PX()) return null;
  const p = PX().priceOf(PRICES, swapAsset('swap-from').symbol);
  return p && p.usd != null ? p : null;
}
function updateSwapUsd(e) {
  const p = swapPrice();
  if (!p && swapInUsd) { setSwapUsd(false); return; }
  $('swap-usd-toggle').hidden = !p;
  if (!p) { $('swap-usd-note').hidden = true; return; }
  const from = swapAsset('swap-from');
  if (swapInUsd && e && e.target && e.target.id === 'swap-usd') {
    const usd = Number($('swap-usd').value);
    const d = Math.min(from.decimals, 8); // rounded down: never more than the dollars typed
    $('swap-amount').value = usd > 0 ? (Math.floor((usd / p.usd) * 10 ** d) / 10 ** d).toFixed(d).replace(/\.?0+$/, '') : '';
  }
  const amount = Number($('swap-amount').value), note = $('swap-usd-note');
  note.textContent = !(amount > 0) ? '' : swapInUsd
    ? `= ${$('swap-amount').value} ${from.symbol} at ${PX().fmtPrice(p.usd)}${p.stale ? ' (price may be out of date)' : ''}`
    : `≈ ${PX().fmtUsd(amount * p.usd)}`;
  note.hidden = !note.textContent;
}
function setSwapUsd(on) {
  const p = on ? swapPrice() : null;
  swapInUsd = !!(on && p);
  const amount = Number($('swap-amount').value);
  if (swapInUsd) $('swap-usd').value = amount > 0 ? (amount * p.usd).toFixed(2) : '';
  $('swap-usd').hidden = !swapInUsd; $('swap-amount').hidden = swapInUsd;
  $('swap-usd-toggle').textContent = swapInUsd ? 'Token' : 'USD';
  $('swap-usd-toggle').setAttribute('aria-label', swapInUsd ? 'Enter the amount in tokens' : 'Enter the amount in US dollars');
  updateSwapUsd();
}

function refreshSwap(e) {
  if (!isEvm() && e && e.target && e.target.id !== 'swap-amount') l1SwapPair(e.target.id);
  if (swapInUsd && e && e.target && e.target.id === 'swap-from') setSwapUsd(true); // the dollars stay, the token amount follows
  else updateSwapUsd(e);
  pickLogos();
  clearTimeout(swapTimer); swapTimer = setTimeout(renderSwapQuote, 400);
}

function swapOrder() {
  const from = swapAsset('swap-from'), to = swapAsset('swap-to');
  return { kind: evmSwapKind(), chainId: Number(net), from, to, amountIn: EVM().parseUnits($('swap-amount').value, from.decimals) };
}
const evmQuote = (o) => (o.kind === 'kyber' ? KY().quote(o.chainId, o) : S().quote(o));

// What to sign next for a quoted swap: the exact approval when the router's allowance is short (step 1 of 2), else
// the swap itself (KyberSwap builds it now). Checks the balances and that the transaction would not fail.
async function planSwap(order, q) {
  const { from, to, amountIn } = order, owner = K().evmAddress(), chain = EVM().CHAINS[order.chainId], kyber = order.kind === 'kyber';
  if ((await evmAvailable(chain, from.address ? from : null)) < amountIn) throw new Error(`Not enough ${from.symbol}.`);
  const needsApproval = !!from.address && (await (kyber ? KY().allowance(chain.id, from, owner) : S().allowance(from, owner))) < amountIn;
  let tx, until;
  if (needsApproval) tx = kyber ? KY().approveTx(from, amountIn) : S().approveTx(from, amountIn);
  else if (kyber) { tx = await KY().build(chain.id, q, owner); until = BigInt(tx.deadline); }
  else { until = S().deadline(); tx = S().swapTx({ from, to, amountIn, amountOutMin: q.minOut, deadline: until }); }
  const prep = await EVM().prepareTx(chain.id, { from: owner, to: tx.to, value: EVM().toHex(tx.value), data: tx.data });
  if (prep.request.gasLimit == null) throw new Error(`This ${needsApproval ? 'approval' : 'swap'} would fail: ${prep.estimateError}`);
  const swapGas = !kyber ? S().SWAP_GAS : /^\d+$/.test(String(q.summary.gas)) ? BigInt(q.summary.gas) : KY().SWAP_GAS;
  const gasWei = prep.feeWei + (needsApproval ? swapGas * (prep.request.maxFeePerGas || prep.request.gasPrice) : 0n);
  if (prep.balanceWei < (from.address ? 0n : amountIn) + gasWei) throw new Error(`Not enough ${chain.symbol} for the network fee.`);
  return { ...order, q, tx, needsApproval, until, prep, gasWei, sender: owner };
}

async function renderSwapQuote() {
  if (!isEvm()) return renderL1Quote();
  const seq = ++swapSeq;
  const from = swapAsset('swap-from');
  $('swap-btn').disabled = true;
  $('swap-quote').hidden = true;
  $('swap-info').textContent = '';
  showEvmAvailable('swap-avail', from.address ? from : null);
  if (!(parseFloat($('swap-amount').value) > 0)) return;
  try {
    const order = swapOrder();
    const q = await evmQuote(order);
    if (seq !== swapSeq) return;
    $('sq-out').textContent = '≈ ' + units(q.out, order.to);
    $('sq-min').textContent = units(q.minOut, order.to);
    $('sq-impact').textContent = impactText(q.impact);
    $('sq-impact').className = q.impact > 3 ? 'warn' : '';
    $('sq-fee').textContent = units(q.fee, from);
    $('sq-gas').textContent = '…';
    $('swap-quote').hidden = false;
    if (order.kind === 'kyber') { // KyberSwap's estimate; the transaction is built and checked on Review
      if ((await evmAvailable(evmChain(), from.address ? from : null)) < order.amountIn) throw new Error(`Not enough ${from.symbol}.`);
      if (seq !== swapSeq) return;
      $('sq-gas').textContent = q.gasWei == null ? '—' : '≈ ' + coin(q.gasWei);
      $('swap-btn').disabled = false;
      return;
    }
    const plan = await planSwap(order, q);
    if (seq !== swapSeq) return;
    $('sq-gas').textContent = '≈ ' + coin(plan.gasWei);
    $('swap-btn').disabled = false;
  } catch (e) {
    if (seq !== swapSeq) return;
    $('sq-gas').textContent = '—';
    $('swap-info').textContent = e.message || 'No quote';
  }
}

// All of a token; the network's coin less the gas of two swaps at today's price.
async function swapMax() {
  if (!isEvm()) return l1SwapMax();
  const from = swapAsset('swap-from'), chain = evmChain(), gas = evmSwapKind() === 'kyber' ? KY().SWAP_GAS : S().SWAP_GAS;
  try {
    let v = await evmAvailable(chain, from.address ? from : null);
    if (!from.address) v -= 2n * gas * BigInt(await EVM().rpc(chain.id, 'eth_gasPrice', []));
    $('swap-amount').value = v > 0n ? EVM().formatUnits(v, from.decimals, 18).replace(/,/g, '') : '0';
  } catch (_) {}
  if (swapInUsd) setSwapUsd(true); else updateSwapUsd();
  renderSwapQuote();
}

// Checks the fee router (BNB Smart Chain) and quotes again, then shows what will be signed.
async function reviewSwap() {
  if (!isEvm()) return reviewL1Swap();
  const btn = $('swap-btn');
  btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const kind = evmSwapKind();
    if (!kind) throw new Error('Swap is not available on this network.');
    if (kind === 'router') {
      S().guard(Number(net));
      await S().verifyFeeRouter().catch((e) => {
        throw new Error(`Swap stopped: the A Network fee router could not be verified (${e.message}). Nothing was sent.`);
      });
    }
    const order = swapOrder();
    swapPlan = await planSwap(order, await evmQuote(order));
    showSwapConfirm(false);
  } catch (e) {
    $('swap-info').textContent = e.message;
  } finally { btn.disabled = false; btn.textContent = 'Review swap'; }
}

// A KyberSwap swap as signed: the built transaction's amounts, the A Network fee and where it goes, the router.
function kyberSwapRows(p, chain) {
  const total = p.from.address ? `${units(p.amountIn, p.from)}\n+ ≈ ${coin(p.prep.feeWei, chain)}` : `≈ ${coin(p.amountIn + p.prep.feeWei, chain)} (max)`;
  return [['Network', chain.name], ['You pay', units(p.amountIn, p.from)], ['You receive', '≈ ' + units(p.tx.out, p.to)],
    ['Minimum received', `${units(p.tx.minOut, p.to)}\n1 % slippage`], ['Price impact', impactText(p.q.impact)],
    ['A Network fee 0.875 %', `${units(p.q.fee, p.from)}\n→ treasury ${tiny(KY().TREASURY)}`], ['Route', 'KyberSwap'],
    ['Quote expires', `${new Date(p.tx.builtAt + KY().MAX_AGE_SEC * 1000).toLocaleTimeString()}\nbuilt again if older`],
    ['Router', tiny(KY().ROUTER)], ['Network fee', `≈ ${coin(p.prep.feeWei, chain)} (max)`], ['Total', total, 'total']];
}

function showSwapConfirm(step2) {
  const p = swapPlan, kyber = p.kind === 'kyber', chain = p.l1 ? null : EVM().CHAINS[p.chainId];
  const router = () => (kyber ? `KyberSwap router ${shortAddr(KY().ROUTER)}` : `A Network fee router ${shortAddr(S().FEE_ROUTER)}`);
  $('swc-title').textContent = p.needsApproval ? `Approve ${p.from.symbol}` : 'Confirm swap';
  $('swc-step').textContent = p.needsApproval
    ? `Step 1 of 2: allow ${kyber ? "KyberSwap's router" : 'the fee router'} to use exactly this amount. The swap follows.`
    : step2 ? 'Step 2 of 2: the swap.' : '';
  const rows = p.l1 ? l1SwapRows(p) : p.needsApproval
    ? [['Network', chain.name], ['Allowance', units(p.amountIn, p.from)], ['Spender', router()], ['Network fee', `≈ ${coin(p.prep.feeWei, chain)} (max)`]]
    : kyber ? kyberSwapRows(p, chain)
      : [['Network', chain.name], ['You pay', units(p.amountIn, p.from)], ['You receive', '≈ ' + units(p.q.out, p.to)], ['Minimum received', units(p.q.minOut, p.to)],
        ['Price impact', impactText(p.q.impact)], ['A Network fee 0.875 %', units(p.q.fee, p.from)], ['Contract', router()],
        ['Quote expires', new Date(Number(p.until) * 1000).toLocaleTimeString()], ['Network fee', `≈ ${coin(p.prep.feeWei, chain)} (max)`]];
  const dl = $('swc-rows');
  dl.textContent = '';
  rows.forEach(([k, v, cls]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    if (cls) { dt.className = cls; dd.className = cls; }
    dl.append(dt, dd);
  });
  $('swc-info').textContent = '';
  $('swc-buttons').hidden = false;
  $('swc-ok').disabled = false;
  $('swc-done').hidden = true;
  show('view-swap-confirm');
}

// Signs exactly what the confirm screen shows (unlocked wallet, the network it was reviewed on) and follows it on chain.
async function confirmSwap() {
  if (!(await bioConfirmed())) return toast('Not confirmed. Nothing was swapped.', 'err');
  if (swapPlan && swapPlan.l1) return confirmL1Swap();
  const p = swapPlan, id = p.chainId, chain = EVM().CHAINS[id], kyber = p.kind === 'kyber', info = $('swc-info');
  let sent = false;
  $('swc-ok').disabled = true;
  signing = true;
  try {
    if (Number(net) !== id) throw new Error('The network changed after you reviewed this. Nothing was signed: go back and review it again.');
    sameEvmSender(p);
    if (!kyber) S().guard(id);
    const old = kyber ? Date.now() - p.tx.builtAt > KY().MAX_AGE_SEC * 1000 : Date.now() / 1000 > Number(p.until) - 300;
    if (!p.needsApproval && old) throw new Error('This quote is too old. Cancel and review the swap again.');
    p.prep.request.nonce = Number(BigInt(await EVM().rpc(id, 'eth_getTransactionCount', [p.sender, 'pending'])));
    sameEvmSender(p);
    const hash = await K().broadcast(id, await K().signTransaction(p.prep.request));
    sent = true;
    if (p.needsApproval && window.AnetApprovals) {
      AnetApprovals.record({ chainId: id, token: p.from.address, spender: kyber ? KY().ROUTER : S().FEE_ROUTER, owner: K().evmAddress(), symbol: p.from.symbol, origin: 'ANET Core Wallet swap' }).catch(() => {});
    }
    AnetEvmHistory.record(id, p.needsApproval
      ? { hash, from: K().evmAddress(), title: 'Approve', detail: `${units(p.amountIn, p.from)} for ${kyber ? "KyberSwap's router" : 'the A Network fee router'}` }
      : { hash, from: K().evmAddress(), title: 'Swap', detail: `${units(p.amountIn, p.from)} → ${p.to.symbol}` });
    $('swc-buttons').hidden = true;
    const say = (text) => { info.textContent = text; info.appendChild(txLink(id, hash)); };
    say(`Sent, waiting for ${chain.name}… `);
    const receipt = await waitReceipt(id, hash);
    const ok = !!receipt && receipt.status === '0x1';
    if (p.needsApproval && ok) {
      swapPlan = await planSwap(p, await evmQuote(p));
      if (swapPlan.needsApproval) throw new Error(`The approval is confirmed, but ${chain.name} does not show it yet. Review the swap again in a moment.`);
      return showSwapConfirm(true);
    }
    if (p.needsApproval) say(receipt ? '✕ The approval failed, so the swap was not sent. ' : 'The approval is not confirmed yet, so the swap was not sent. ');
    else if (ok) say('✓ Swapped. ');
    else say(receipt ? '✕ The swap failed on chain: only the network fee was spent, no A Network fee was taken. ' : 'Sent, not confirmed yet. ');
    if (ok) toast('Swap confirmed', 'ok');
  } catch (e) {
    toast(e.message || 'Swap failed', 'err');
    if (!sent) { $('swc-ok').disabled = false; return; }
    info.append(' ' + (e.message || 'Swap failed'));
  } finally { signing = false; }
  $('swc-done').hidden = false;
}

/* ── swap on Layer 1: ANET ⇄ an ANRC-20 token through the native DEX pools (lib/anet-l1.js) ── */
let l1SwapSyms = []; // the swap selects' options: ANET, then each pool's token
const l1Sym = (s) => (s === 'ANET' && isTestnet() ? 'test ANET' : s);
const l1Amt = (units, decimals, symbol) => `${AnetL1.fromUnits(units, decimals)} ${l1Sym(symbol)}`;

async function loadPools() {
  if (l1Pools) return l1Pools;
  const api = API_BASE;
  const res = await fetch(`${api}/dex/pools`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(data)) throw new Error('The Layer 1 pools could not be read. Try again.');
  if (api === API_BASE) l1Pools = data;
  return data;
}

// The swap screen's labels and tips: A Network's fee router (BNB Smart Chain), KyberSwap or Layer 1 (pools).
const SWAP_TIPS = {
  router: ['tip-swap', 'tip-sq-min', 'tip-sq-impact', 'tip-sq-fee', 'tip-sq-gas'],
  kyber: ['tip-swap-kyber', 'tip-kyber-min', 'tip-kyber-impact', 'tip-kyber-fee', 'tip-kyber-gas'],
  l1: ['tip-swap-l1', 'tip-l1-min', 'tip-sq-impact', 'tip-l1-fee', 'tip-l1-fees'],
};
function swapLabels(kind) {
  const [swap, min, impact, fee, gas] = SWAP_TIPS[kind], l1 = kind === 'l1';
  $('swap-title').textContent = l1 ? `Swap on ${isTestnet() ? 'Testnet' : 'Layer 1'}` : `Swap on ${evmChain().name}`;
  $('swap-tip-btn').dataset.tip = swap;
  $('sq-min-tip-btn').dataset.tip = min;
  $('sq-impact-tip-btn').dataset.tip = impact;
  $('sq-fee-lbl').textContent = l1 ? 'Pool fee' : 'A Network fee 0.875 %';
  $('sq-fee-tip-btn').dataset.tip = fee;
  $('sq-gas-lbl').textContent = l1 ? 'Fees (ANET)' : 'Network fee (gas)';
  $('sq-gas-tip-btn').dataset.tip = gas;
  [...new Set([].concat(...Object.values(SWAP_TIPS)))].forEach((id) => toggleTip(id, false));
}

async function openL1Swap() {
  swapLabels('l1');
  ['swap-from', 'swap-to'].forEach((id) => { $(id).textContent = ''; });
  pickLogos();
  $('swap-amount').value = '';
  $('swap-quote').hidden = true;
  $('swap-btn').disabled = true;
  $('swap-info').textContent = 'Reading the pools…';
  show('view-swap');
  let pools;
  try {
    [pools] = await Promise.all([loadPools(), loadTokenMetadata(), FEE_INFO ? null : AnetNetworkFee.load(API_BASE).then((i) => { FEE_INFO = i; })]);
  } catch (e) { $('swap-info').textContent = e.message; return; }
  l1SwapSyms = ['ANET', ...pools.map((p) => String(p.token_symbol || '').toUpperCase()).filter(Boolean)];
  ['swap-from', 'swap-to'].forEach((id, i) => {
    const sel = $(id);
    l1SwapSyms.forEach((s, n) => { const o = document.createElement('option'); o.value = String(n); o.textContent = s; sel.appendChild(o); });
    sel.value = String(i && l1SwapSyms.length > 1 ? 1 : 0); // ANET → the first pool's token
  });
  $('swap-info').textContent = pools.length ? '' : `${l1Name()} has no pools yet.`;
  pickLogos();
  renderSwapQuote();
}

// One side is always ANET: a token picked on one side puts ANET on the other, and ANET picked twice a token.
function l1SwapPair(changed) {
  const sym = (id) => l1SwapSyms[Number($(id).value)] || 'ANET';
  if ((sym('swap-from') === 'ANET') === (sym('swap-to') === 'ANET') && l1SwapSyms.length > 1) {
    $(changed === 'swap-to' ? 'swap-from' : 'swap-to').value = sym(changed) === 'ANET' ? '1' : '0';
  }
}

// `tokenDec`: the token's signing decimals (Review); the display ones otherwise.
function l1SwapOrder(tokenDec) {
  const from = l1SwapSyms[Number($('swap-from').value)] || 'ANET', to = l1SwapSyms[Number($('swap-to').value)] || 'ANET';
  const anetToToken = from === 'ANET', symbol = anetToToken ? to : from;
  if (tokenDec == null) tokenDec = decimalsOf((tokenMetaCache || {})[symbol], symbol);
  const fromDec = anetToToken ? 8 : tokenDec, toDec = anetToToken ? tokenDec : 8;
  return { from, to, symbol, anetToToken, fromDec, toDec, amountIn: AnetL1.toUnits($('swap-amount').value, fromDec) };
}

// POST /dex/swap/quote: what the pool gives now, its fee, the 1 % minimum and the price impact.
async function l1Quote(o) {
  const res = await fetch(`${API_BASE}/dex/swap/quote`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token_symbol: o.symbol, amount_in: o.amountIn, anet_to_token: o.anetToToken }),
  });
  const q = await res.json().catch(() => ({}));
  if (!res.ok || q.amount_out == null) throw new Error(friendlyL1Error(q.error || 'Layer 1 gave no quote for this amount.'));
  return { out: AnetL1.big(q.amount_out), minOut: AnetL1.big(q.min_out_1pct_slippage), fee: AnetL1.big(q.fee_paid), impact: (Number(q.price_impact_bps) || 0) / 100 };
}

const l1SwapPlan = () => AnetWalletFee.plan(W().currentAddress(), 0, AnetNetworkFee.transferFeeAnts(FEE_INFO));

async function renderL1Quote() {
  const seq = ++swapSeq;
  $('swap-btn').disabled = true;
  $('swap-quote').hidden = true;
  if (l1SwapSyms.length < 2) return;
  const o = l1SwapOrder();
  $('swap-avail').textContent = o.anetToToken
    ? `Available: ${anetText(Number($('send-avail').dataset.ants || 0))}`
    : `Available: ${l1Amt(l1Units(o.from), o.fromDec, o.from)}`;
  $('swap-info').textContent = '';
  if (!o.amountIn) return;
  try {
    const q = await l1Quote(o);
    if (seq !== swapSeq) return;
    $('sq-out').textContent = '≈ ' + l1Amt(q.out, o.toDec, o.to);
    $('sq-min').textContent = l1Amt(q.minOut, o.toDec, o.to);
    $('sq-impact').textContent = impactText(q.impact);
    $('sq-impact').className = q.impact > 3 ? 'warn' : '';
    $('sq-fee').textContent = l1Amt(q.fee, o.fromDec, o.from);
    $('sq-gas').textContent = anetText(l1SwapPlan().total);
    $('swap-quote').hidden = false;
    $('swap-btn').disabled = false;
  } catch (e) {
    if (seq === swapSeq) $('swap-info').textContent = e.message || 'No quote';
  }
}

// All of a token; ANET less the swap's fees.
function l1SwapMax() {
  const o = l1SwapOrder();
  $('swap-amount').value = o.anetToToken
    ? (Math.max(0, Number($('send-avail').dataset.ants || 0) - l1SwapPlan().total) / ANTS_PER_ANET).toFixed(8)
    : AnetL1.fromUnits(l1Units(o.from), o.fromDec, false);
  renderSwapQuote();
}

// The DEX must be open to this wallet, and the balances must cover the swap and its fees; then a fresh quote.
async function reviewL1Swap() {
  const btn = $('swap-btn');
  btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    const o = l1SwapOrder(await signingDecimals(l1SwapOrder().symbol));
    if (!o.amountIn) throw new Error('Enter an amount.');
    const addr = W().currentAddress();
    const [account, head] = await Promise.all([l1Account(addr), fetch(`${API_BASE}/sync/head`).then((r) => r.json()).catch(() => ({}))]);
    if (head.tip_height != null && !AnetL1.dexOpen(CHAIN_ID, head.tip_height, account.sessions)) {
      throw new Error(`${friendlyL1Error('native DEX')} Layer 1 is at block ${fmt(head.tip_height, 0)}.`);
    }
    FEE_INFO = await AnetNetworkFee.load(API_BASE);
    const fee = AnetNetworkFee.transferFeeAnts(FEE_INFO), plan = l1SwapPlan();
    const needAnts = plan.total + (o.anetToToken ? Number(o.amountIn) : 0);
    const spendable = AnetVesting.balances(account).spendable;
    if (needAnts > spendable) throw new Error(`Not enough spendable ANET: this swap needs ${anetText(needAnts)} with its fees; you have ${anetText(spendable)}.`);
    if (!o.anetToToken) {
      const assets = account.asset_balances || {}, key = Object.keys(assets).find((s) => s.toUpperCase() === o.symbol);
      const have = AnetL1.big(key ? assets[key] : 0);
      if (BigInt(o.amountIn) > have) throw new Error(`Not enough ${o.symbol}: you have ${AnetL1.fromUnits(have, o.fromDec)}.`);
    }
    swapPlan = Object.assign({ l1: true, q: await l1Quote(o), fee, plan }, o, l1Here());
    showSwapConfirm(false);
  } catch (e) {
    $('swap-info').textContent = e.message;
  } finally { btn.disabled = false; btn.textContent = 'Review swap'; }
}

function l1SwapRows(p) {
  return [
    ['Network', l1Name()],
    ['You pay', l1Amt(p.amountIn, p.fromDec, p.from)],
    ['You receive', '≈ ' + l1Amt(p.q.out, p.toDec, p.to)],
    ['Minimum received', l1Amt(p.q.minOut, p.toDec, p.to)],
    ['Price impact', impactText(p.q.impact)],
    ['Pool fee', l1Amt(p.q.fee, p.fromDec, p.from)],
    ['Network fee', p.plan.walletFee ? `${anetText(p.plan.networkFees)}\nswap + fee transfer` : anetText(p.plan.networkFees)],
    ...(p.plan.walletFee ? [['ANET Core Wallet fee', anetText(p.plan.walletFee)]] : []),
    ['Fees total', anetText(p.plan.total), 'total'],
  ];
}

// The signed dex_swap (refused below the minimum), then the wallet fee once Layer 1 accepted it.
async function confirmL1Swap() {
  const p = swapPlan, info = $('swc-info');
  let sent = '';
  $('swc-ok').disabled = true;
  info.className = 'info'; info.textContent = 'Signing on this device…';
  signing = true;
  try {
    sameL1(p);
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    FEE_INFO = await AnetNetworkFee.load(p.api);
    info.textContent = 'Sending to A Network Layer 1…';
    sent = await sendL1Action(p, (sign) => AnetL1.swap(sign, {
      trader: W().currentAddress(), symbol: p.symbol, amountIn: p.amountIn, anetToToken: p.anetToToken, minOut: p.q.minOut.toString(),
    }, FEE_INFO)) || 'sent';
    $('swc-buttons').hidden = true;
    info.className = 'info ok'; info.textContent = '';
    report(`Swap sent: ${l1Amt(p.amountIn, p.fromDec, p.from)} for at least ${l1Amt(p.q.minOut, p.toDec, p.to)}. Pending until the next block.`, sent === 'sent' ? '' : sent, 'swc-info');
    await payWalletFee(p, `swap ${sent}`, 'swap', null, 'swc-info');
    toast('Swap submitted', 'ok');
  } catch (e) {
    if (!sent) { info.className = 'info err'; info.textContent = e.message || 'Swap failed'; $('swc-ok').disabled = false; return; }
  } finally { signing = false; }
  $('swc-done').hidden = false;
}

// Backup: the recovery phrase when the wallet (or the account `id`) has one, else the private key. Needs the password.
async function doReveal(id) {
  const pw = prompt('Enter your password to show your recovery phrase or key:');
  if (!pw) return;
  try {
    const { kind, secret } = await (id ? K().revealAccount(id, pw) : K().reveal(pw));
    showBackup(kind, secret, false, !!id && id !== 'main');
  } catch (e) { toast('Wrong password', 'err'); }
}

// Sites approved for ANET L1 (window.anet) and for the EVM networks (EIP-1193), each revocable.
async function openSites() {
  show('view-sites');
  const list = $('sites-list');
  const stored = await chrome.storage.local.get(['connectedSites', 'evmSites']);
  const groups = [['connectedSites', 'ANET L1'], ['evmSites', 'EVM networks']];
  const names = new Map((K() ? K().accounts() : []).flatMap((a) => [[a.address.toLowerCase(), a.name], [String(a.evm).toLowerCase(), a.name]]));
  const seenBy = (entry) => (entry && Array.isArray(entry.accounts) ? ` · ${entry.accounts.map((x) => names.get(String(x).toLowerCase()) || tiny(String(x))).join(', ')}` : '');
  list.textContent = '';
  let count = 0;
  groups.forEach(([key, label]) => {
    const sites = stored[key] || {};
    Object.keys(sites).forEach((origin) => {
      count += 1;
      const row = document.createElement('div');
      row.className = 'site-item';
      const span = document.createElement('span'); span.textContent = origin;
      const small = document.createElement('small'); small.textContent = label + seenBy(sites[origin]); span.appendChild(small);
      const btn = document.createElement('button'); btn.textContent = 'Disconnect';
      btn.addEventListener('click', async () => {
        delete sites[origin]; await chrome.storage.local.set({ [key]: sites }); openSites();
      });
      row.append(span, btn); list.appendChild(row);
    });
  });
  if (!count) {
    const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'No connected sites yet.';
    list.appendChild(p);
  }
}

/* ── accounts: switch, add, import, rename, back up, remove (lib/keyring.js) ── */
let accountId = ''; // the account on the details screen

// A color mark per address, the same everywhere the account shows.
function paintAvatar(el, address) {
  const hex = String(address || '').replace(/^(ANET|0x)/i, '');
  const hue = (i) => parseInt(hex.slice(i, i + 4) || '0', 16) % 360;
  el.style.background = `linear-gradient(135deg, hsl(${hue(0)} 72% 58%), hsl(${hue(4)} 68% 42%))`;
}

function renderAccountBadge() {
  const a = K() && K().activeAccount();
  if (!a) return;
  $('acct-name').textContent = a.name;
  $('acct-btn').title = `${a.name}: ${a.address}`;
  paintAvatar($('acct-avatar'), a.address);
}

function initAccounts() {
  $('acct-btn').addEventListener('click', openAccounts);
  $('menu-accounts').addEventListener('click', openAccounts);
  $('accounts-back').addEventListener('click', openDashboard);
  $('account-add').addEventListener('click', doAddAccount);
  $('account-import-open').addEventListener('click', openImportAccount);
  $('account-import-back').addEventListener('click', openAccounts);
  $('account-import-btn').addEventListener('click', doImportAccount);
  ['account-import-secret', 'account-import-legacy'].forEach((id) => ['input', 'change'].forEach((t) => $(id).addEventListener(t, () => secretCheck('account-import'))));
  $('account-back').addEventListener('click', openAccounts);
  $('account-name-save').addEventListener('click', saveAccountName);
  $('account-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveAccountName(); });
  [['account-copy-anet', 'account-anet'], ['account-copy-evm', 'account-evm']].forEach(([btn, id]) => $(btn).addEventListener('click', () => {
    if (!$(id).title) return;
    navigator.clipboard.writeText($(id).title);
    toast('Address copied', 'ok');
  }));
  $('account-reveal').addEventListener('click', () => doReveal(accountId));
  $('account-remove').addEventListener('click', doRemoveAccount);
}

// Every account: tap to open it, the pencil for its details. The open one is checked.
function openAccounts() {
  if (signing) return toast('Wait until the transaction is sent.', 'err');
  const list = $('accounts-list');
  list.textContent = '';
  K().accounts().forEach((a) => {
    const row = document.createElement('div'); row.className = 'asset-row acct-row';
    const pick = document.createElement('button'); pick.type = 'button'; pick.className = 'acct-pick';
    const av = document.createElement('span'); av.className = 'avatar'; paintAvatar(av, a.address);
    const text = document.createElement('span'); text.className = 'tok-text';
    const name = document.createElement('b'); name.textContent = a.name;
    if (a.kind === 'imported') { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = 'Imported'; name.appendChild(tag); }
    const sub = document.createElement('small'); sub.textContent = a.evm ? `${tiny(a.address)} · ${tiny(a.evm)}` : tiny(a.address);
    text.append(name, sub);
    pick.append(av, text);
    pick.addEventListener('click', () => switchAccount(a.id));
    row.appendChild(pick);
    if (a.active) { const mark = document.createElement('span'); mark.className = 'net-check'; mark.textContent = '✓'; mark.setAttribute('aria-label', 'Open account'); row.appendChild(mark); }
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'icon-btn'; edit.setAttribute('aria-label', `Details of ${a.name}`);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    [['viewBox', '0 0 24 24'], ['width', '17'], ['height', '17'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.8'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']].forEach(([k, v]) => svg.setAttribute(k, v));
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4');
    svg.appendChild(path); edit.appendChild(svg);
    edit.addEventListener('click', () => openAccountDetails(a.id));
    row.appendChild(edit);
    list.appendChild(row);
  });
  $('account-add').hidden = !K().canAddAccount();
  toggleTip('tip-accounts', false);
  show('view-accounts');
}

// Opens another account: balances, history and sites follow it. Nothing reviewed for the last one can be signed.
async function switchAccount(id) {
  if (signing) return toast('Wait until the transaction is sent.', 'err');
  sendPlan = null; swapPlan = null;
  try { await K().switchTo(id); } catch (e) { toast(e.message || 'That account could not be opened', 'err'); }
  openDashboard();
}

async function doAddAccount() {
  const btn = $('account-add');
  btn.disabled = true;
  try {
    sendPlan = null; swapPlan = null;
    await K().addAccount();
    toast(`${K().activeAccount().name} added`, 'ok');
    openDashboard();
  } catch (e) { toast(e.message || 'Could not add an account', 'err'); } finally { btn.disabled = false; }
}

function openImportAccount() {
  ['account-import-secret', 'account-import-name'].forEach((id) => { $(id).value = ''; });
  $('account-import-legacy').checked = false;
  secretCheck('account-import');
  $('account-import-info').className = 'info'; $('account-import-info').textContent = '';
  show('view-account-import');
}

async function doImportAccount() {
  const info = $('account-import-info'), btn = $('account-import-btn');
  let secret = $('account-import-secret').value.trim();
  if (!secret) { info.className = 'info err'; info.textContent = 'Enter a recovery phrase or a private key.'; return; }
  if (!secretCheck('account-import')) { info.className = 'info err'; info.textContent = K().inspectSecret(secret).problem; return; }
  secret = choosePhraseForm(secret);
  btn.disabled = true;
  try {
    sendPlan = null; swapPlan = null;
    await K().importAccount(secret, $('account-import-name').value, { legacy: $('account-import-legacy').checked });
    ['account-import-secret', 'account-import-name'].forEach((id) => { $(id).value = ''; });
    $('account-import-legacy').checked = false;
    secretCheck('account-import');
    toast(`${K().activeAccount().name} imported`, 'ok');
    openDashboard();
  } catch (e) { info.className = 'info err'; info.textContent = e.message || 'Import failed'; } finally { btn.disabled = false; }
}

function openAccountDetails(id) {
  const a = K().accounts().find((x) => x.id === id);
  if (!a) return openAccounts();
  accountId = id;
  $('account-name').value = a.name;
  $('account-anet').textContent = shortAddr(a.address); $('account-anet').title = a.address;
  $('account-evm').textContent = a.evm ? shortAddr(a.evm) : 'Shown once this account is open'; $('account-evm').title = a.evm || '';
  $('account-kind').textContent = a.kind === 'imported' ? (a.phrase ? 'Imported recovery phrase' : 'Imported private key')
    : a.kind === 'derived' ? `Recovery phrase · m/44'/60'/0'/0/${a.index}` : a.phrase ? 'Recovery phrase' : 'Private key';
  $('account-reveal').textContent = a.phrase ? 'Show recovery phrase' : 'Show private key';
  $('account-remove').hidden = a.kind === 'main';
  show('view-account');
}

function saveAccountName() {
  try {
    $('account-name').value = K().renameAccount(accountId, $('account-name').value);
    renderAccountBadge();
    toast('Name saved', 'ok');
  } catch (e) { toast(e.message || 'Could not save the name', 'err'); }
}

async function doRemoveAccount() {
  const a = K().accounts().find((x) => x.id === accountId);
  if (!a || a.kind === 'main') return;
  const keep = a.kind === 'imported' ? 'Keep its recovery phrase or private key: your recovery phrase does not restore it.' : 'Add account gives it back from your recovery phrase.';
  if (!confirm(`Remove ${a.name} from this device? ${keep}`)) return;
  try {
    sendPlan = null; swapPlan = null;
    await K().removeAccount(a.id);
    toast(`${a.name} removed`, 'ok');
    openAccounts();
  } catch (e) { toast(e.message || 'Could not remove the account', 'err'); }
}

/* ── menu: the wallet's places and links, Lock, and what is coming ── */
function initMenu() {
  $('menu-btn').addEventListener('click', openMenu);
  $('menu-back').addEventListener('click', openDashboard);
  $('menu-activity').addEventListener('click', () => { dashTab = 'activity'; openDashboard(); });
  $('menu-networks').addEventListener('click', openNetworks);
  $('menu-sites').addEventListener('click', openSites);
  $('menu-approvals').addEventListener('click', openApprovals);
  $('menu-portfolio').addEventListener('click', () => openPortfolio(false));
  $('portfolio-back').addEventListener('click', openMenu);
  $('pf-refresh').addEventListener('click', () => openPortfolio(true));
  $('privacy-btn').addEventListener('click', () => setPrivacy($('privacy-btn').getAttribute('aria-pressed') !== 'true'));
  $('approvals-back').addEventListener('click', openMenu);
  $('menu-settings').addEventListener('click', openSettings);
  $('menu-lock').addEventListener('click', doLock);
  $('networks-back').addEventListener('click', openMenu);
  $('networks-testnets').addEventListener('change', (e) => setShowTestnets(e.target.checked, e.target));
}

const version = () => { try { return chrome.runtime.getManifest().version; } catch (_) { return ''; } };

function openMenu() {
  $('menu-acct').textContent = ((K() && K().activeAccount()) || {}).name || '';
  $('menu-net').textContent = (networkList().find((n) => n.value === net) || {}).name || '';
  $('menu-version').textContent = version();
  toggleTip('tip-soon', false);
  show('view-menu');
}

// Every network to choose from, the current one checked, Solana to come; Show test networks below.
function openNetworks() {
  const list = $('networks-list');
  list.textContent = '';
  [...networkList(), { value: 'sol', name: 'Solana', soon: true }].forEach((n) => {
    const row = document.createElement('button'); row.type = 'button'; row.className = 'asset-row'; row.disabled = !!n.soon;
    const icon = document.createElement('span'); icon.className = 'tok';
    if (n.soon) { icon.classList.add('initials'); icon.textContent = 'SO'; } else { const img = document.createElement('img'); img.alt = ''; chainIcon(img, n.id); icon.appendChild(img); }
    const text = document.createElement('span'); text.className = 'tok-text';
    const name = document.createElement('b'); name.textContent = n.name;
    const sub = document.createElement('small'); sub.textContent = n.soon ? 'Coming soon' : n.test ? 'Test network' : n.id == null ? 'A Network Layer 1' : `Chain ID ${n.id}`;
    text.append(name, sub);
    row.append(icon, text);
    if (n.value === net) { const mark = document.createElement('span'); mark.className = 'net-check'; mark.textContent = '✓'; mark.setAttribute('aria-label', 'Current network'); row.appendChild(mark); }
    if (!n.soon) row.addEventListener('click', () => switchNetwork(n.value));
    list.appendChild(row);
  });
  $('networks-testnets').checked = showTestnets;
  show('view-networks');
}

// Show test networks (Settings or Networks): ANET Testnet and the EVM test networks in the list. Test coins have no
// value; the same accounts sign for their chain ids. Hiding them moves the wallet off a test network to ANET L1.
async function setShowTestnets(on, box) {
  if (signing) { box.checked = showTestnets; return toast('Wait until the transaction is sent.', 'err'); }
  showTestnets = !!on;
  ['testnets-toggle', 'networks-testnets'].forEach((id) => { $(id).checked = showTestnets; });
  try { await chrome.storage.local.set({ 'acw:testnets': showTestnets }); } catch (_) {}
  renderNetworks();
  if (!showTestnets && testNetwork()) await switchNetwork('anet');
  else if (currentView === 'view-networks') openNetworks();
  toast(showTestnets ? 'Test networks are in the network list' : 'Test networks hidden', 'ok');
}

/* ── faucet: test ANET from api.a-network.net for any ANET address, once a year each ── */
const FAUCET = 'https://api.a-network.net/faucet/testnet';
// The P2P Testnet's faucet on BNB Chain testnet: tUSDT, twANET and tBNB for fees, once a day per address.
const BSC_FAUCET = 'https://api.a-network.net/p2p-testnet/faucet';
const FAUCET_ERRORS = {
  invalid_address: 'Enter a valid ANET address.',
  daily_cap: "Today's test ANET is all given out. Try again tomorrow (00:00 UTC).",
  faucet_empty: 'The faucet is empty right now. Try again later.',
  not_available: 'The faucet is not available right now.',
  node_unavailable: 'The testnet does not answer. Try again in a few minutes.',
  node_refused: 'The testnet refused the transfer. Try again in a minute.',
};

async function openFaucet() {
  $('faucet-addr').value = W().currentAddress();
  $('faucet-info').textContent = ''; $('faucet-info').className = 'info';
  $('faucet-claim').disabled = false;
  toggleTip('tip-faucet', false);
  show('view-faucet');
  try {
    const res = await fetch(FAUCET);
    const f = await res.json();
    if (!res.ok || f.enabled === false) { $('faucet-note').textContent = FAUCET_ERRORS.not_available; return; }
    const amount = Number.isSafeInteger(f.amount_ants) ? anetText(f.amount_ants).replace(/ANET$/, 'test ANET') : `${f.amount_anet || 1} test ANET`;
    $('faucet-note').textContent = `${amount} per address, once a year.`;
  } catch (_) {}
}

// What the faucet answered, in words: the transfer with its AnetScan link, else why not (and when to try again).
function faucetResult(status, body) {
  const f = body && typeof body === 'object' ? body : {};
  if (status === 202 && /^(0x)?[0-9a-fA-F]{64}$/.test(f.tx_hash || '')) {
    const amount = Number.isSafeInteger(f.amount_ants) ? anetText(f.amount_ants).replace(/ANET$/, 'test ANET') : `${f.amount_anet || 1} test ANET`;
    return { ok: true, text: `${amount} sent. It arrives with the next testnet block.`, hash: f.tx_hash };
  }
  const wait = Number(f.retry_after_seconds);
  if (f.error === 'address_limit') {
    const next = wait > 0 ? new Date(Date.now() + wait * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    return { ok: false, text: `This address already got its test ANET this year.${next ? ` Next claim: ${next}.` : ''}` };
  }
  if (FAUCET_ERRORS[f.error]) return { ok: false, text: FAUCET_ERRORS[f.error] };
  if (status === 429) return { ok: false, text: `Too many requests. Try again in ${wait > 0 ? `${Math.ceil(wait / 60)} min` : 'an hour'}.` };
  if (status === 404) return { ok: false, text: FAUCET_ERRORS.not_available };
  return { ok: false, text: f.message ? String(f.message).slice(0, 200) : 'The faucet is not working right now. Try again later.' };
}

// The BNB Chain testnet claim, in words (null when it is not worth a line).
function bscFaucetResult(status, body) {
  const f = body && typeof body === 'object' ? body : {};
  if (status === 202) {
    const bnb = f.bnb_amount && f.bnb_amount !== '0' ? ` and ${f.bnb_amount} tBNB for fees` : '';
    return `1,000 tUSDT, 100 twANET${bnb} sent to your BNB Chain testnet address.`;
  }
  if (f.error === 'address_limit') return 'Your BNB Chain test tokens come once a day: try again tomorrow.';
  return f.message ? String(f.message).slice(0, 200) : null;
}

async function claimFaucet() {
  const address = $('faucet-addr').value.replace(/\s+/g, '').toUpperCase(), info = $('faucet-info'), btn = $('faucet-claim');
  info.className = 'info err';
  if (!W().isValidAddress(address)) { info.textContent = FAUCET_ERRORS.invalid_address; return; }
  btn.disabled = true;
  info.className = 'info'; info.textContent = 'Asking the faucet…';
  let r;
  // One tap, both testnets: test ANET (and TUSDT) on Layer 1, tUSDT, twANET and tBNB on BNB Chain testnet.
  let evm = '';
  try { evm = String(K().evmAddress() || '').toLowerCase(); } catch (_) { /* no BNB Chain address: Layer 1 only */ }
  const bsc = /^0x[0-9a-f]{40}$/.test(evm)
    ? fetch(BSC_FAUCET, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ evm_address: evm }) })
      .then(async (res) => bscFaucetResult(res.status, await res.json().catch(() => null)), () => null)
    : Promise.resolve(null);
  try {
    const res = await fetch(FAUCET, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address }) });
    r = faucetResult(res.status, await res.json().catch(() => null));
  } catch (_) { r = { ok: false, text: 'The faucet could not be reached. Check your connection and try again.' }; }
  const bscText = await bsc;
  info.className = r.ok || (bscText && /^1,000/.test(bscText)) ? 'info ok' : 'info err';
  info.textContent = bscText ? `${r.text} ${bscText}` : r.text;
  if (r.hash) {
    const hash = r.hash.replace(/^0x/, '').toLowerCase(), link = document.createElement('a');
    link.href = `${AnetL1.NETWORKS['anet-test'].scan}#/tx/${hash}`; link.target = '_blank'; link.rel = 'noopener';
    link.textContent = `${hash.slice(0, 12)}… on AnetScan`;
    info.append(' ', link);
    toast('Test ANET is on its way', 'ok');
  }
  btn.disabled = false;
}

/* ── settings ────────────────────────────────────────────────────── */
// Why the phone refused to turn on biometric unlock, from the storage plugin's and Android's own messages; anything
// else (a cancel, too many tries) keeps the plain message.
function bioEnableError(err) {
  const m = String((err && err.message) || err);
  if (/no PIN, pattern, password/i.test(m)) return 'Set a screen lock (PIN, pattern or password) on this phone first';
  if (/requires Android 9/i.test(m)) return 'Not available on this Android version: unlock with your password';
  if (/must be enrolled|fingerprint or face enrolled/i.test(m)) return 'On this Android version, add a fingerprint or face first';
  return 'Biometric unlock was not turned on';
}
function initSettings() {
  $('settings-back').addEventListener('click', openMenu);
  $('settings-lock').addEventListener('click', doLock);
  $('export-btn').addEventListener('click', exportAddresses);
  $('bio-toggle').addEventListener('change', async (e) => {
    const box = e.target;
    if (!box.checked) { await APP().bio('disable').catch(() => {}); toast('Biometric unlock is off', 'ok'); return; }
    const pw = window.prompt('Enter your wallet password to turn on biometric unlock.');
    try {
      if (!pw) throw new Error('cancelled');
      await K().unlock(pw); // only a password that opens this wallet is kept
    } catch (_) { box.checked = false; toast('Biometric unlock was not turned on', 'err'); return; }
    try {
      await APP().bio('enable', pw);
      toast('Biometric unlock is on', 'ok');
    } catch (err) { box.checked = false; toast(bioEnableError(err), 'err'); }
  });
  $('bio-sign-toggle').addEventListener('change', (e) => chrome.storage.local.set({ bioSign: e.target.checked }));
  $('autolock-select').addEventListener('change', async (e) => {
    const min = Number(e.target.value);
    await chrome.storage.local.set({ autoLockMin: min });
    W().setAutoLockMs(min * 60000);
    if (K()) await K().touch(true);
    toast(`Auto-lock after ${min} min`, 'ok');
  });
  $('theme-select').addEventListener('change', (e) => {
    try {
      if (e.target.value === 'system') localStorage.removeItem('acw:theme');
      else localStorage.setItem('acw:theme', e.target.value);
    } catch (_) {}
    applyTheme();
  });
  $('testnets-toggle').addEventListener('change', (e) => setShowTestnets(e.target.checked, e.target));
  // Hide tokens without balance: the Tokens tab keeps the network's coin (and ANET), and every token above 0.
  $('hidezero-toggle').addEventListener('change', async (e) => {
    hideZero = !!e.target.checked;
    try { await chrome.storage.local.set({ 'acw:hide-zero': hideZero }); } catch (_) {}
    toast(hideZero ? 'Tokens without balance are hidden' : 'All tokens are shown', 'ok');
  });
  $('reset-activity-btn').addEventListener('click', resetActivity);
}

// Reset activity: forgets the EVM transactions this wallet recorded on this device (lib/evm-history.js). The networks
// keep them: their explorers, and the history from A Network's RPC, still show them.
async function resetActivity() {
  if (!confirm('Reset activity? This clears the list of transactions this wallet sent, kept on this device. Nothing changes on any network.')) return;
  try { await chrome.storage.local.set({ [AnetEvmHistory.KEY]: {} }); } catch (_) {}
  toast('Activity reset', 'ok');
}

function applyTheme() {
  let t = null;
  try { t = localStorage.getItem('acw:theme'); } catch (_) {}
  if (t !== 'light' && t !== 'dark') t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
}

async function openSettings() {
  $('autolock-select').value = String(K() ? await K().autoLockMin() : 15);
  $('bio-row').hidden = $('bio-sign-row').hidden = !APP();
  if (APP()) {
    $('bio-toggle').checked = await bioOn();
    $('bio-sign-toggle').checked = !!(await chrome.storage.local.get('bioSign')).bioSign;
  }
  let t = 'system';
  try { t = localStorage.getItem('acw:theme') || 'system'; } catch (_) {}
  $('theme-select').value = t;
  $('testnets-toggle').checked = showTestnets;
  $('hidezero-toggle').checked = hideZero;
  $('version').textContent = `ANET Core Wallet ${version()}`;
  show('view-settings');
}

// Public addresses only: never a key or a phrase.
function exportAddresses() {
  const data = {
    wallet: 'ANET Core Wallet',
    exported: new Date().toISOString(),
    anet: { network: 'A Network Layer 1', address: W().currentAddress() },
    evm: {
      networks: EVM().CHAIN_LIST.filter((c) => !c.testnet).map((c) => `${c.name} (${c.id})`),
      address: K().evmAddress(),
      derivation: K().evmSource() === 'phrase' ? "BIP-44 m/44'/60'/0'/0/0 of the recovery phrase" : K().evmSource() === 'derived' ? `BIP-44 m/44'/60'/0'/0/${K().activeAccount().index} of the recovery phrase` : 'the same private key as the ANET address',
    },
    accounts: K().accounts().map((a) => ({ name: a.name, type: a.kind === 'main' ? 'Account 1' : a.kind, anet: a.address, evm: a.evm || null })),
  };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = 'anet-core-wallet-addresses.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Addresses exported (public only)', 'ok');
}

// The popup opens on the network it showed last; on an EVM network, the chain the sites use.
async function loadNetwork() {
  try {
    const s = await chrome.storage.local.get(['popupNet', 'evmChainId', 'acw:testnets', 'acw:hide-zero']);
    showTestnets = !!s['acw:testnets'];
    hideZero = !!s['acw:hide-zero'];
    if (s.popupNet === 'anet-test') net = showTestnets ? 'anet-test' : 'anet';
    else if (s.popupNet && s.popupNet !== 'anet') net = String(Number(s.evmChainId) || s.popupNet);
  } catch (_) {}
  if (!isEvm() && !AnetL1.NETWORKS[net]) net = 'anet';
  useL1(isEvm() ? 'anet' : net);
}

// Auto-lock (the worker ends the session) and chain switches made by a site, while the popup is open.
function watchSession() {
  if (!chrome.storage.onChanged) return;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes['acw:session'] && !changes['acw:session'].newValue && W().isUnlocked()) {
      K().lockHere();
      route();
    }
    if (area === 'local' && changes.evmChainId && isEvm() && isChainId(changes.evmChainId.newValue) && String(changes.evmChainId.newValue) !== net) {
      net = String(changes.evmChainId.newValue);
      if (W().isUnlocked()) openDashboard();
    }
  });
}

/* ── boot ────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  initOnboarding(); initUnlock(); initDashboard(); initMenu(); initAccounts(); initSettings();
  // keep the mirrored address in sync if a vault already exists
  if (W() && W().hasVault()) chrome.storage.local.set({ walletAddress: K() ? K().activeAddress() : W().vaultAddress() });
  await loadNetwork();
  AnetNetworkFee.load(API_BASE).then((info) => { FEE_INFO = info; });
  await loadUserTokens();
  await loadRecipients();
  setPrivacy(!!(await chrome.storage.local.get('acw:privacy'))['acw:privacy'], false);
  watchSession();
  if (W() && W().onLock) W().onLock(() => { bioAsked = false; route(); }); // the in-page auto-lock timer
  ['click', 'keydown'].forEach((type) => document.addEventListener(type, () => { if (K()) K().touch(); }));
  route();
});
