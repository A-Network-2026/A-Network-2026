/**
 * ANET Wallet — background service worker
 *
 * Coordinates dapp requests coming from content-script ports and opens
 * approval windows for anything sensitive (connect / sign). The private key
 * NEVER touches this worker: signing happens inside the approval window (an
 * extension document that owns the encrypted vault). Only the public address
 * is mirrored into chrome.storage.local so the worker can answer reads.
 */
'use strict';

importScripts('lib/vesting.js');

const API_BASE = 'https://explorer.a-network.net';
const ANTS_PER_ANET = 100000000;
const DEFAULT_ASSET_DECIMALS = 8;

const ports = new Set();               // active content-script ports
const pending = new Map();             // reqId → { port, pageId, method, params, origin }

/* ── storage helpers ─────────────────────────────────────────────── */
function getLocal(keys) { return chrome.storage.local.get(keys); }
function setLocal(obj) { return chrome.storage.local.set(obj); }

async function connectedSites() { return (await getLocal('connectedSites')).connectedSites || {}; }
async function isConnected(origin) { return !!(await connectedSites())[origin]; }
async function addSite(origin) {
  const sites = await connectedSites(); sites[origin] = true; await setLocal({ connectedSites: sites });
}
async function removeSite(origin) {
  const sites = await connectedSites(); delete sites[origin]; await setLocal({ connectedSites: sites });
}
async function walletAddress() { return (await getLocal('walletAddress')).walletAddress || ''; }

/* ── dapp request handling ───────────────────────────────────────── */
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'anet-page') return;
  ports.add(port);
  port.onMessage.addListener((msg) => handlePageRequest(port, msg));
  port.onDisconnect.addListener(() => ports.delete(port));
});

// The page's origin as the browser reports it for the connection. The `origin` field in the message
// body comes from the page's side of the port and is never trusted.
function senderOrigin(port) {
  const sender = port.sender || {};
  if (sender.origin && sender.origin !== 'null') return sender.origin;
  try { return new URL(sender.url).origin; } catch (_) { return ''; }
}

async function handlePageRequest(port, msg) {
  const { id, method, params } = msg || {};
  const origin = senderOrigin(port);
  port._origin = origin;
  const reply = (result, error) => { try { port.postMessage({ type: 'response', id, result, error }); } catch (_) {} };

  try {
    if (!origin) throw new Error('Unknown page origin.');
    switch (method) {
      case 'getAddress': {
        const addr = await walletAddress();
        return reply((await isConnected(origin)) && addr ? addr : null);
      }
      case 'getBalance': {
        if (!(await isConnected(origin))) throw new Error('Not connected. Call anet.connect() first.');
        const addr = await walletAddress();
        if (!addr) throw new Error('No wallet available.');
        const bal = await fetchBalance(addr);
        return reply(bal);
      }
      case 'disconnect': {
        await removeSite(origin);
        broadcast(origin, 'disconnect', null);
        return reply({ ok: true });
      }
      case 'connect': {
        const addr = await walletAddress();
        if (!addr) throw new Error('No ANET wallet set up. Open the ANET Wallet extension to create one.');
        if (await isConnected(origin)) return reply({ address: addr });
        return openApproval(port, id, 'connect', { origin }, origin);
      }
      case 'signAction':
      case 'signTransfer': {
        if (!(await isConnected(origin))) throw new Error('Not connected. Call anet.connect() first.');
        if (method === 'signAction' && !validActionType((params || {}).actionType)) throw new Error('Invalid action type.');
        return openApproval(port, id, method, params || {}, origin);
      }
      default:
        throw new Error('Unsupported method: ' + method);
    }
  } catch (e) {
    reply(undefined, e.message || String(e));
  }
}

// The signed message joins its fields with '|', so an action type is a lowercase snake_case name and
// never carries one. The same rule as AnetWallet.isValidActionType (lib/anet-wallet.js), which the
// worker cannot load: it never touches a key.
function validActionType(type) { return typeof type === 'string' && /^[a-z0-9_]{1,48}$/.test(type); }

async function fetchBalance(address) {
  const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(address)}`);
  const data = await res.json().catch(() => ({}));
  // AIP-2: `ants` is what the wallet can spend now; `locked_ants` (only once AIP-2 is active) is still vesting.
  const { spendable: ants, locked } = AnetVesting.balances(data);
  const assets = await buildAssetBalanceView(data.asset_balances || {});
  const balance = { address, ants, anet: ants / ANTS_PER_ANET, assets };
  if (typeof data.locked_ants === 'number') balance.locked_ants = locked;
  return balance;
}

async function tokenMetadataBySymbol() {
  try {
    const res = await fetch(`${API_BASE}/tokens/anrc20`);
    const rows = await res.json().catch(() => []);
    return Array.isArray(rows)
      ? rows.reduce((acc, token) => {
          const symbol = String(token.symbol || '').toUpperCase();
          if (symbol) acc[symbol] = token;
          return acc;
        }, {})
      : {};
  } catch (_) {
    return {};
  }
}

async function buildAssetBalanceView(rawBalances) {
  const meta = await tokenMetadataBySymbol();
  const assets = {};
  Object.entries(rawBalances || {}).forEach(([symbolRaw, unitsRaw]) => {
    const symbol = String(symbolRaw || '').toUpperCase();
    const units = Number(unitsRaw || 0);
    if (!symbol || !Number.isFinite(units) || units <= 0) return;
    const decimals = Number(meta[symbol]?.decimals ?? (symbol === 'WANET' ? 8 : DEFAULT_ASSET_DECIMALS));
    assets[symbol] = {
      units,
      decimals,
      amount: units / Math.pow(10, decimals),
    };
  });
  return assets;
}

/* ── approval windows ────────────────────────────────────────────── */
async function openApproval(port, pageId, method, params, origin) {
  const reqId = crypto.randomUUID();
  const route = { tabId: port.sender && port.sender.tab ? port.sender.tab.id : null, frameId: (port.sender && port.sender.frameId) || 0, pageId };
  pending.set(reqId, { port, pageId, method, params, origin, route });
  // persist so the approval document and a restarted worker can still answer it
  await chrome.storage.session.set({ ['pending_' + reqId]: { method, params, origin, route } });
  chrome.windows.create({
    url: chrome.runtime.getURL(`approve.html?req=${encodeURIComponent(reqId)}`),
    type: 'popup', width: 400, height: 620, focused: true,
  });
}

// Chrome stops an idle worker after ~30 s, dropping `pending` and its ports while the
// approval window is still open; the stored route reaches the requesting tab instead.
async function pendingRequest(reqId) {
  if (pending.has(reqId)) return pending.get(reqId);
  const stored = (await chrome.storage.session.get('pending_' + reqId))['pending_' + reqId];
  return stored && stored.route ? { ...stored, pageId: stored.route.pageId } : null;
}

function replyTo(p, body) {
  const message = { type: 'response', id: p.pageId, origin: p.origin, ...body };
  if (p.port) { try { p.port.postMessage(message); return; } catch (_) {} }
  if (p.route && p.route.tabId != null) {
    chrome.tabs.sendMessage(p.route.tabId, message, { frameId: p.route.frameId }).catch(() => {});
  }
}

// Only the approval window may read or answer a request. A content script lives inside the web page
// and also reaches this listener, so the sender's URL has to be the extension's own approve.html.
const APPROVE_PAGE = chrome.runtime.getURL('approve.html');
const APPROVAL_MESSAGES = ['GET_PENDING', 'APPROVE', 'REJECT'];
function fromApprovalWindow(sender) {
  const url = String((sender && sender.url) || '');
  return url === APPROVE_PAGE || url.startsWith(APPROVE_PAGE + '?') || url.startsWith(APPROVE_PAGE + '#');
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!msg || !msg.type) return;
    if (APPROVAL_MESSAGES.includes(msg.type) && !fromApprovalWindow(sender)) {
      return sendResponse({ ok: false, error: 'Not allowed.' });
    }
    if (msg.type === 'GET_PENDING') {
      const stored = (await chrome.storage.session.get('pending_' + msg.reqId))['pending_' + msg.reqId];
      const p = pending.get(msg.reqId);
      return sendResponse(stored || (p ? { method: p.method, params: p.params, origin: p.origin } : null));
    }
    if (msg.type === 'APPROVE') {
      const p = await pendingRequest(msg.reqId);
      if (p) {
        if (p.method === 'connect') {
          await addSite(p.origin);
          const addr = await walletAddress();
          replyTo(p, { result: { address: addr } });
          broadcast(p.origin, 'connect', { address: addr });
        } else {
          replyTo(p, { result: msg.result });
        }
        await cleanup(msg.reqId);
      }
      return sendResponse({ ok: true });
    }
    if (msg.type === 'REJECT') {
      const p = await pendingRequest(msg.reqId);
      if (p) {
        replyTo(p, { error: 'User rejected the request' });
        await cleanup(msg.reqId);
      }
      return sendResponse({ ok: true });
    }
    if (msg.type === 'WALLET_CHANGED') {
      // popup unlocked/created/imported/forgot — tell the sites the user approved. A page that only made a
      // request (and was never connected) learns nothing, not even the address.
      const addr = await walletAddress();
      const sites = await connectedSites();
      ports.forEach((pt) => { if (pt._origin && sites[pt._origin]) broadcastPort(pt, 'accountsChanged', addr ? [addr] : []); });
      return sendResponse({ ok: true });
    }
  })();
  return true; // async sendResponse
});

function cleanup(reqId) {
  pending.delete(reqId);
  return chrome.storage.session.remove('pending_' + reqId);
}

function broadcast(origin, event, payload) {
  ports.forEach((pt) => { if (pt._origin === origin) broadcastPort(pt, event, payload); });
}
function broadcastPort(pt, event, payload) {
  try { pt.postMessage({ type: 'event', event, payload }); } catch (_) {}
}
