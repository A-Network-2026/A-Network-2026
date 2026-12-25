/**
 * ANET Core Wallet — the BNB Smart Chain and Ethereum transactions this wallet sent (Send, Swap, approvals and site
 * requests), kept on this device in chrome.storage.local under KEY so Activity links each one to its explorer.
 * Received transfers are on the explorer only.
 */
(function (root) {
  'use strict';

  const KEY = 'acw:evm-history';
  const MAX = 50; // per network, newest first
  const isHash = (h) => /^0x[0-9a-fA-F]{64}$/.test(String(h || ''));

  /** The chain's entries, newest first. */
  function list(store, chainId) {
    return (store && Array.isArray(store[chainId]) ? store[chainId] : []).filter((e) => e && isHash(e.hash));
  }

  /** A new store with `entry` ({ hash, title, detail, at }) first in the chain's list. */
  function add(store, chainId, entry) {
    if (!entry || !isHash(entry.hash)) return store || {};
    const e = { hash: entry.hash.toLowerCase(), title: String(entry.title || 'Transaction').slice(0, 40), detail: String(entry.detail || '').slice(0, 80), at: Number(entry.at) || Date.now() };
    return Object.assign({}, store, { [chainId]: [e, ...list(store, chainId).filter((x) => x.hash !== e.hash)].slice(0, MAX) });
  }

  /** Adds `entry` in chrome.storage.local; never throws: the transaction is sent either way. */
  async function record(chainId, entry) {
    try {
      const store = (await chrome.storage.local.get(KEY))[KEY] || {};
      await chrome.storage.local.set({ [KEY]: add(store, chainId, entry) });
    } catch (_) {}
  }

  root.AnetEvmHistory = { KEY, MAX, list, add, record };
})(typeof globalThis !== 'undefined' ? globalThis : this);
