/**
 * ANET Core Wallet: tokens the user imports on BNB Smart Chain and Ethereum (any ERC-20 / BEP-20 contract), kept
 * per chain in chrome.storage.local under KEY. Symbol and decimals come from the chain, never from the user.
 */
(function (root) {
  'use strict';

  const KEY = 'acw:tokens';
  const MAX = 50; // per network: every token is one more balance read when the wallet opens

  const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a || ''));
  // Shown as text only; a contract may return anything as its symbol.
  const cleanSymbol = (s) => String(s || '').replace(/[^\x21-\x7E]/g, '').slice(0, 12);
  const valid = (t) => !!t && isAddress(t.address) && cleanSymbol(t.symbol) !== '' && Number.isInteger(t.decimals) && t.decimals >= 0 && t.decimals <= 36;

  /** The imported tokens of a chain. */
  function list(store, chainId) {
    const tokens = store && Array.isArray(store[chainId]) ? store[chainId] : [];
    return tokens.filter(valid);
  }

  /**
   * Whether `address` can be imported on `chain`: { token } or { error }. Without `info` only the address and the
   * lists are checked; with `info` ({ symbol, decimals } read from the contract) and `code` (eth_getCode), the token.
   */
  function check(chain, imported, address, info, code) {
    const addr = String(address || '').trim();
    if (!isAddress(addr)) return { error: "Enter the token's contract address (0x followed by 40 characters)." };
    const same = [...chain.tokens, ...imported].find((t) => t.address.toLowerCase() === addr.toLowerCase());
    if (same) return { error: `${same.symbol} is already in your list.` };
    if (imported.length >= MAX) return { error: `You can import up to ${MAX} tokens on ${chain.name}.` };
    if (info === undefined) return {};
    if (!code || code === '0x') return { error: `There is no contract at this address on ${chain.name}.` };
    const symbol = cleanSymbol(info && info.symbol);
    const decimals = info ? info.decimals : null;
    if (!symbol || !Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
      return { error: `This contract does not answer like a token on ${chain.name} (symbol and decimals).` };
    }
    return { token: { address: addr.toLowerCase(), symbol, decimals } };
  }

  /** A new store with `token` added to the chain's list. */
  function add(store, chainId, token) {
    return { ...(store || {}), [chainId]: [...list(store, chainId), token] };
  }

  /** A new store without the chain's token at `address`. */
  function remove(store, chainId, address) {
    const a = String(address || '').toLowerCase();
    return { ...(store || {}), [chainId]: list(store, chainId).filter((t) => t.address.toLowerCase() !== a) };
  }

  root.AnetUserTokens = { KEY, MAX, list, check, add, remove };
})(typeof globalThis !== 'undefined' ? globalThis : this);
