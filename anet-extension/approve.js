/**
 * ANET Core Wallet — approval window
 * Renders a connect / sign request and, on approval, performs the signing here
 * (this extension document owns the encrypted vault). The signed result is sent
 * back to the service worker, which relays it to the requesting page. The
 * private key never leaves this context. ANET L1 requests are handled here;
 * EVM requests (ns 'evm') by approve-evm.js.
 */
'use strict';

const ANTS_PER_ANET = 100000000;
// Pinned: this wallet signs for the A Network mainnet, or for its public testnet (test ANET, no value) when the site asks
// for that chain by name (the P2P tab's Testnet). Any other chain is refused. What the node reports is checked against
// it, never adopted. A signature names its chain, so a testnet one is never valid on mainnet.
const NETWORKS = Object.freeze({
  'anet-private-mainnet-1': 'https://explorer.a-network.net',
  'anet-testnet-1': 'https://testnet.a-network.net',
});
let CHAIN_ID = 'anet-private-mainnet-1';
let API_BASE = NETWORKS[CHAIN_ID];
let chainError = ''; // the site asked for a chain this wallet does not sign for
const onTestnet = () => CHAIN_ID === 'anet-testnet-1';
const chainLabel = () => (onTestnet() ? `${CHAIN_ID} (testnet: test ANET, no value)` : CHAIN_ID);

/** The chain a site's request names (signAction, signTransfer: params.chainId); mainnet when it names none. */
function useRequestedChain(request) {
  const asked = request && request.method !== 'connect' && request.params ? request.params.chainId : undefined;
  if (asked == null) return;
  if (!Object.prototype.hasOwnProperty.call(NETWORKS, String(asked))) {
    chainError = `The site asks to sign for chain "${String(asked).slice(0, 60)}", but this wallet signs only for anet-private-mainnet-1 or anet-testnet-1. Nothing will be signed.`;
    return;
  }
  CHAIN_ID = String(asked);
  API_BASE = NETWORKS[CHAIN_ID];
}

const $ = (id) => document.getElementById(id);
const W = () => window.AnetWallet;
const reqId = new URLSearchParams(location.search).get('req');
let pending = null;
let FEE_INFO = null; // GET /network/fee; null → legacy rules
let networkError = ''; // the node reported another chain id
let nextNonce = null; // the account's next transfer nonce, when it could be read

function toast(msg, type = '') {
  const t = $('toast'); t.textContent = msg; t.className = 'toast ' + type; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3000);
}

async function checkChainId() {
  try {
    const r = await fetch(`${API_BASE}/sync/head`);
    const d = await r.json();
    if (d && d.chain_id && String(d.chain_id) !== CHAIN_ID) {
      networkError = `The node reports chain "${String(d.chain_id).slice(0, 60)}", but this wallet only signs for ${CHAIN_ID}. Nothing will be signed.`;
    }
  } catch (_) {}
}

// The page may set feeAnts (it stays a signed field); otherwise the fixed
// network fee once active, else the legacy minimum.
function transferFeeAnts(params) {
  return params.feeAnts != null ? Math.round(Number(params.feeAnts)) : AnetNetworkFee.transferFeeAnts(FEE_INFO);
}

let DECIMALS = {}; // ANRC-20 decimals of the token a signAction names, read from the node

async function loadDecimals(payload) {
  const sym = String((payload && (payload.token_symbol || payload.symbol)) || '').toUpperCase();
  if (!/^[A-Z0-9_-]{1,16}$/.test(sym) || sym === 'ANET' || sym === 'WANET') return;
  try {
    const res = await fetch(`${API_BASE}/tokens/anrc20/${encodeURIComponent(sym)}`);
    const d = await res.json();
    if (res.ok && Number.isInteger(d.decimals) && d.decimals >= 0 && d.decimals <= 18) DECIMALS = { [sym]: d.decimals };
  } catch (_) { /* shown as raw units */ }
}

// What a signAction does, read from its payload (lib/action-view.js), for the signing account.
const actionView = () => window.AnetActionView.describe(pending.params.actionType, pending.params.payload || {},
  { account: pending.account || walletAddress(), feeInfo: FEE_INFO, decimals: DECIMALS });

// Action nonces must be strictly increasing per wallet; a bare timestamp can
// repeat within a millisecond or go backwards when the clock changes.
async function nextActionNonce(wallet) {
  const key = 'lastActionNonce:' + String(wallet).toUpperCase();
  const last = Number((await chrome.storage.local.get(key))[key]) || 0;
  const nonce = Math.max(Date.now(), last + 1);
  await chrome.storage.local.set({ [key]: nonce });
  return nonce;
}

// Native transfers use the account's sequential nonce (the L1 rejects any other).
async function nextTransferNonce(wallet) {
  const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(wallet)}/activity?limit=1`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Number.isSafeInteger(data.next_nonce)) throw new Error(data.error || 'Could not read your next transaction nonce');
  return data.next_nonce;
}

// The open account, or while locked the account that unlocking opens (lib/keyring.js: one of several accounts).
const walletAddress = () => (W() && (W().isUnlocked() ? W().currentAddress() : (window.AnetKeyring ? window.AnetKeyring.activeAddress() : W().vaultAddress()))) || '';

async function loadNextNonce() {
  try { nextNonce = await nextTransferNonce(walletAddress()); } catch (_) { nextNonce = null; }
}

// A transfer request exactly as it will be signed (normalised once, so the window shows the signed values).
// `nonce` is null when the page sent none; the account's next nonce is used then.
function transferRequest(params) {
  const t = {
    to: String(params.to || '').trim().toUpperCase(),
    amountAnts: Math.round(Number(params.amountAnts || 0)),
    feeAnts: transferFeeAnts(params),
    nonce: params.nonce ? params.nonce : null,
    payload: params.payload || {},
    send: params.broadcast !== false,
    error: '',
  };
  if (!W().isValidAddress(t.to)) t.error = 'The recipient is not a valid ANET address.';
  else if (!(Number.isSafeInteger(t.amountAnts) && t.amountAnts > 0)) t.error = 'The amount must be a positive whole number of ANTS.';
  else if (!(Number.isSafeInteger(t.feeAnts) && t.feeAnts >= 0)) t.error = 'The fee is not a valid amount of ANTS.';
  else if (FEE_INFO && FEE_INFO.active && t.feeAnts !== Number(FEE_INFO.fixed_fee_ants)) {
    t.error = `The network fee is exactly ${AnetNetworkFee.describe(FEE_INFO.fixed_fee_ants)}, but the page asked for ${AnetNetworkFee.describe(t.feeAnts)}. Nothing will be signed.`;
  } else if (t.nonce != null && !(/^\d+$/.test(String(t.nonce)) && Number.isSafeInteger(Number(t.nonce)))) t.error = 'The nonce is not a whole number.';
  if (!t.error && t.nonce != null) t.nonce = Number(t.nonce);
  return t;
}

const lowerNonceError = (t) => `The page asked for nonce ${t.nonce}, below your account's next nonce ${nextNonce}. That nonce is already used, so the transaction can never be valid.`;

// A listed scam site, or a site that imitates A Network (lib/phishing.js).
const phishing = () => (window.AnetPhishing && pending ? window.AnetPhishing.check(pending.origin) : { level: '', reason: '' });

// Why this request must not be signed, or '' when it may go ahead.
function blockedReason() {
  if (pending && phishing().level === 'block') return phishing().reason;
  if (!pending || pending.method === 'connect') return '';
  if (chainError) return chainError;
  if (networkError) return networkError;
  if (pending.method === 'signAction' && !W().isValidActionType((pending.params || {}).actionType)) {
    return 'The action type is not valid (lowercase letters, digits and underscores), so nothing will be signed.';
  }
  if (pending.method === 'signAction') {
    const blocked = actionView().blocked;
    if (blocked) return blocked;
  }
  if (pending.method === 'signTransfer') {
    const t = transferRequest(pending.params);
    if (t.error) return t.error;
    if (t.nonce != null && nextNonce != null && t.nonce < nextNonce) return lowerNonceError(t);
  }
  return '';
}

// A page-chosen nonce that cannot be checked, or skips ahead of the account's next one, is shown but not refused.
function nonceWarning(t) {
  if (t.nonce == null) return '';
  if (nextNonce == null) return `The page chose nonce ${t.nonce}. Your account's next nonce could not be read, so it is unchecked.`;
  if (t.nonce > nextNonce) return `The page chose nonce ${t.nonce}, ahead of your account's next nonce ${nextNonce}. The signed transaction cannot be sent until your account reaches it.`;
  return '';
}

function transferDetails(t, addr) {
  const anet = (t.amountAnts / ANTS_PER_ANET).toFixed(8).replace(/\.?0+$/, '');
  const nonce = t.nonce == null
    ? (nextNonce == null ? "your account's next nonce (read when you approve)" : `${nextNonce} (your account's next nonce)`)
    : `${t.nonce} (chosen by the page${nextNonce == null ? '' : `; your account's next nonce is ${nextNonce}`})`;
  return [
    `From:   ${addr}`,
    `To:     ${t.to}${window.AnetWalletFee && t.to === window.AnetWalletFee.FEE_WALLET ? ' (A Network, ANET Core Wallet fee)' : ''}`,
    `Amount: ${anet} ANET (${t.amountAnts.toLocaleString('en-US')} ANTS)`,
    `Network fee: ${AnetNetworkFee.describe(t.feeAnts)}`,
    `Nonce:  ${nonce}`,
    `Chain:  ${chainLabel()}`,
    `Mode:   ${t.send ? `SIGN & SEND: broadcast to the A Network ${onTestnet() ? 'testnet' : 'L1'}` : 'SIGN ONLY: returned to the page, NOT sent by this wallet'}`,
    '',
    'Payload (signed as given):',
    JSON.stringify(t.payload, null, 2),
  ].join('\n');
}

function needsUnlock() {
  return pending && pending.method !== 'connect' && !(W() && W().isUnlocked());
}

function render() {
  const { method, params, origin } = pending;
  $('ap-origin').textContent = origin || '';
  const addr = pending.account || walletAddress(); // the account the request was made for
  let warning = '';

  if (method === 'connect') {
    $('ap-title').textContent = 'Connect to ANET Core Wallet';
    $('ap-desc').textContent = `${origin} wants to view your ANET address and balance.`;
    $('ap-details').textContent = `Account:\n${addr}`;
    $('ap-approve').textContent = 'Connect';
  } else if (method === 'signTransfer') {
    const t = transferRequest(params);
    const walletFee = !t.error && window.AnetWalletFee && t.to === window.AnetWalletFee.FEE_WALLET;
    $('ap-title').textContent = walletFee ? 'Approve ANET Core Wallet fee' : 'Approve transfer';
    $('ap-desc').textContent = walletFee
      ? `${origin} asks for the ANET Core Wallet fee: a transfer to A Network's wallet-fee address${t.send ? '.' : ', which the page sends once the step it pays for is accepted.'}`
      : t.send
        ? `${origin} is requesting a Layer-1 transfer from your wallet.`
        : `${origin} wants you to sign a Layer-1 transfer WITHOUT sending it. The signed transaction goes to the page, which can send it later.`;
    $('ap-details').textContent = t.error ? JSON.stringify(params, null, 2) : transferDetails(t, addr);
    $('ap-approve').textContent = t.send ? 'Sign & Send' : 'Sign only (not sent)';
    warning = nonceWarning(t);
  } else if (method === 'signAction') {
    // In words first (lib/action-view.js), the exact signed data under Data.
    const view = actionView();
    const rows = [...view.rows, ...(view.outflow.length ? [['Leaves your wallet', view.outflow.join('\n+ ')]] : []), ['Account', addr], ['Chain', chainLabel()]];
    const dl = $('ap-rows');
    dl.textContent = '';
    rows.forEach(([k, v]) => {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      dl.append(dt, dd);
    });
    dl.hidden = false;
    $('ap-details').hidden = true;
    $('ap-raw').hidden = false;
    $('ap-raw-data').textContent = JSON.stringify(params.payload, null, 2);
    $('ap-title').textContent = view.title;
    $('ap-desc').textContent = `${origin} asks you to sign this Layer 1 ${onTestnet() ? 'testnet ' : ''}action.`;
    $('ap-approve').textContent = 'Sign';
    warning = view.warnings.join(' ');
  } else {
    $('ap-title').textContent = 'Unknown request';
    $('ap-desc').textContent = method;
  }

  if (phishing().level === 'warn') warning = [phishing().reason, warning].filter(Boolean).join(' ');
  const blocked = blockedReason();
  const note = $('ap-warning');
  note.textContent = blocked || warning;
  note.hidden = !(blocked || warning);
  note.className = 'note ' + (blocked ? 'bad' : 'warn');
  note.style.color = blocked ? 'var(--danger)' : 'var(--warn)';
  note.style.borderColor = note.style.color;
  if (blocked) $('ap-approve').disabled = true; // never re-enabled here: approve() owns the button while it works
  $('ap-unlock').hidden = !needsUnlock();
}

// The nonce a transfer is signed with: the page's own only if it is not below the account's next one.
async function transferNonce(t, wallet) {
  if (t.nonce == null) return nextTransferNonce(wallet);
  let next = null;
  try { next = await nextTransferNonce(wallet); } catch (_) { /* unchecked; the window already said so */ }
  if (next != null && t.nonce < next) { nextNonce = next; throw new Error(lowerNonceError(t)); }
  return t.nonce;
}

// Signs only with the account the site's request was made for (lib/keyring.js may have opened another one since).
function sameAccount() {
  if (pending.account && W().currentAddress() !== pending.account) throw new Error('The wallet account changed. Reject and ask again from the site.');
}

async function approve() {
  const btn = $('ap-approve'); btn.disabled = true;
  try {
    const refused = blockedReason();
    if (refused) throw new Error(refused);
    const { method, params } = pending;
    if (needsUnlock()) {
      const pw = $('ap-pw').value;
      if (!pw) { toast('Enter your password', 'err'); btn.disabled = false; return; }
      try { await (window.AnetKeyring ? window.AnetKeyring.unlock(pw) : W().unlock(pw)); } catch (_) { toast('Wrong password', 'err'); btn.disabled = false; return; }
      render();
    }

    let result = null;

    if (method === 'signAction') {
      // Signs the payload exactly as given (pages add network_fee_ants).
      const nonce = await nextActionNonce(W().currentAddress());
      sameAccount();
      result = W().signAction(params.actionType, params.payload, CHAIN_ID, nonce);
    } else if (method === 'signTransfer') {
      const t = transferRequest(params);
      const nonce = await transferNonce(t, W().currentAddress());
      sameAccount();
      const signed = W().signTransfer({
        to: t.to,
        amountAnts: t.amountAnts,
        feeAnts: t.feeAnts,
        nonce,
        chainId: CHAIN_ID,
        payload: t.payload,
      });
      // Optionally broadcast the transfer to the L1 mempool.
      if (t.send) {
        const res = await fetch(`${API_BASE}/transactions`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(signed),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.message || 'Transaction rejected');
        signed.transaction_id = data.transaction_id || signed.tx_hash;
      }
      result = signed;
    }

    await chrome.runtime.sendMessage({ type: 'APPROVE', reqId, result });
    window.close();
  } catch (e) {
    toast(e.message || 'Failed', 'err');
    render(); // refreshes the warning (a nonce found stale, say) and keeps a refused request disabled
    if (!blockedReason()) btn.disabled = false;
  }
}

async function reject() {
  try { await chrome.runtime.sendMessage({ type: 'REJECT', reqId }); } catch (_) {}
  window.close();
}

document.addEventListener('DOMContentLoaded', async () => {
  // Opened as a web page (the site serves the extension's source), not by the extension.
  if (!globalThis.chrome?.runtime?.id) {
    $('ap-title').textContent = 'Open this from the ANET Core Wallet extension';
    $('ap-desc').textContent = '';
    $('ap-approve').hidden = true;
    return;
  }
  if (window.AnetKeyring) { try { await window.AnetKeyring.resume(); } catch (_) {} } // unlocked in the popup, before auto-lock
  pending = await chrome.runtime.sendMessage({ type: 'GET_PENDING', reqId });
  if (!pending) { $('ap-title').textContent = 'Request expired'; $('ap-desc').textContent = 'Please try again from the site.'; $('ap-approve').hidden = true; return; }
  if (pending.ns === 'evm') { window.AnetApproveEvm.start(pending, reqId); return; }
  useRequestedChain(pending);
  [FEE_INFO] = await Promise.all([AnetNetworkFee.load(API_BASE), checkChainId()]);
  if (pending.method === 'signTransfer') await loadNextNonce();
  if (pending.method === 'signAction') await loadDecimals((pending.params || {}).payload);
  render();
  $('ap-approve').addEventListener('click', approve);
  $('ap-reject').addEventListener('click', reject);
  if (!blockedReason()) $('ap-approve').disabled = false; // usable only once the request is on screen
  window.addEventListener('beforeunload', () => { chrome.runtime.sendMessage({ type: 'REJECT', reqId }).catch(() => {}); });
});
