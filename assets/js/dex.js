/**
 * A Network — Native DEX
 * dex.js  |  v1.0  |  2026
 *
 * Connects to the ANET L1 chain DEX API at explorer.a-network.net
 * and connects BNB Smart Chain / Ethereum wallets: ANET Core Wallet first (EIP-6963, see evm-wallets.js),
 * any other browser wallet on request.
 */

'use strict';

/* ── Security helpers ───────────────────────── */
function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

/* ── AnetSwap Bridge Contract ───────────────── */
/**
 * Deployed contract addresses per EVM chain.
 * After running `npm run deploy:bsc` in /contracts, paste the returned address here.
 * Set to '0x' for chains where the contract is not yet deployed.
 */
const ANET_SWAP_CONTRACTS = {
  56:    '0x1A1AFE5BF1ffDB64aC10958cCe2D06B22Fb47Fb8',  // BSC mainnet
  97:    '0x',  // BSC testnet  — paste address after: npm run deploy:bsc-testnet
  1:     '0x',  // Ethereum     — future
  137:   '0x',  // Polygon      — future
  8453:  '0x',  // Base         — future
  42161: '0x',  // Arbitrum     — future
};

const ANET_SWAP_ABI = [
  { "type": "function", "stateMutability": "payable", "name": "swapNativeForAnet",
    "inputs": [{ "name": "anetRecipient", "type": "string" }], "outputs": [] },
  { "type": "function", "stateMutability": "nonpayable", "name": "swapTokenForAnet",
    "inputs": [
      { "name": "token",         "type": "address" },
      { "name": "amount",        "type": "uint256" },
      { "name": "anetRecipient", "type": "string"  }
    ], "outputs": [] },
  { "type": "function", "stateMutability": "view", "name": "tokenConfigs",
    "inputs": [{ "name": "token", "type": "address" }],
    "outputs": [
      { "name": "accepted",  "type": "bool"    },
      { "name": "minAmount", "type": "uint256" },
      { "name": "maxAmount", "type": "uint256" },
      { "name": "decimals",  "type": "uint8"   },
      { "name": "symbol",    "type": "string"  }
    ] },
  { "type": "function", "stateMutability": "view", "name": "feeBps",
    "inputs": [], "outputs": [{ "name": "", "type": "uint256" }] },
  { "type": "function", "stateMutability": "view", "name": "paused",
    "inputs": [], "outputs": [{ "name": "", "type": "bool" }] },
  { "type": "function", "stateMutability": "view", "name": "getSwapsBySender",
    "inputs": [{ "name": "sender", "type": "address" }],
    "outputs": [{ "name": "", "type": "tuple[]", "components": [
      { "name": "id",            "type": "uint256" },
      { "name": "evmSender",     "type": "address" },
      { "name": "anetRecipient", "type": "string"  },
      { "name": "tokenAddress",  "type": "address" },
      { "name": "grossAmount",   "type": "uint256" },
      { "name": "netAmount",     "type": "uint256" },
      { "name": "feePaid",       "type": "uint256" },
      { "name": "timestamp",     "type": "uint256" },
      { "name": "processed",     "type": "bool"    },
      { "name": "anetTxId",      "type": "string"  }
    ] }] },
  { "type": "event", "name": "SwapRequested",
    "inputs": [
      { "name": "id",            "type": "uint256", "indexed": true  },
      { "name": "evmSender",     "type": "address", "indexed": true  },
      { "name": "anetRecipient", "type": "string",  "indexed": false },
      { "name": "tokenAddress",  "type": "address", "indexed": false },
      { "name": "grossAmount",   "type": "uint256", "indexed": false },
      { "name": "netAmount",     "type": "uint256", "indexed": false },
      { "name": "feePaid",       "type": "uint256", "indexed": false },
      { "name": "timestamp",     "type": "uint256", "indexed": false }
    ] },
  { "type": "event", "name": "SwapProcessed",
    "inputs": [
      { "name": "id",       "type": "uint256", "indexed": true  },
      { "name": "anetTxId", "type": "string",  "indexed": false },
      { "name": "operator", "type": "address", "indexed": true  }
    ] }
];

const ERC20_ALLOWANCE_ABI = [
  { "type": "function", "stateMutability": "nonpayable", "name": "approve",
    "inputs": [{"name":"spender","type":"address"},{"name":"amount","type":"uint256"}],
    "outputs": [{"name":"","type":"bool"}] },
  { "type": "function", "stateMutability": "view", "name": "allowance",
    "inputs": [{"name":"owner","type":"address"},{"name":"spender","type":"address"}],
    "outputs": [{"name":"","type":"uint256"}] },
  { "type": "function", "stateMutability": "view", "name": "decimals",
    "inputs": [], "outputs": [{"name":"","type":"uint8"}] }
];

/* ── Constants ──────────────────────────────── */
const DEFAULT_CHAIN_API = 'https://explorer.a-network.net';
// Set only from the Advanced box. The old key could be planted by a crafted
// ?api= link, so it is dropped instead of migrated.
const CHAIN_API_OVERRIDE_KEY = 'anet:dexRpcNode';
const LEGACY_CHAIN_API_OVERRIDE_KEY = 'anet:dexApiBaseUrl';
// Same rule the chain enforces in dex::normalize_token_symbol.
const SAFE_TOKEN_SYMBOL = /^[A-Z0-9_-]{1,16}$/;

function resolveChainApiBase() {
  try {
    localStorage.removeItem(LEGACY_CHAIN_API_OVERRIDE_KEY);
    const stored = localStorage.getItem(CHAIN_API_OVERRIDE_KEY);
    if (stored && /^https:\/\//i.test(stored) && cspAllowsConnect(stored)) {
      return stored.replace(/\/+$/, '');
    }
  } catch (_) {}
  return DEFAULT_CHAIN_API;
}

// The page CSP lists the hosts it may call (connect-src); the browser blocks every other node.
function cspAllowsConnect(url) {
  try {
    const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    const match = meta && /(?:^|;)\s*connect-src\s+([^;]*)/i.exec(meta.content);
    return !!match && match[1].trim().split(/\s+/).includes(new URL(url).origin);
  } catch (_) {
    return false;
  }
}

let CHAIN_API = resolveChainApiBase();
const USING_CUSTOM_NODE = CHAIN_API !== DEFAULT_CHAIN_API;
const ANTS_PER_ANET = 100_000_000;  // 1 ANET = 10^8 ants
// Fallback L1 chain id used when signing actions. Refreshed from /sync/head at
// init so the signed `chain_id` always matches the live node.
const ANET_L1_CHAIN_ID = 'anet-private-mainnet-1';
// Native, non-custodial trading. Users connect with "Continue with A Network"
// (ANET Auth; the A Network app or ANET Core Wallet signs) or the
// extension directly; the DEX never asks for a recovery phrase or private key.
// Every action is recorded on the A Network L1. Set true to fall back to the
// deep-link "open app" flow.
const INVESTOR_WEB_VIEW_ONLY = false;
const WALLET_APP_DEEPLINK = 'anetwork://invite';
// Store listing for the visitor's platform (assets/js/app-download.js); Google Play when unknown.
const WALLET_APP_FALLBACK_URL = (window.AnetApp && (window.AnetApp.storeUrl(window.AnetApp.platform()) || window.AnetApp.PLAY_STORE)) || 'https://play.google.com/store/apps/details?id=com.anetwork.app';
const APP_WALLET_CONNECTION_KEY = 'anet:walletConnection';
const EVM_DISCONNECTED_KEY = 'anet:dex:evmDisconnected';
const LEGACY_VAULT_NOTICE_KEY = 'anet:dex:secretImportRemovedNotice';
const WALLET_PROOF_KEY = 'anet:dex:walletProof';
const ANET_AUTH_CLIENT_ID = 'anet-dex';

function isEmbeddedWebView() {
  const ua = String(navigator.userAgent || '').toLowerCase();
  return ua.includes('; wv') || ua.includes(' wv)') || ua.includes('anetwork');
}

function openWalletApp(actionLabel = 'trade') {
  const action = String(actionLabel || 'trade').trim().toLowerCase();
  if (action === 'connect' && hydrateEvmWalletFromAppConnection()) {
    setEvmUserDisconnected(false);
    toast('Wallet already connected in ANTS Browser.', 'success', 2200);
    return;
  }
  const deepLink = `${WALLET_APP_DEEPLINK}?action=${encodeURIComponent(action)}`;
  window.location.href = deepLink;
  if (!isEmbeddedWebView()) {
    // Browser fallback is only for external mobile browsers without the app.
    window.setTimeout(() => {
      if (!document.hidden) {
        window.open(WALLET_APP_FALLBACK_URL, '_blank', 'noopener');
      }
    }, 1100);
  }
}

function hydrateEvmWalletFromAppConnection() {
  try {
    const raw = localStorage.getItem(APP_WALLET_CONNECTION_KEY);
    if (!raw) return false;
    const payload = JSON.parse(raw);
    if (!payload || !payload.wallet) return false;
    state.evmWallet.address = String(payload.wallet).trim();
    state.evmWallet.chainId = parseInt(payload.chainId || 56, 10) || 56;
    state.evmWallet.balance = null;
    updateEvmWalletUI();
    return true;
  } catch (_) {
    return false;
  }
}

function initAppWalletEventHooks() {
  window.addEventListener('anet:wallet-connected', (evt) => {
    const payload = evt?.detail || {};
    if (!payload.wallet) return;
    setEvmUserDisconnected(false);
    state.evmWallet.address = String(payload.wallet).trim();
    state.evmWallet.chainId = parseInt(payload.chainId || 56, 10) || 56;
    state.evmWallet.balance = null;
    updateEvmWalletUI();
    toast('Wallet connected from app session.', 'success', 2200);
  });
}

function applyInvestorViewMode() {
  if (!INVESTOR_WEB_VIEW_ONLY) return;

  const banner = document.getElementById('investor-view-banner');
  if (banner) banner.style.display = 'block';

  const connectBtn = document.getElementById('anet-wallet-btn');
  if (connectBtn) {
    connectBtn.innerHTML = '<span class="dot"></span><span>Open Wallet App</span>';
  }

  const evmBtn = document.getElementById('evm-wallet-btn');
  if (evmBtn) {
    evmBtn.innerHTML = '<span class="dot"></span><span>Open Wallet App</span>';
    evmBtn.dataset.click = 'openWalletApp';
    evmBtn.dataset.arg = 'connect';
    evmBtn.setAttribute('aria-label', 'Open wallet app');
  }

  const coConnectBtn = document.getElementById('co-connect-btn');
  if (coConnectBtn) {
    coConnectBtn.textContent = 'Open Wallet App';
    coConnectBtn.disabled = false;
  }

  const swapBtn = document.getElementById('do-swap-btn');
  if (swapBtn) {
    swapBtn.disabled = false;
    swapBtn.textContent = 'Buy/Sell in Wallet App';
  }

  const cashoutBtn = document.getElementById('co-swap-btn');
  if (cashoutBtn) {
    cashoutBtn.disabled = false;
    cashoutBtn.textContent = 'Cashout in Wallet App';
  }

  const addLiqBtn = document.getElementById('add-liq-btn');
  if (addLiqBtn) {
    addLiqBtn.disabled = true;
    addLiqBtn.textContent = 'Liquidity via Wallet App';
    addLiqBtn.title = 'Investor web view does not allow liquidity writes.';
  }

  const createPoolBtn = document.getElementById('create-pool-btn');
  if (createPoolBtn) {
    createPoolBtn.disabled = true;
    createPoolBtn.textContent = 'Create Pool in Wallet App';
    createPoolBtn.title = 'Investor web view does not allow pool creation.';
  }
}

const EVM_CHAINS = {
  1:       { name: 'Ethereum',       symbol: 'ETH',   color: '#627EEA', rpc: 'https://cloudflare-eth.com',                      explorer: 'https://etherscan.io' },
  56:      { name: 'BNB Chain',      symbol: 'BNB',   color: '#F0B90B', rpc: 'https://bsc-dataseed.binance.org/',               explorer: 'https://bscscan.com' },
  137:     { name: 'Polygon',        symbol: 'MATIC', color: '#8247E5', rpc: 'https://polygon-rpc.com/',                        explorer: 'https://polygonscan.com' },
  8453:    { name: 'Base',           symbol: 'ETH',   color: '#0052FF', rpc: 'https://mainnet.base.org/',                       explorer: 'https://basescan.org' },
  42161:   { name: 'Arbitrum One',   symbol: 'ETH',   color: '#28A0F0', rpc: 'https://arb1.arbitrum.io/rpc',                    explorer: 'https://arbiscan.io' },
  43114:   { name: 'Avalanche',      symbol: 'AVAX',  color: '#E84142', rpc: 'https://api.avax.network/ext/bc/C/rpc',           explorer: 'https://snowtrace.io' },
  10:      { name: 'Optimism',       symbol: 'ETH',   color: '#FF0420', rpc: 'https://mainnet.optimism.io',                     explorer: 'https://optimistic.etherscan.io' },
  324:     { name: 'zkSync Era',     symbol: 'ETH',   color: '#8C8DFC', rpc: 'https://mainnet.era.zksync.io',                   explorer: 'https://explorer.zksync.io' },
  250:     { name: 'Fantom',         symbol: 'FTM',   color: '#1969FF', rpc: 'https://rpc.ftm.tools/',                          explorer: 'https://ftmscan.com' },
  25:      { name: 'Cronos',         symbol: 'CRO',   color: '#002D74', rpc: 'https://evm.cronos.org',                          explorer: 'https://cronoscan.com' },
  59144:   { name: 'Linea',          symbol: 'ETH',   color: '#61DFFF', rpc: 'https://rpc.linea.build',                         explorer: 'https://lineascan.build' },
  1101:    { name: 'Polygon zkEVM',  symbol: 'ETH',   color: '#7B3FE4', rpc: 'https://zkevm-rpc.com',                           explorer: 'https://zkevm.polygonscan.com' },
};

/* Per-chain token lists with real contract addresses.
   Used to populate the bridge token dropdown dynamically. */
const CHAIN_TOKENS = {
  1: [ // Ethereum
    { symbol: 'ETH',   name: 'Ether',            native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin',          addr: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD',        addr: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6 },
    { symbol: 'WBTC',  name: 'Wrapped Bitcoin',   addr: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', decimals: 8 },
    { symbol: 'DAI',   name: 'Dai Stablecoin',    addr: '0x6B175474E89094C44Da98b954EedeAC495271d0F', decimals: 18 },
    { symbol: 'LINK',  name: 'Chainlink',         addr: '0x514910771AF9Ca656af840dff83E8264EcF986CA', decimals: 18 },
  ],
  56: [ // BNB Chain
    { symbol: 'BNB',   name: 'BNB',               native: true,  decimals: 18 },
    { symbol: 'ANET',  name: 'A Network (BEP-20)', addr: '0x791055A7d52AA392eaE8De04250497f33807E46A', decimals: 18, bridgePrimary: true },
    { symbol: 'USDT',  name: 'Tether USD (BEP20)',addr: '0x55d398326f99059fF775485246999027B3197955', decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (BEP20)',  addr: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18 },
    { symbol: 'BTCB',  name: 'Bitcoin BEP20',     addr: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', decimals: 18 },
    { symbol: 'BUSD',  name: 'Binance USD',       addr: '0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56', decimals: 18 },
    { symbol: 'WBNB',  name: 'Wrapped BNB',       addr: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', decimals: 18 },
  ],
  137: [ // Polygon
    { symbol: 'MATIC', name: 'Polygon',            native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (PoS)',     addr: '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (PoS)',   addr: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', decimals: 6 },
    { symbol: 'WBTC',  name: 'Wrapped Bitcoin',    addr: '0x1BFD67037B42Cf73acF2047067bd4F2C47D9BfD6', decimals: 8 },
    { symbol: 'DAI',   name: 'Dai (PoS)',          addr: '0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063', decimals: 18 },
    { symbol: 'WETH',  name: 'Wrapped Ether',      addr: '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', decimals: 18 },
  ],
  8453: [ // Base
    { symbol: 'ETH',   name: 'Ether',              native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (Base)',     addr: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (Base)',   addr: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2', decimals: 6 },
    { symbol: 'DAI',   name: 'Dai (Base)',          addr: '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', decimals: 18 },
    { symbol: 'WETH',  name: 'Wrapped Ether',       addr: '0x4200000000000000000000000000000000000006', decimals: 18 },
  ],
  42161: [ // Arbitrum One
    { symbol: 'ETH',   name: 'Ether',              native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (Arbitrum)',addr: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (Arb)',   addr: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', decimals: 6 },
    { symbol: 'WBTC',  name: 'Wrapped Bitcoin',    addr: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f', decimals: 8 },
    { symbol: 'DAI',   name: 'Dai (Arbitrum)',     addr: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', decimals: 18 },
    { symbol: 'ARB',   name: 'Arbitrum Token',     addr: '0x912CE59144191C1204E64559FE8253a0e49E6548', decimals: 18 },
  ],
  43114: [ // Avalanche
    { symbol: 'AVAX',  name: 'Avalanche',          native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (Avax)',    addr: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (Avax)',  addr: '0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7', decimals: 6 },
    { symbol: 'WBTC',  name: 'Wrapped Bitcoin',    addr: '0x50b7545627a5162F82A992c33b87aDc75187B218', decimals: 8 },
    { symbol: 'DAI',   name: 'Dai.e (Avax)',       addr: '0xd586E7F844cEa2F87f50152665BCbc2C279D8d70', decimals: 18 },
  ],
  10: [ // Optimism
    { symbol: 'ETH',   name: 'Ether',              native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (Optimism)',addr: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (OP)',    addr: '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', decimals: 6 },
    { symbol: 'DAI',   name: 'Dai (Optimism)',     addr: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', decimals: 18 },
    { symbol: 'OP',    name: 'Optimism Token',     addr: '0x4200000000000000000000000000000000000042', decimals: 18 },
    { symbol: 'WBTC',  name: 'Wrapped Bitcoin',    addr: '0x68f180fcCe6836688e9084f035309E29Bf0A2095', decimals: 8 },
  ],
  324: [ // zkSync Era
    { symbol: 'ETH',   name: 'Ether',              native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (zkSync)',  addr: '0x3355df6D4c9C3035724Fd0e3914dE96A5a83aaf', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (zkSync)',addr: '0x493257fD37EDB34451f62EDf8D2a0C418852bA4c', decimals: 6 },
    { symbol: 'WBTC',  name: 'Wrapped Bitcoin',    addr: '0xBBeB516fb02a01611cBBE0453Fe3c580D7281011', decimals: 8 },
  ],
  250: [ // Fantom
    { symbol: 'FTM',   name: 'Fantom',             native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (Fantom)',  addr: '0x04068DA6C83AFCFA0e13ba15A6696662335D5B75', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (FTM)',   addr: '0x049d68029688eAbF473097a2fC38ef61633A3C7A', decimals: 6 },
    { symbol: 'WBTC',  name: 'Wrapped Bitcoin',    addr: '0x321162Cd933E2Be498Cd2267a90534A804051b11', decimals: 8 },
    { symbol: 'DAI',   name: 'Dai (Fantom)',       addr: '0x8D11eC38a3EB5E956B052f67Da8Bdc9bef8Abf3E', decimals: 18 },
  ],
  25: [ // Cronos
    { symbol: 'CRO',   name: 'Cronos',             native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (CRC20)',   addr: '0xc21223249CA28397B4B6541dfFaEcC539BfF0c59', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (CRC20)', addr: '0x66e428c3f67a68878562e79A0234c1F83c208770', decimals: 6 },
    { symbol: 'WBTC',  name: 'Wrapped Bitcoin',    addr: '0x062E66477Faf219F25D27dCED647BF57C3107d52', decimals: 8 },
  ],
  59144: [ // Linea
    { symbol: 'ETH',   name: 'Ether',              native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (Linea)',   addr: '0x176211869cA2b568f2A7D4EE941E073a821EE1ff', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (Linea)', addr: '0xA219439258ca9da29E9Cc4cE5596924745e12B93', decimals: 6 },
  ],
  1101: [ // Polygon zkEVM
    { symbol: 'ETH',   name: 'Ether',              native: true,  decimals: 18 },
    { symbol: 'USDC',  name: 'USD Coin (zkEVM)',   addr: '0xA8CE8aee21bC2A48a5EF670afCc9274C7bbbC035', decimals: 6 },
    { symbol: 'USDT',  name: 'Tether USD (zkEVM)', addr: '0x1E4a5963aBFD975d8c9021ce480b42188849D41d', decimals: 6 },
  ],
};

const KNOWN_TOKENS = [
  { symbol: 'ANET',  name: 'A Network Coin',       chain: 'L1',    decimals: 8,  native: true },
  { symbol: 'WANET', name: 'Wrapped ANET',         chain: 'L1',    decimals: 8 },
  { symbol: 'WBNB',  name: 'Wrapped BNB',          chain: 'BNB',   decimals: 8 },
  { symbol: 'WETH',  name: 'Wrapped Ether',        chain: 'ETH',   decimals: 8 },
  { symbol: 'USDT',  name: 'Tether USD',           chain: 'Multi', decimals: 6 },
  { symbol: 'USDC',  name: 'USD Coin',             chain: 'Multi', decimals: 6 },
  { symbol: 'DAI',   name: 'Dai Stablecoin',       chain: 'Multi', decimals: 8 },
  { symbol: 'BUSD',  name: 'Binance USD',          chain: 'BNB',   decimals: 8 },
  { symbol: 'PI',    name: 'Pi Coin',              chain: 'DEX',   decimals: 8 },
  { symbol: 'WBTC',  name: 'Wrapped Bitcoin',      chain: 'Multi', decimals: 8 },
  { symbol: 'BTCB',  name: 'Bitcoin BEP20',        chain: 'BNB',   decimals: 8 },
  { symbol: 'AVAX',  name: 'Avalanche',            chain: 'AVAX',  decimals: 8 },
  { symbol: 'MATIC', name: 'Polygon',              chain: 'MATIC', decimals: 8 },
  { symbol: 'FTM',   name: 'Fantom',               chain: 'FTM',   decimals: 8 },
  { symbol: 'CRO',   name: 'Cronos',               chain: 'CRO',   decimals: 8 },
  { symbol: 'OP',    name: 'Optimism Token',       chain: 'OP',    decimals: 8 },
  { symbol: 'ARB',   name: 'Arbitrum Token',       chain: 'ARB',   decimals: 8 },
  { symbol: 'LINK',  name: 'Chainlink',            chain: 'Multi', decimals: 8 },
];

const TOKEN_COLORS = {
  ANET: '#1a73e8', WANET:'#8be9ff', WBNB: '#F0B90B', WETH: '#627EEA', USDT: '#26A17B',
  USDC: '#2775CA', DAI:  '#F5AC37', BUSD: '#F0B90B', PI:   '#9C4FE6',
  WBTC: '#F7931A', BTCB: '#F7931A', AVAX: '#E84142', MATIC:'#8247E5',
  FTM:  '#1969FF', CRO:  '#002D74', OP:   '#FF0420', ARB:  '#28A0F0',
  LINK: '#2A5ADA', BNB:  '#F0B90B', ETH:  '#627EEA',
};

/* ── DEX Chart constants ────────────────────── */
const DEX_CHART_TIMEFRAMES = [
  { key: '1m', label: '1m', bucketMs: 60 * 1000 },
  { key: '5m', label: '5m', bucketMs: 5 * 60 * 1000 },
  { key: '15m', label: '15m', bucketMs: 15 * 60 * 1000 },
  { key: '1h', label: '1h', bucketMs: 60 * 60 * 1000 },
  { key: '1d', label: '1d', bucketMs: 24 * 60 * 60 * 1000 },
];
const DEX_CHART_DEFAULT_TIMEFRAME = '1m';
const DEX_CHART_HISTORY_POINTS = 2880;       // 24h at 30s samples
const DEX_CHART_MAX_VISIBLE_CANDLES = 150;

/* ── App state ──────────────────────────────── */
const state = {
  // Native ANET L1 wallet. Signatures come from ANET Core Wallet
  // (viaExtension), the account wallet of an ANET Auth sign-in (viaAuth: the
  // extension or the A Network app signs), or a legacy encrypted in-page vault
  // (anet-wallet.js) that existing users can still unlock. `sessionToken` is
  // retained only for backward compatibility and is unused by the signing path.
  anetWallet: { address: '', sessionToken: '', balance: null, assets: {}, account: null, viaExtension: false, viaAuth: false },

  // "Continue with A Network" (ANET Auth) account. Signing in identifies the
  // account only; it never authorizes a transaction.
  anetAuth: { signedIn: false, sub: '', name: '', wallet: '', proven: false, extensionMatch: false, request: null },

  // GET /network/fee (fixed network fee, protocol amendment v4.9).
  networkFee: null,

  // L1 chain id used to sign actions (refreshed from /sync/head at init).
  chainId: ANET_L1_CHAIN_ID,

  // EVM wallet
  evmWallet: { address: '', chainId: null, balance: null },

  // DEX state
  pools: [],
  selectedPool: null,
  fromToken: 'ANET',
  toToken: null,       // derived from selected pool / any loaded pool
  fromAmount: '',
  quote: null,
  slippage: 1.0,       // percent

  // UI
  activeTab: 'markets',
  bridgeDirection: 'evm_to_anet',  // 'evm_to_anet' | 'anet_to_evm'
  selectedBridgeChain: 56,          // BNB Chain default
  marketPair: '',
  recentLocalTrades: [],
  chainTrades: [],
  chainTxs: [],
  miniPriceSeries: {},
  tokenMeta: {},
  anrc20Tokens: [],
  
  // DEX Chart state (per-pair price history)
  dexChartPriceHistory: {},         // { [pairKey]: [{t, v}, ...] }
  dexChartTimeframeKey: '1m',       // current selected timeframe
  dexChartViewStart: 0,             // viewport start for scroll/pan
  dexChartViewCount: 0,             // viewport count for scroll/pan
  dexChartDrag: null,               // drag state
  dexChartLastRender: null,         // cached render metadata

  // Last executed swap receipt payload for support/audit copy
  lastSwapReceipt: null,

  // Portfolio tab: paginated on-chain wallet activity
  portfolio: { historyItems: [], historyTotal: 0, historyOffset: 0, historyLimit: 25 },

  loading: false,
};

/* ── Utility helpers ────────────────────────── */
function ants2anet(ants) { return (Number(ants) / ANTS_PER_ANET).toFixed(8); }
function anetPlain(ants) { return ants2anet(ants).replace(/\.?0+$/, ''); }

// Fixed network fee (SPEC §1): "0.00025 ANET (25,000 ANTS)".
function networkFeeAmountText(ants) {
  const n = Number(ants) || 0;
  return `${anetPlain(n)} ANET (${n.toLocaleString('en-US')} ANTS)`;
}
function networkFeeActive() { return !!(state.networkFee && state.networkFee.active); }
function networkFeeText() { return networkFeeActive() ? `Network fee: ${networkFeeAmountText(state.networkFee.fixed_fee_ants)}` : ''; }
function networkFeeRowHtml() {
  return networkFeeActive()
    ? `<div class="price-row"><span>Network fee</span><span class="val">${escapeHtml(networkFeeAmountText(state.networkFee.fixed_fee_ants))}</span></div>`
    : '';
}
function decimalAmountToUnits(amount, decimals, symbol = 'token') {
  const raw = String(amount == null ? '' : amount).trim();
  if (!/^(?:\d+|\d+\.\d*|\.\d+)$/.test(raw)) {
    throw new Error(`Invalid ${symbol} amount.`);
  }
  let [whole, fraction = ''] = raw.split('.');
  if (!whole) whole = '0';
  const decimalPlaces = Math.max(0, Math.floor(Number(decimals) || 0));
  const extraFraction = fraction.slice(decimalPlaces);
  if (/[1-9]/.test(extraFraction)) {
    throw new Error(`${symbol} supports up to ${decimalPlaces} decimal places.`);
  }
  fraction = fraction.slice(0, decimalPlaces).padEnd(decimalPlaces, '0');
  const combined = `${whole.replace(/^0+/, '') || '0'}${fraction}`;
  return combined.replace(/^0+/, '') || '0';
}
function applySlippageUnits(units, pct) {
  const raw = BigInt(String(units || '0'));
  const pctNum = Number.isFinite(Number(pct)) ? Math.max(0, Math.min(100, Number(pct))) : 1;
  const bps = BigInt(Math.round(pctNum * 100));
  return ((raw * (10_000n - bps)) / 10_000n).toString();
}
function anet2ants(anet) { return decimalAmountToUnits(anet, 8, 'ANET'); }
function tokenDecimals(sym) {
  const symbol = normSym(sym);
  const live = state.tokenMeta[symbol];
  if (live && Number.isFinite(Number(live.decimals))) return Number(live.decimals);
  const known = KNOWN_TOKENS.find(t => t.symbol === symbol);
  return Number.isFinite(Number(known?.decimals)) ? Number(known.decimals) : 8;
}
function tokenUnitScale(sym) { return 10 ** tokenDecimals(sym); }
function tokenAmountToUnits(sym, amount) {
  return decimalAmountToUnits(amount, tokenDecimals(sym), normSym(sym) || 'token');
}
function tokenUnitsToAmount(sym, units) {
  return Number(units || 0) / tokenUnitScale(sym);
}
function displayUnitsForSymbol(sym, units) {
  return normSym(sym) === 'ANET'
    ? Number(units || 0) / ANTS_PER_ANET
    : tokenUnitsToAmount(sym, units);
}

function fmt(num, decimals = 4) {
  if (num == null || isNaN(num)) return '—';
  const n = Number(num);
  if (n === 0) return '0';
  if (n < 0.0001 && n > 0) return n.toExponential(4);
  return n.toLocaleString('en-US', { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
}

function shortAddr(addr) {
  if (!addr) return '';
  addr = String(addr);
  return escapeHtml(addr.slice(0, 6) + '…' + addr.slice(-4));
}

function tokenInitials(sym) {
  return (sym || '?').slice(0, 3);
}

function tokenColor(sym) {
  return TOKEN_COLORS[sym?.toUpperCase()] || '#1a73e8';
}

const DEX_TOKEN_LOGOS = {
  ANET: 'assets/img/tokens/anet.png',
  WANET: 'assets/img/tokens/anet.png',
  BNB: 'assets/img/tokens/bnb.png',
  WBNB: 'assets/img/tokens/bnb.png',
  BUSD: 'assets/img/tokens/bnb.png',
  ETH: 'assets/img/tokens/eth.png',
  WETH: 'assets/img/tokens/eth.png',
  SOL: 'assets/img/tokens/sol.png',
  WSOL: 'assets/img/tokens/sol.png',
  USDT: 'assets/img/tokens/usdt.png',
  USDC: 'assets/img/tokens/usdc.png',
  BTCB: 'assets/img/tokens/btcb.png',
  WBTC: 'assets/img/tokens/wbtc.png',
  BTC: 'wallet/assets/img/networks/bitcoin.svg',
  MATIC: 'wallet/assets/img/networks/polygon.svg',
  POL: 'wallet/assets/img/networks/polygon.svg',
  AVAX: 'wallet/assets/img/networks/avalanche-c-chain.svg',
  ATOM: 'wallet/assets/img/networks/cosmos.svg',
  TRX: 'wallet/assets/img/networks/tron.svg',
  LTC: 'wallet/assets/img/networks/litecoin.svg',
  DOGE: 'wallet/assets/img/networks/dogecoin.svg',
  XRP: 'wallet/assets/img/networks/xrp-ledger.svg',
  ADA: 'wallet/assets/img/networks/cardano.svg',
  DOT: 'wallet/assets/img/networks/polkadot.svg',
};

const DEX_CHAIN_META = {
  L1:    { label: 'A Network L1', short: 'L1',        icon: 'assets/img/tokens/anet.png' },
  DEX:   { label: 'A Network L1', short: 'L1',        icon: 'assets/img/tokens/anet.png' },
  Multi: { label: 'A Network L1', short: 'L1',        icon: 'assets/img/tokens/anet.png' },
  BNB:   { label: 'BNB Chain',    short: 'BNB Chain', icon: 'assets/img/chains/bnb.png' },
  56:    { label: 'BNB Chain',    short: 'BNB Chain', icon: 'assets/img/chains/bnb.png' },
  ETH:   { label: 'Ethereum',     short: 'Ethereum',  icon: 'assets/img/chains/eth.png' },
  1:     { label: 'Ethereum',     short: 'Ethereum',  icon: 'assets/img/chains/eth.png' },
  SOL:   { label: 'Solana',       short: 'Solana',    icon: 'assets/img/chains/sol.png' },
  MATIC: { label: 'Polygon',      short: 'Polygon',   icon: 'wallet/assets/img/networks/polygon.svg' },
  137:   { label: 'Polygon',      short: 'Polygon',   icon: 'wallet/assets/img/networks/polygon.svg' },
  AVAX:  { label: 'Avalanche',    short: 'Avalanche', icon: 'wallet/assets/img/networks/avalanche-c-chain.svg' },
  43114: { label: 'Avalanche',    short: 'Avalanche', icon: 'wallet/assets/img/networks/avalanche-c-chain.svg' },
  BTC:   { label: 'Bitcoin',      short: 'Bitcoin',   icon: 'wallet/assets/img/networks/bitcoin.svg' },
  ARB:   { label: 'Arbitrum',     short: 'Arbitrum',  icon: 'assets/img/chains/eth.png' },
  42161: { label: 'Arbitrum',     short: 'Arbitrum',  icon: 'assets/img/chains/eth.png' },
  OP:    { label: 'Optimism',     short: 'Optimism',  icon: 'assets/img/chains/eth.png' },
  10:    { label: 'Optimism',     short: 'Optimism',  icon: 'assets/img/chains/eth.png' },
  8453:  { label: 'Base',         short: 'Base',      icon: 'assets/img/chains/eth.png' },
};

function dexTokenDisplaySym(sym) {
  const s = normSym(sym);
  return s === 'WANET' ? 'wANET' : (s || String(sym || ''));
}

function dexTokenChainKey(sym) {
  const s = normSym(sym);
  if (!s || s === 'ANET' || s === 'WANET') return 'L1';
  if (s === 'WBNB' || s === 'BNB' || s === 'BUSD' || s === 'BTCB') return 'BNB';
  if (s === 'WETH' || s === 'ETH') return 'ETH';
  if (s === 'WBTC' || s === 'BTC') return 'BTC';
  if (s === 'MATIC' || s === 'POL') return 'MATIC';
  if (s === 'AVAX') return 'AVAX';
  if (s === 'SOL' || s === 'WSOL') return 'SOL';
  const known = KNOWN_TOKENS.find(t => t.symbol === s);
  if (known && DEX_CHAIN_META[known.chain]) return known.chain;
  return 'L1';
}

function dexTokenLogoHtml(sym, { size = 26, chain = 'auto', cls = '' } = {}) {
  const s = normSym(sym);
  const src = DEX_TOKEN_LOGOS[s] || null;
  const resolvedChain = chain === 'auto'
    ? (s === 'ANET' ? null : dexTokenChainKey(s))
    : chain;
  const chainMeta = resolvedChain != null ? DEX_CHAIN_META[resolvedChain] : null;
  const badgeSize = Math.max(11, Math.round(size * 0.46));
  const badgeHtml = chainMeta && chainMeta.icon
    ? `<img class="tm-chain-badge" src="${chainMeta.icon}" alt="${escapeHtml(chainMeta.label)}" title="${escapeHtml(chainMeta.label)}" width="${badgeSize}" height="${badgeSize}">`
    : '';
  const wrapCls = s === 'WANET' ? 'tm-logo-wrapped' : '';
  const extraCls = [wrapCls, cls].filter(Boolean).join(' ');
  const fontPx = Math.max(9, Math.round(size * 0.38));
  if (!src) {
    const bg = tokenColor(s);
    return `<span class="tm-logo tm-logo-monogram ${extraCls}" style="width:${size}px;height:${size}px;font-size:${fontPx}px;--tok-bg:${bg}">${escapeHtml(tokenInitials(s || sym))}${badgeHtml}</span>`;
  }
  return `<span class="tm-logo ${extraCls}" style="width:${size}px;height:${size}px;font-size:${fontPx}px"><img src="${src}" alt="${escapeHtml(dexTokenDisplaySym(s || sym))}" width="${size}" height="${size}" decoding="async">${badgeHtml}</span>`;
}

function dexPairLogoHtml(baseSym, quoteSym, { size = 28 } = {}) {
  return `<span class="tm-pair-logo">${dexTokenLogoHtml(baseSym, { size, chain: null })}${dexTokenLogoHtml(quoteSym, { size, chain: 'auto', cls: 'tm-logo-quote' })}</span>`;
}

function dexChainPillHtml(chainKey) {
  const meta = DEX_CHAIN_META[chainKey] || DEX_CHAIN_META.L1;
  return `<span class="dex-chain-pill"><img src="${meta.icon}" width="13" height="13" alt=""><span>${escapeHtml(meta.short)}</span></span>`;
}

function tokenIconEl(sym, size = 22) {
  const wrap = document.createElement('span');
  wrap.innerHTML = dexTokenLogoHtml(sym, { size, chain: 'auto' });
  return wrap.firstElementChild || wrap;
}

/* ── Toast notifications ────────────────────── */
function toast(message, type = 'info', duration = 4000) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const icons = { success: '✓', error: '✕', info: 'ℹ' };
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `<span class="toast-icon">${icons[type] || 'ℹ'}</span><span>${escapeHtml(message)}</span>`;
  container.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translateX(20px)'; t.style.transition = 'all 0.3s'; setTimeout(() => t.remove(), 300); }, duration);
}

/* ── API layer ──────────────────────────────── */
async function apiFetch(path, options = {}) {
  const url = CHAIN_API + path;
  const method = String(options.method || 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  const sameTrustedSite = typeof window !== 'undefined' && window.location && window.location.origin === 'https://a-network.net';
  const headers = isRead ? { ...(options.headers || {}) } : { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const res = await fetch(url, {
    credentials: (USING_CUSTOM_NODE || (isRead && !sameTrustedSite)) ? 'omit' : 'include',
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data.error || data.message || `Request failed (${res.status})`;
    if (res.status === 401 && /wallet login is required/i.test(message)) {
      throw new Error(`Wallet login is required. Please log in at ${CHAIN_API}/explorer/login, then retry.`);
    }
    throw new Error(message);
  }
  return data;
}

async function loadPools() {
  try {
    const data = await apiFetch('/dex/pools');
    return Array.isArray(data)
      ? data.filter(p => p && SAFE_TOKEN_SYMBOL.test(String(p.token_symbol || '')))
      : [];
  } catch (e) {
    console.error('loadPools:', e);
    return [];
  }
}

async function loadTokenMetadata() {
  try {
    const data = await apiFetch('/tokens/anrc20');
    state.anrc20Tokens = Array.isArray(data) ? data : [];
    state.tokenMeta = state.anrc20Tokens.reduce((acc, token) => {
          const symbol = normSym(token.symbol);
          if (symbol) acc[symbol] = token;
          return acc;
        }, {});
  } catch (e) {
    console.warn('loadTokenMetadata:', e);
    state.anrc20Tokens = [];
    state.tokenMeta = {};
  }
}

async function getSwapQuote({ tokenSymbol, amountIn, anetToToken }) {
  const amountUnits = String(amountIn);
  return apiFetch('/dex/swap/quote', {
    method: 'POST',
    body: JSON.stringify({ token_symbol: tokenSymbol, amount_in: amountUnits, anet_to_token: anetToToken }),
  });
}

/* ── Native L1 signing helpers ──────────────────
   Every write below is a secp256k1-signed action recovered on-chain to the
   trader's ANET address, so each swap/liquidity move is recorded in a block.
   Signatures come from ANET Core Wallet, the A Network app (via an
   ANET Auth signing request) or a legacy encrypted in-page vault; no private
   key or recovery phrase is ever entered on this page or transmitted. */
function activeChainId() { return state.chainId || ANET_L1_CHAIN_ID; }
function normSym(sym) { return String(sym == null ? '' : sym).trim().toUpperCase(); }

function anetSignerReady() {
  if (state.anetWallet.viaAuth) return !!(state.anetWallet.address && state.anetAuth.proven);
  if (state.anetWallet.viaExtension && state.anetWallet.address) return true;
  return !!(window.AnetWallet && window.AnetWallet.isUnlocked() && state.anetWallet.address);
}

function requireAnetSigner() {
  if (state.anetWallet.viaAuth) {
    if (!state.anetWallet.address) throw new Error('Your A Network account has no ANET wallet yet.');
    if (!state.anetAuth.proven) throw new Error('Verify you own this wallet first (Connect ANET Wallet → Verify wallet ownership).');
    return state.anetWallet.address;
  }
  if (state.anetWallet.viaExtension && state.anetWallet.address) return state.anetWallet.address;
  if (!window.AnetWallet) throw new Error('Connect your ANET wallet first.');
  if (!window.AnetWallet.isUnlocked()) throw new Error('Connect your ANET wallet to sign this action.');
  return window.AnetWallet.currentAddress();
}

/* ── ANET Core Wallet bridge ───────
   When ANET Core Wallet is installed it injects window.anet. The DEX
   can then connect to it and route every L1 signature through the extension's
   approval flow (the key stays in the extension). */
function hasAnetExtension() { return !!(window.anet && window.anet.isAnet); }

// Fee routes must carry the fixed network fee in the signed payload once it is
// active (and must not before). Returns a copy; request bodies stay unchanged.
async function withNetworkFeePayload(actionType, payload) {
  if (!window.AnetAuth) return payload;
  const info = await window.AnetAuth.networkFee();
  state.networkFee = info;
  return window.AnetAuth.withNetworkFee((payload && payload.route) || actionType, payload, info);
}

// Unified signer: ANET Auth account (extension or app), extension, else the
// legacy in-page vault. The payload is signed exactly as passed here.
async function anetSignAction(actionType, payload) {
  const signedPayload = await withNetworkFeePayload(actionType, payload);
  if (state.anetWallet.viaAuth) return signWithAnetAuth(actionType, signedPayload);
  if (state.anetWallet.viaExtension) {
    if (!window.anet) throw new Error('ANET Core Wallet not found. Reload the page.');
    return await window.anet.signAction(actionType, signedPayload);
  }
  requireAnetSigner();
  return window.AnetWallet.signAction(actionType, signedPayload, activeChainId());
}

// Signs a Layer 1 transfer WITHOUT sending it, for the page to send later (the P2P lock's ANET Core Wallet fee, once
// the lock is accepted): ANET Core Wallet or the legacy in-page vault. The A Network app signs no trades (White Paper 6.1).
async function anetSignTransfer({ to, amountAnts, feeAnts, payload }) {
  const wallet = requireAnetSigner();
  if (state.anetWallet.viaExtension || (state.anetWallet.viaAuth && await extensionMatchesWallet(wallet))) {
    if (!window.anet) throw new Error('ANET Core Wallet not found. Reload the page.');
    return window.anet.signTransfer({ to, amountAnts, feeAnts, payload, broadcast: false });
  }
  if (state.anetWallet.viaAuth) throw new Error('Approve this in ANET Core Wallet holding your A Network wallet.');
  const { next_nonce: nonce } = await apiFetch(`/accounts/${encodeURIComponent(wallet)}/activity?limit=1`);
  if (!Number.isSafeInteger(nonce)) throw new Error('Your next Layer 1 transaction number could not be read. Try again.');
  return window.AnetWallet.signTransfer({ to, amountAnts, nonce, feeAnts, chainId: activeChainId(), payload });
}

// Gate helper: verify the ANET Auth wallet, connect the extension (when
// present) or open the connect modal.
function ensureAnetSigner() {
  if (anetSignerReady()) return true;
  if (state.anetWallet.viaAuth) {
    openAnetWalletModal('auth');
    toast('Verify you own this wallet before your first transaction.', 'info', 5000);
    return false;
  }
  if (hasAnetExtension()) { connectAnetExtension(); return false; }
  openAnetWalletModal();
  return false;
}

async function connectAnetExtension() {
  if (!window.anet) { toast('ANET Core Wallet not detected. Install it, then reload.', 'info', 5000); return; }
  try {
    const res = await window.anet.connect();
    const addr = (res && res.address) || (await window.anet.getAddress());
    if (!addr) throw new Error('No account returned by the extension.');
    const address = String(addr).toUpperCase();
    if (state.anetWallet.viaAuth && address === normSym(state.anetWallet.address)) {
      state.anetAuth.extensionMatch = true;
      if (_anetWalletMode === 'auth') renderAnetWalletModal();
      toast('ANET Core Wallet connected. It will sign for your A Network wallet.', 'success');
    } else {
      state.anetWallet = { address, sessionToken: '', balance: null, assets: {}, account: null, viaExtension: true, viaAuth: false };
      updateAnetWalletUI();
      renderSwapTokenSelectors();
      refreshAnetBalance();
      toast('ANET Core Wallet connected', 'success');
    }
    bindAnetExtensionEvents();
  } catch (e) {
    toast(e.message || 'Extension connect failed', 'error');
  }
}

function bindAnetExtensionEvents() {
  if (bindAnetExtensionEvents._bound || !hasAnetExtension()) return;
  bindAnetExtensionEvents._bound = true;
  window.anet.on('accountsChanged', (accts) => {
    const a = accts && accts[0];
    if (state.anetWallet.viaAuth) { refreshAuthSignerMatch(); return; }
    if (!state.anetWallet.viaExtension) return;
    if (!a) { state.anetWallet.viaExtension = false; state.anetWallet.address = ''; state.anetWallet.balance = null; state.anetWallet.assets = {}; state.anetWallet.account = null; }
    else { state.anetWallet.address = String(a).toUpperCase(); refreshAnetBalance(); }
    updateAnetWalletUI();
  });
}

// Detect the extension on load, reveal its button, and hydrate if pre-authorized.
function setupAnetExtension() {
  const wire = () => {
    if (!hasAnetExtension()) return;
    const btn = document.getElementById('anet-ext-btn');
    if (btn) btn.style.display = '';
    bindAnetExtensionEvents();
    window.anet.getAddress().then((addr) => {
      if (state.anetWallet.viaAuth) { refreshAuthSignerMatch(); return; }
      if (addr && !state.anetWallet.address) {
        state.anetWallet.address = String(addr).toUpperCase();
        state.anetWallet.viaExtension = true;
        updateAnetWalletUI();
        renderSwapTokenSelectors();
        refreshAnetBalance();
      }
    }).catch(() => {});
  };
  if (hasAnetExtension()) wire();
  else window.addEventListener('anet#initialized', wire, { once: true });
}

/* ── Continue with A Network (ANET Auth) ────────
   OAuth 2.0 + PKCE sign-in (assets/js/anet-auth.js). The account's wallet
   address comes from /oauth/userinfo. Before the first transaction the wallet
   proves ownership of a server challenge; afterwards every action is signed by
   ANET Core Wallet (when it holds the same wallet) or approved in the
   A Network app. The access token never signs or authorizes anything. */
const DEX_ACTION_LABELS = {
  dex_swap: 'Swap on the A Network DEX',
  dex_wrap: 'Wrap ANET into L1 wANET',
  dex_unwrap: 'Unwrap L1 wANET into ANET',
  dex_create_pool: 'Create a liquidity pool',
  dex_add_liquidity: 'Add liquidity',
  dex_remove_liquidity: 'Remove liquidity',
  anrc20_create: 'Create an ANRC-20 token',
  anrc20_mint: 'Mint ANRC-20 tokens',
  anrc20_transfer: 'Send ANRC-20 tokens',
  bridge_burn: 'Export ANET to BNB Chain (burn on L1)',
  htlc_lock: 'Lock ANET (L1) for a P2P swap',
};

function anetAuthRedirectUri() { return `${window.location.origin}/dex.html`; }

async function continueWithAnetwork() {
  if (!window.AnetAuth) { toast('A Network sign-in is unavailable. Refresh the page.', 'error'); return; }
  if (window.AnetAuth.session()) { await loadAnetAuthAccount({ announce: true }); return; }
  try {
    await window.AnetAuth.beginLogin({ clientId: ANET_AUTH_CLIENT_ID, redirectUri: anetAuthRedirectUri(), scope: 'openid profile wallet' });
  } catch (e) {
    toast(e.message || 'Could not start A Network sign-in.', 'error');
  }
}

// Completes the OAuth redirect (if any) and restores a live session.
// Resolves true when this page load finished a sign-in.
async function initAnetAuth() {
  if (!window.AnetAuth) return false;
  window.AnetAuth.configure({ clientId: ANET_AUTH_CLIENT_ID });
  let justSignedIn = false;
  try {
    justSignedIn = !!(await window.AnetAuth.handleRedirect());
  } catch (e) {
    toast(e.message || 'A Network sign-in failed.', 'error', 7000);
  }
  if (window.AnetAuth.session()) await loadAnetAuthAccount({ announce: justSignedIn });
  return justSignedIn;
}

function readWalletProof() {
  try { return JSON.parse(sessionStorage.getItem(WALLET_PROOF_KEY) || 'null'); } catch (_) { return null; }
}

function walletProofMatches(session, wallet) {
  const p = readWalletProof();
  return !!(p && session && p.sub === session.sub && p.wallet === wallet && p.expiresAt === session.expiresAt);
}

function rememberWalletProof(wallet) {
  const s = window.AnetAuth && window.AnetAuth.session();
  if (!s) return;
  try { sessionStorage.setItem(WALLET_PROOF_KEY, JSON.stringify({ sub: s.sub, wallet, expiresAt: s.expiresAt })); } catch (_) {}
}

async function loadAnetAuthAccount({ announce = false } = {}) {
  let info;
  try {
    info = await window.AnetAuth.api('/oauth/userinfo');
  } catch (e) {
    if (!window.AnetAuth.session()) resetAnetAuthState();
    toast(e.message || 'Could not load your A Network account.', 'error', 6000);
    return;
  }
  const session = window.AnetAuth.session();
  const wallet = normSym(info && info.wallet_address);
  const validWallet = /^ANET[0-9A-F]{36}$/.test(wallet) ? wallet : '';
  state.anetAuth = {
    signedIn: true,
    sub: String((info && info.sub) || (session && session.sub) || ''),
    name: String((info && (info.name || info.preferred_username || info.email)) || ''),
    wallet: validWallet,
    // The server marks the access token wallet_verified after a wallet proof.
    proven: !!validWallet && (info.wallet_verified === true || walletProofMatches(session, validWallet)),
    extensionMatch: false,
    request: null,
  };
  if (validWallet) {
    state.anetWallet = { address: validWallet, sessionToken: '', balance: null, assets: {}, account: null, viaExtension: false, viaAuth: true };
  } else if (state.anetWallet.viaAuth) {
    state.anetWallet = { address: '', sessionToken: '', balance: null, assets: {}, account: null, viaExtension: false, viaAuth: false };
  }
  updateAnetWalletUI();
  renderSwapTokenSelectors();
  if (announce) {
    toast('Signed in with A Network', 'success');
    openAnetWalletModal('auth');
  }
  await Promise.all([refreshAnetBalance(), refreshAuthSignerMatch()]);
  if (_anetWalletMode === 'auth') renderAnetWalletModal();
}

function resetAnetAuthState() {
  try { sessionStorage.removeItem(WALLET_PROOF_KEY); } catch (_) {}
  state.anetAuth = { signedIn: false, sub: '', name: '', wallet: '', proven: false, extensionMatch: false, request: null };
  if (state.anetWallet.viaAuth) {
    state.anetWallet = { address: '', sessionToken: '', balance: null, assets: {}, account: null, viaExtension: false, viaAuth: false };
  }
  updateAnetWalletUI();
  renderSwapTokenSelectors();
  if (_anetWalletMode === 'auth' || _anetWalletMode === 'app-pending') {
    _anetWalletMode = 'connect';
    renderAnetWalletModal();
  }
}

async function signOutAnetAuth() {
  if (window.AnetAuth) await window.AnetAuth.logout();
  resetAnetAuthState();
  toast('Signed out of A Network', 'info');
}

// The extension signs for the account only when it holds the same wallet.
async function extensionMatchesWallet(wallet) {
  if (!hasAnetExtension() || !wallet) return false;
  try {
    const addr = await window.anet.getAddress();
    return !!addr && normSym(addr) === normSym(wallet);
  } catch (_) {
    return false;
  }
}

async function refreshAuthSignerMatch() {
  const match = await extensionMatchesWallet(state.anetAuth.wallet);
  if (match !== state.anetAuth.extensionMatch) {
    state.anetAuth.extensionMatch = match;
    if (_anetWalletMode === 'auth') renderAnetWalletModal();
  }
  return match;
}

// Creates an app signing request, shows "approve in the app" (with a deep link
// on mobile) and resolves with the signed result once the user approves.
async function requestAppSignatureWithPrompt(body) {
  try {
    return await window.AnetAuth.requestAppSignature(body, {
      onCreated: (created) => {
        state.anetAuth.request = { created: created || {}, summary: body.summary };
        openAnetWalletModal('app-pending');
      },
    });
  } finally {
    state.anetAuth.request = null;
    if (_anetWalletMode === 'app-pending') closeAnetWalletModal();
  }
}

async function verifyAnetAuthWallet() {
  const wallet = state.anetAuth.wallet;
  if (!wallet || !window.AnetAuth) return;
  const btn = document.getElementById('anet-auth-verify-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Waiting for your wallet…'; }
  try {
    const res = await window.AnetAuth.api('/oauth/wallet-challenge');
    const challenge = res && res.challenge;
    if (!challenge) throw new Error('Could not get a wallet challenge. Please try again.');
    if (await refreshAuthSignerMatch()) {
      const auth = await window.anet.signAction('anet_auth_wallet_proof', { route: 'anet_auth_wallet_proof', challenge, client_id: ANET_AUTH_CLIENT_ID });
      await window.AnetAuth.api('/oauth/wallet-proof', { body: { auth } });
    } else {
      // The app signs the server-held challenge; the server marks the proof
      // verified when the request is approved.
      await requestAppSignatureWithPrompt({ kind: 'wallet_proof', summary: 'Prove you own this wallet' });
    }
    state.anetAuth.proven = true;
    rememberWalletProof(wallet);
    toast('Wallet ownership verified', 'success');
    // userinfo now reports the token's verified wallet.
    await loadAnetAuthAccount();
    openAnetWalletModal('auth');
  } catch (e) {
    toast(e.message || 'Wallet verification failed', 'error', 6000);
    if (!window.AnetAuth.session()) resetAnetAuthState();
    else if (_anetWalletMode === 'auth') renderAnetWalletModal();
  }
}

function describeAnetAction(actionType, payload) {
  const p = payload || {};
  const sym = normSym(p.token_symbol || p.symbol);
  let text = DEX_ACTION_LABELS[actionType] || `Sign ${actionType}`;
  try {
    if (actionType === 'dex_swap') {
      text = p.anet_to_token
        ? `Swap ${anetPlain(p.amount_in)} ANET for ${sym}`
        : `Swap ${formatTokenUnits(p.amount_in, tokenDecimals(sym))} ${sym} for ANET`;
    } else if (actionType === 'dex_wrap') {
      text = `Wrap ${anetPlain(p.amount_ants)} ANET into L1 wANET`;
    } else if (actionType === 'dex_add_liquidity' || actionType === 'dex_create_pool') {
      text = `${DEX_ACTION_LABELS[actionType]}: ${anetPlain(p.anet_amount_ants)} ANET + ${formatTokenUnits(p.token_amount_units, tokenDecimals(sym))} ${sym}`;
    } else if (actionType === 'bridge_burn') {
      text = `Export ${anetPlain(p.amount_ants)} ANET to BNB Chain (${p.bsc_recipient})`;
    } else if (actionType === 'htlc_lock') {
      text = `Lock ${anetPlain(p.amount_ants)} ANET (L1) for ${p.recipient} (P2P swap, until block ${p.expiry_height})`;
    } else if (actionType === 'anrc20_transfer' || actionType === 'anrc20_mint') {
      text = `${DEX_ACTION_LABELS[actionType]}: ${formatTokenUnits(p.amount, tokenDecimals(sym))} ${sym} to ${p.to}`;
    } else if (sym) {
      text = `${text} (${sym})`;
    }
  } catch (_) { /* keep the generic label */ }
  // Sign-request summaries are limited to 200 characters; keep the fee visible.
  const fee = p.network_fee_ants != null ? ` · Network fee: ${networkFeeAmountText(p.network_fee_ants)}` : '';
  const room = 200 - fee.length;
  if (text.length > room) text = `${text.slice(0, room - 1)}…`;
  return text + fee;
}

async function signWithAnetAuth(actionType, payload) {
  const wallet = requireAnetSigner();
  if (await extensionMatchesWallet(wallet)) return window.anet.signAction(actionType, payload);
  if (!window.AnetAuth || !window.AnetAuth.session()) {
    resetAnetAuthState();
    throw new Error('Your A Network sign-in expired. Continue with A Network again to sign.');
  }
  const result = await requestAppSignatureWithPrompt({
    kind: 'action',
    action_type: actionType,
    payload,
    summary: describeAnetAction(actionType, payload),
  });
  const auth = (result && result.auth) || result;
  if (!auth || normSym(auth.wallet) !== normSym(wallet)) {
    throw new Error('The A Network app signed with a different wallet. Nothing was submitted.');
  }
  if (window.AnetWallet && window.AnetWallet.canonicalJson(auth.payload) !== window.AnetWallet.canonicalJson(payload)) {
    throw new Error('The app signed a different request. Nothing was submitted.');
  }
  return auth;
}

async function executeSwap({ trader, tokenSymbol, amountIn, anetToToken, minAmountOut }) {
  const traderUc = normSym(trader);
  const symbol = normSym(tokenSymbol);
  const amountUnits = String(amountIn);
  const minOut = (minAmountOut == null) ? null : String(minAmountOut);
  // Signed payload must byte-match the chain's expected canonical payload.
  const auth = await anetSignAction('dex_swap', {
    route: 'dex_swap',
    trader: traderUc,
    token_symbol: symbol,
    amount_in: amountUnits,
    anet_to_token: anetToToken,
    min_amount_out: minOut,
    deadline_block: null,
  });
  const body = {
    trader: traderUc,
    token_symbol: symbol,
    amount_in: amountUnits,
    anet_to_token: anetToToken,
    auth,
  };
  if (minOut != null) body.min_amount_out = minOut;
  return apiFetch('/dex/swap/execute', { method: 'POST', body: JSON.stringify(body) });
}

async function addLiquidity({ provider, tokenSymbol, anetAmountAnts, tokenAmountUnits }) {
  const providerUc = normSym(provider);
  const symbol = normSym(tokenSymbol);
  const anetUnits = String(anetAmountAnts);
  const tokenUnits = String(tokenAmountUnits);
  const auth = await anetSignAction('dex_add_liquidity', {
    route: 'dex_add_liquidity',
    provider: providerUc,
    token_symbol: symbol,
    anet_amount_ants: anetUnits,
    token_amount_units: tokenUnits,
  });
  return apiFetch('/dex/pools/add-liquidity', {
    method: 'POST',
    body: JSON.stringify({
      provider: providerUc,
      token_symbol: symbol,
      anet_amount_ants: anetUnits,
      token_amount_units: tokenUnits,
      auth,
    }),
  });
}

async function removeLiquidity({ provider, tokenSymbol, lpUnits }) {
  const providerUc = normSym(provider);
  const symbol = normSym(tokenSymbol);
  const lp = String(lpUnits);
  const auth = await anetSignAction('dex_remove_liquidity', {
    route: 'dex_remove_liquidity',
    provider: providerUc,
    token_symbol: symbol,
    lp_units: lp,
  });
  return apiFetch('/dex/pools/remove-liquidity', {
    method: 'POST',
    body: JSON.stringify({ provider: providerUc, token_symbol: symbol, lp_units: lp, auth }),
  });
}

async function createPool({ provider, tokenSymbol, anetAmountAnts, tokenAmountUnits, feeBps }) {
  const providerUc = normSym(provider);
  const symbol = normSym(tokenSymbol);
  const fee = (feeBps == null) ? null : (feeBps | 0);
  const anetUnits = String(anetAmountAnts);
  const tokenUnits = String(tokenAmountUnits);
  const auth = await anetSignAction('dex_create_pool', {
    route: 'dex_create_pool',
    provider: providerUc,
    token_symbol: symbol,
    anet_amount_ants: anetUnits,
    token_amount_units: tokenUnits,
    fee_bps: fee,
  });
  const body = {
    provider: providerUc,
    token_symbol: symbol,
    anet_amount_ants: anetUnits,
    token_amount_units: tokenUnits,
    auth,
  };
  if (fee != null) body.fee_bps = fee;
  return apiFetch('/dex/pools/create', { method: 'POST', body: JSON.stringify(body) });
}

function stringifyJsonWithBigInts(value) {
  if (typeof value === 'bigint') return value.toString();
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map(item => stringifyJsonWithBigInts(item) ?? 'null').join(',')}]`;
  }
  return `{${Object.keys(value)
    .filter(key => value[key] !== undefined)
    .map(key => `${JSON.stringify(key)}:${stringifyJsonWithBigInts(value[key])}`)
    .join(',')}}`;
}

function tokenActionAmount(units) {
  const amount = BigInt(String(units));
  if (amount < 0n || amount > 18_446_744_073_709_551_615n) {
    throw new Error('Token amount exceeds the Layer 1 u64 limit.');
  }
  return amount.toString();
}

// The ANET Core Wallet fee of an ANRC-20 creation or mint (owner-approved, December 2026): 25,000 ANTS to A Network's
// wallet-fee address, signed with the action and sent only once Layer 1 accepts it, from spendable ANET. A wallet whose
// spendable ANET does not cover it and both network fees creates or mints without it (vesting ANET cannot reach the
// fee address: AIP-2). A rule of this page, not of Layer 1, which sees an ordinary transfer.
const TOKEN_FEE_ADDRESS = 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52';
const TOKEN_FEE_ANTS = 25000;
const TOKEN_NETWORK_FEE_ANTS = 25000;
const tokenFeeDue = (spendable) => Number(spendable) >= TOKEN_FEE_ANTS + 2 * TOKEN_NETWORK_FEE_ANTS;

async function signTokenFee(wallet, subject) {
  if (!window.AnetUI || !tokenFeeDue(window.AnetUI.balances(await getAccount(wallet)).spendable)) return null;
  return anetSignTransfer({
    to: TOKEN_FEE_ADDRESS, amountAnts: TOKEN_FEE_ANTS, feeAnts: TOKEN_NETWORK_FEE_ANTS,
    payload: { memo: `ANET Core Wallet fee for ${subject}`.slice(0, 160) },
  });
}

// Sends the fee once the action it pays for was accepted; the action stands whatever happens to the fee.
async function sendTokenFee(feeTx) {
  if (!feeTx) return '';
  return apiFetch('/transactions', { method: 'POST', body: JSON.stringify(feeTx) })
    .then(() => '', (err) => ` The ANET Core Wallet fee was not sent: ${err.message}`);
}

async function createAnrc20Token({ symbol, name, decimals, initialSupplyUnits, mintable }) {
  requireAnetSigner();
  const tokenSymbol = normSym(symbol);
  const tokenName = String(name || '').trim();
  const supply = tokenActionAmount(initialSupplyUnits);
  const payload = {
    route: 'anrc20_create',
    symbol: tokenSymbol,
    name: tokenName,
    decimals: Number(decimals),
    initial_supply: supply.toString(),
    mintable: Boolean(mintable),
  };
  const auth = await anetSignAction('anrc20_create', payload);
  const feeTx = await signTokenFee(auth.wallet || requireAnetSigner(), `creating ANRC-20 ${tokenSymbol}`);
  const created = await apiFetch('/tokens/anrc20/create', {
    method: 'POST',
    body: stringifyJsonWithBigInts({
      symbol: tokenSymbol,
      name: tokenName,
      decimals: Number(decimals),
      initial_supply: supply.toString(),
      mintable: Boolean(mintable),
      auth,
    }),
  });
  return { created, feeNote: await sendTokenFee(feeTx) };
}

async function mintAnrc20Token({ to, symbol, amountUnits }) {
  const caller = requireAnetSigner();
  const recipient = normSym(to || caller);
  const tokenSymbol = normSym(symbol);
  const amount = tokenActionAmount(amountUnits);
  const payload = {
    route: 'anrc20_mint',
    to: recipient,
    symbol: tokenSymbol,
    amount: amount.toString(),
  };
  const auth = await anetSignAction('anrc20_mint', payload);
  const feeTx = await signTokenFee(caller, `minting ANRC-20 ${tokenSymbol}`);
  const minted = await apiFetch('/tokens/anrc20/mint', {
    method: 'POST',
    body: stringifyJsonWithBigInts({ to: recipient, symbol: tokenSymbol, amount: amount.toString(), auth }),
  });
  return { minted, feeNote: await sendTokenFee(feeTx) };
}

async function transferAnrc20Token({ to, symbol, amountUnits }) {
  const caller = requireAnetSigner();
  const recipient = normSym(to);
  const tokenSymbol = normSym(symbol);
  const amount = tokenActionAmount(amountUnits);
  const payload = {
    route: 'anrc20_transfer',
    to: recipient,
    symbol: tokenSymbol,
    amount,
  };
  const auth = await anetSignAction('anrc20_transfer', payload);
  return apiFetch('/tokens/anrc20/transfer', {
    method: 'POST',
    body: stringifyJsonWithBigInts({ to: recipient, symbol: tokenSymbol, amount, auth }),
  });
}

function tokenAmountToBaseUnits(value, decimals) {
  const raw = String(value ?? '').trim();
  if (!/^(?:\d+|\d+\.\d*|\.\d+)$/.test(raw)) throw new Error('Enter a valid token amount.');
  const [wholePart = '0', fractionPart = ''] = raw.split('.');
  if (fractionPart.length > decimals && /[1-9]/.test(fractionPart.slice(decimals))) {
    throw new Error(`This token supports up to ${decimals} decimal places.`);
  }
  const scale = 10n ** BigInt(decimals);
  const whole = BigInt(wholePart || '0');
  const fraction = BigInt((fractionPart.slice(0, decimals) || '').padEnd(decimals, '0') || '0');
  const units = whole * scale + fraction;
  if (units <= 0n) throw new Error('Amount must be greater than zero.');
  if (units > 18_446_744_073_709_551_615n) throw new Error('Token amount exceeds the Layer 1 u64 limit.');
  return units;
}

function formatTokenUnits(unitsValue, decimals) {
  try {
    const units = BigInt(String(unitsValue ?? '0'));
    const scale = 10n ** BigInt(decimals);
    const whole = units / scale;
    const fraction = (units % scale).toString().padStart(decimals, '0').slice(0, 6).replace(/0+$/, '');
    const formattedWhole = new Intl.NumberFormat('en-US').format(whole);
    return fraction ? `${formattedWhole}.${fraction}` : formattedWhole;
  } catch (_) {
    return '0';
  }
}

function setTokenFormStatus(id, message, type = 'info') {
  const status = document.getElementById(id);
  if (!status) return;
  status.className = `swap-status show ${type}`;
  status.textContent = message;
}

async function refreshAnrc20Tokens() {
  await loadTokenMetadata();
  renderAnrc20TokenStudio();
}

function renderAnrc20TokenStudio() {
  const tbody = document.getElementById('anrc20-tokens-tbody');
  const select = document.getElementById('token-mint-symbol');
  if (!tbody && !select) return;

  const wallet = normSym(state.anetWallet.address);
  const ownedMintable = state.anrc20Tokens.filter(token =>
    token.mintable && normSym(token.owner) === wallet && normSym(token.symbol) !== 'WANET'
  );
  const transferable = state.anrc20Tokens.filter(token =>
    normSym(token.symbol) !== 'WANET'
      && BigInt(String(state.anetWallet.assets[normSym(token.symbol)] || '0')) > 0n
  );
  if (select) {
    const selected = select.value;
    select.innerHTML = ownedMintable.length
      ? ownedMintable.map(token => `<option value="${escapeHtml(normSym(token.symbol))}">${escapeHtml(token.name)} (${escapeHtml(normSym(token.symbol))})</option>`).join('')
      : `<option value="">${wallet ? 'No mintable tokens owned' : 'Connect wallet'}</option>`;
    if (ownedMintable.some(token => normSym(token.symbol) === selected)) select.value = selected;
    select.disabled = ownedMintable.length === 0;
  }
  const mintButton = document.getElementById('token-mint-btn');
  if (mintButton) mintButton.disabled = !wallet || ownedMintable.length === 0;
  const transferSelect = document.getElementById('token-transfer-symbol');
  if (transferSelect) {
    const selected = transferSelect.value;
    transferSelect.innerHTML = transferable.length
      ? transferable.map(token => `<option value="${escapeHtml(normSym(token.symbol))}">${escapeHtml(token.name)} (${escapeHtml(normSym(token.symbol))})</option>`).join('')
      : `<option value="">${wallet ? 'No token balances' : 'Connect wallet'}</option>`;
    if (transferable.some(token => normSym(token.symbol) === selected)) transferSelect.value = selected;
    transferSelect.disabled = transferable.length === 0;
  }
  const transferButton = document.getElementById('token-transfer-btn');
  if (transferButton) transferButton.disabled = !wallet || transferable.length === 0;
  if (!tbody) return;

  if (!state.anrc20Tokens.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="table-empty">No tokens registered yet.</td></tr>';
    return;
  }
  tbody.innerHTML = state.anrc20Tokens.map(token => {
    const symbol = normSym(token.symbol);
    const pool = state.pools.find(item => normSym(item.token_symbol) === symbol);
    const owner = String(token.owner || '');
    const supply = token.total_supply_units ?? String(token.total_supply ?? '0');
    const action = pool
      ? `<button class="btn btn-ghost btn-sm" type="button" data-click="openTokenMarket" data-arg="${escapeHtml(symbol)}">Trade</button>`
      : `<button class="btn btn-ghost btn-sm" type="button" data-click="openTokenPool" data-arg="${escapeHtml(symbol)}">Create pool</button>`;
    return `<tr>
      <td><div class="pair-cell">${dexTokenLogoHtml(symbol, { size: 28, chain: 'L1' })}<div class="token-registry-name"><strong>${escapeHtml(token.name)}</strong><span class="mono">${escapeHtml(dexTokenDisplaySym(symbol))}</span></div></div></td>
      <td class="mono">${escapeHtml(formatTokenUnits(supply, Number(token.decimals) || 0))}</td>
      <td>${fmt(Number(token.holders || 0), 0)}</td>
      <td class="mono">${escapeHtml(shortAddr(owner))}</td>
      <td>${token.mintable ? 'Mintable' : 'Fixed'}</td>
      <td>${action}</td>
    </tr>`;
  }).join('');
}

async function submitCreateToken(event) {
  event.preventDefault();
  if (!ensureAnetSigner()) return;
  const button = document.getElementById('token-create-btn');
  const name = document.getElementById('token-create-name').value.trim();
  const symbol = normSym(document.getElementById('token-create-symbol').value);
  const decimals = Number(document.getElementById('token-create-decimals').value);
  const mintable = document.getElementById('token-create-mintable').checked;
  try {
    const account = state.anetWallet.account || await getAccount(state.anetWallet.address);
    if (Number(account.sessions || 0) < 1_000) {
      throw new Error('Token creation unlocks at 1,000 completed sessions.');
    }
    if (!/^[A-Z0-9_-]{1,16}$/.test(symbol)) throw new Error('Symbol must be 1–16 letters, numbers, _ or -.');
    if (symbol === 'ANET' || symbol === 'WANET') throw new Error(`${symbol} is reserved by the network.`);
    if (!name || [...name].length > 64) throw new Error('Name must be 1–64 characters.');
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) throw new Error('Decimals must be between 0 and 18.');
    if (state.anrc20Tokens.some(token => normSym(token.symbol) === symbol)) throw new Error('That symbol is already registered.');
    const supply = tokenAmountToBaseUnits(document.getElementById('token-create-supply').value, decimals);
    if (button) { button.disabled = true; button.textContent = 'Waiting for signature…'; }
    setTokenFormStatus('token-create-status', 'Approve the token creation in your ANET wallet.');
    const { feeNote } = await createAnrc20Token({ symbol, name, decimals, initialSupplyUnits: supply, mintable });
    setTokenFormStatus('token-create-status', `${symbol} created on A Network L1.${feeNote}`, 'success');
    toast(`${symbol} created`, 'success');
    document.getElementById('token-create-form').reset();
    document.getElementById('token-create-decimals').value = '8';
    document.getElementById('token-create-supply').value = '1000000';
    await Promise.all([refreshAnrc20Tokens(), refreshAnetBalance()]);
  } catch (error) {
    setTokenFormStatus('token-create-status', error.message || 'Token creation failed.', 'error');
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Create token'; }
  }
}

async function submitMintToken(event) {
  event.preventDefault();
  if (!ensureAnetSigner()) return;
  const button = document.getElementById('token-mint-btn');
  const symbol = normSym(document.getElementById('token-mint-symbol').value);
  const token = state.anrc20Tokens.find(item => normSym(item.symbol) === symbol);
  const recipientInput = document.getElementById('token-mint-recipient').value.trim();
  const recipient = normSym(recipientInput || state.anetWallet.address);
  try {
    if (!token || !token.mintable || normSym(token.owner) !== normSym(state.anetWallet.address)) {
      throw new Error('Only the owner of a mintable token can mint it.');
    }
    if (!/^ANET[0-9A-F]{36}$/.test(recipient)) throw new Error('Enter a valid ANET recipient address.');
    const amount = tokenAmountToBaseUnits(document.getElementById('token-mint-amount').value, Number(token.decimals) || 0);
    if (button) { button.disabled = true; button.textContent = 'Waiting for signature…'; }
    setTokenFormStatus('token-mint-status', 'Approve the mint in your ANET wallet.');
    const { feeNote } = await mintAnrc20Token({ to: recipient, symbol, amountUnits: amount });
    setTokenFormStatus('token-mint-status', `${formatTokenUnits(amount, token.decimals)} ${symbol} minted.${feeNote}`, 'success');
    toast(`${symbol} minted`, 'success');
    document.getElementById('token-mint-form').reset();
    await Promise.all([refreshAnrc20Tokens(), refreshAnetBalance()]);
  } catch (error) {
    setTokenFormStatus('token-mint-status', error.message || 'Token mint failed.', 'error');
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Mint to wallet'; }
    renderAnrc20TokenStudio();
  }
}

async function submitTransferToken(event) {
  event.preventDefault();
  if (!ensureAnetSigner()) return;
  const button = document.getElementById('token-transfer-btn');
  const symbol = normSym(document.getElementById('token-transfer-symbol').value);
  const token = state.anrc20Tokens.find(item => normSym(item.symbol) === symbol);
  const recipient = normSym(document.getElementById('token-transfer-recipient').value);
  try {
    if (!token || BigInt(String(state.anetWallet.assets[symbol] || '0')) <= 0n) throw new Error('No balance available for this token.');
    if (!/^ANET[0-9A-F]{36}$/.test(recipient)) throw new Error('Enter a valid ANET recipient address.');
    if (recipient === normSym(state.anetWallet.address)) throw new Error('Choose a different recipient wallet.');
    const amount = tokenAmountToBaseUnits(document.getElementById('token-transfer-amount').value, Number(token.decimals) || 0);
    if (button) { button.disabled = true; button.textContent = 'Waiting for signature…'; }
    setTokenFormStatus('token-transfer-status', 'Approve the transfer in your ANET wallet.');
    await transferAnrc20Token({ to: recipient, symbol, amountUnits: amount });
    setTokenFormStatus('token-transfer-status', `${formatTokenUnits(amount, token.decimals)} ${symbol} sent.`, 'success');
    toast(`${symbol} transferred`, 'success');
    document.getElementById('token-transfer-form').reset();
    await Promise.all([refreshAnrc20Tokens(), refreshAnetBalance()]);
  } catch (error) {
    setTokenFormStatus('token-transfer-status', error.message || 'Token transfer failed.', 'error');
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Send token'; }
    renderAnrc20TokenStudio();
  }
}

function openTokenMarket(symbol) {
  setTab('swap');
  selectPool(symbol);
}

function openTokenPool(symbol) {
  setTab('liquidity');
  const field = document.getElementById('create-token-sym');
  if (field) field.value = normSym(symbol);
}

// Wrap native ANET into L1 wANET (1:1). Signed 'dex_wrap' action → recorded on L1.
async function dexWrap(amountAnts) {
  const wallet = normSym(state.anetWallet.address);
  if (!wallet) throw new Error('Connect your ANET wallet first.');
  const amountUnits = String(amountAnts);
  const auth = await anetSignAction('dex_wrap', {
    route: 'dex_wrap',
    wallet,
    amount_ants: amountUnits,
  });
  return apiFetch('/dex/wrap', {
    method: 'POST',
    body: JSON.stringify({ wallet, amount_ants: amountUnits, auth }),
  });
}

/* Records a signed UI event on-chain (best-effort; never blocks a trade).
   The chain stores it as an app-activity entry tied to the wallet. */
async function recordChainActivity(action, status, detail) {
  try {
    if (!anetSignerReady()) return;
    // Skip best-effort activity logging for extension and A Network app
    // signers to avoid an extra approval on every trade.
    if (state.anetWallet.viaExtension || state.anetWallet.viaAuth) return;
    const wallet = state.anetWallet.address;
    const payload = {
      route: 'app_activity',
      source: 'web',
      action: String(action),
      wallet: wallet,
      screen: 'dex',
      status: status == null ? null : String(status),
      client_version: 'web-dex',
      detail: detail == null ? null : String(detail),
    };
    const auth = await anetSignAction('app_activity', payload);
    await apiFetch('/app/activity', {
      method: 'POST',
      body: JSON.stringify({
        source: 'web',
        action: payload.action,
        wallet: wallet,
        screen: 'dex',
        status: payload.status,
        client_version: 'web-dex',
        detail: payload.detail,
        auth,
      }),
    });
  } catch (_) { /* activity logging is non-critical */ }
}

async function getAccount(address) {
  return apiFetch(`/accounts/${address}`);
}

async function getAccountActivity(address, { limit = 25, offset = 0 } = {}) {
  return apiFetch(`/accounts/${encodeURIComponent(address)}/activity?limit=${limit}&offset=${offset}`);
}

async function getPoolBySymbol(symbol) {
  return apiFetch(`/dex/pools/${encodeURIComponent(symbol)}`);
}

/* ── EVM wallet (BNB Smart Chain / Ethereum) ──────────────────────
   ANET Core Wallet is the primary EVM wallet (EIP-6963, evm-wallets.js); any
   other browser wallet stays available. It holds BEP-20 wANET on BNB Smart
   Chain (Trade / Bridge tabs). Native ANET lives in the A Network app or in
   ANET Core Wallet (window.anet). */
function evmUserDisconnected() {
  try { return localStorage.getItem(EVM_DISCONNECTED_KEY) === '1'; } catch (_) { return false; }
}

function setEvmUserDisconnected(disconnected) {
  try {
    if (disconnected) localStorage.setItem(EVM_DISCONNECTED_KEY, '1');
    else localStorage.removeItem(EVM_DISCONNECTED_KEY);
  } catch (_) {}
}

// The wallet the user chose (ANET Core Wallet first), or window.ethereum where evm-wallets.js is not loaded.
function evmProvider() {
  const wallets = window.AnetEvmWallets;
  return (wallets ? wallets.provider() : window.ethereum) || null;
}

// Provider events of the chosen wallet, also after the user picks another one.
function evmOn(event, fn) {
  if (window.AnetEvmWallets) { window.AnetEvmWallets.on(event, fn); return; }
  if (window.ethereum && typeof window.ethereum.on === 'function') window.ethereum.on(event, fn);
}

function isMobileBrowser() {
  if (window.AnetAuth) return window.AnetAuth.isMobile();
  return /Android|iPhone|iPad|iPod/i.test(String(navigator.userAgent || ''));
}

// Mobile browsers have no wallet: say where wANET (BNB Smart Chain) and native ANET live. True when shown.
function offerEvmMobile() {
  if (evmProvider() || (window.AnetEvmWallets && window.AnetEvmWallets.others().length) || !isMobileBrowser()) return false;
  openAnetWalletModal('evm-mobile');
  return true;
}

// Records a user-approved EVM connection (header button or Trade tab).
async function markEvmConnected(address, chainId) {
  setEvmUserDisconnected(false);
  state.evmWallet.address = String(address || '');
  if (chainId != null) state.evmWallet.chainId = chainId;
  window.dispatchEvent(new CustomEvent('anet:evm-connected', { detail: { address: state.evmWallet.address, chainId: state.evmWallet.chainId } }));
  await refreshEvmBalance();
  updateEvmWalletUI();
}

// The header button opens the wallet picker: ANET Core Wallet first, other browser wallets below.
async function connectEvmWallet() {
  if (hydrateEvmWalletFromAppConnection()) {
    setEvmUserDisconnected(false);
    toast('Wallet connected from app session.', 'success', 2400);
    return;
  }
  if (INVESTOR_WEB_VIEW_ONLY) {
    toast('Investor web view uses the A Network wallet app for authorization.', 'info', 5000);
    openWalletApp('connect');
    return;
  }
  if (offerEvmMobile()) return;
  openAnetWalletModal('evm-connect');
}

// A picker button: ANET Core Wallet (net.a-network.wallet), another wallet's EIP-6963 rdns, or 'injected'.
async function connectEvmWith(id) {
  if (window.AnetEvmWallets && id) window.AnetEvmWallets.choose(id);
  const eth = evmProvider();
  if (!eth) { toast('Wallet not found. Install it, then reload this page.', 'error', 4000); return; }
  try {
    const accounts = await eth.request({ method: 'eth_requestAccounts' });
    const chainIdHex = await eth.request({ method: 'eth_chainId' });
    closeAnetWalletModal();
    await markEvmConnected(accounts[0], parseInt(chainIdHex, 16));
    toast('Wallet connected', 'success');
  } catch (e) {
    toast(e.message || 'Failed to connect wallet', 'error');
  }
}

// Forgets the external wallet on this site and asks it to revoke the site's
// account permission (wallets without wallet_revokePermissions ignore it).
async function disconnectEvmWallet() {
  setEvmUserDisconnected(true);
  try { localStorage.removeItem(APP_WALLET_CONNECTION_KEY); } catch (_) {}
  state.evmWallet.address = '';
  state.evmWallet.chainId = null;
  state.evmWallet.balance = null;
  updateEvmWalletUI();
  window.dispatchEvent(new CustomEvent('anet:evm-disconnected'));
  toast('Wallet disconnected', 'info');
  const eth = evmProvider();
  if (eth && typeof eth.request === 'function') {
    try { await eth.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }); } catch (_) {}
  }
}

async function refreshEvmBalance() {
  const eth = evmProvider();
  if (!state.evmWallet.address || !eth) return;
  try {
    const balHex = await eth.request({
      method: 'eth_getBalance',
      params: [state.evmWallet.address, 'latest'],
    });
    state.evmWallet.balance = parseInt(balHex, 16) / 1e18;
    updateEvmWalletUI();
  } catch (_) {}
}

function updateEvmWalletUI() {
  const disconnectBtn = document.getElementById('evm-disconnect-btn');
  if (disconnectBtn) disconnectBtn.style.display = state.evmWallet.address ? '' : 'none';
  const btn = document.getElementById('evm-wallet-btn');
  if (!btn) return;
  const { address, chainId, balance } = state.evmWallet;
  if (!address) {
    const emptyLabel = INVESTOR_WEB_VIEW_ONLY ? 'Open Wallet App' : 'Connect BNB / ETH';
    btn.innerHTML = `<span class="dot"></span><span>${emptyLabel}</span>`;
    btn.className = 'wallet-btn';
  } else {
    const chain = EVM_CHAINS[chainId];
    // BNB Chain testnet (97), where the P2P tab's Testnet switches the wallet, is not in the chain list above.
    const sym = chain ? chain.symbol : chainId === 97 ? 'tBNB' : 'ETH';
    btn.innerHTML = `<span class="dot"></span><span class="addr">${shortAddr(address)}</span><span style="color:var(--muted-2);">${balance != null ? fmt(balance, 4) + ' ' + sym : ''}</span>`;
    btn.className = 'wallet-btn connected';
  }
  // propagate to bridge/swap UI
  updateBridgeWalletDisplay();
}

/* EVM chain switching */
async function switchEvmChain(chainId) {
  const eth = evmProvider();
  if (!eth) return;
  const chainHex = '0x' + chainId.toString(16);
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainHex }] });
    state.evmWallet.chainId = chainId;
    await refreshEvmBalance();
    updateEvmWalletUI();
  } catch (e) {
    if (e.code === 4902) {
      const cfg = EVM_CHAINS[chainId];
      if (!cfg) return;
      try {
        await eth.request({
          method: 'wallet_addEthereumChain',
          params: [{ chainId: chainHex, chainName: cfg.name, rpcUrls: [cfg.rpc], nativeCurrency: { name: cfg.symbol, symbol: cfg.symbol, decimals: 18 } }],
        });
        state.evmWallet.chainId = chainId;
        await refreshEvmBalance();
        updateEvmWalletUI();
      } catch (err) {
        toast(err.message || 'Failed to add chain', 'error');
      }
    }
  }
}

/* ── ANET wallet connect modal ──────────────────────────────────────────────
   Connect with "Continue with A Network" (ANET Auth) or ANET Core Wallet
   (window.anet). The DEX never asks for a recovery phrase or private key. A wallet
   saved in this browser by an earlier version (encrypted keystore, see
   anet-wallet.js) is kept: it can still be unlocked with its password, backed
   up or removed, but no keystore is ever created from a pasted secret. */
let _anetWalletMode = 'connect'; // 'connect' | 'auth' | 'app-pending' | 'notice' | 'unlock' | 'manage' | 'reveal' | 'evm-mobile'

function defaultAnetWalletModalMode() {
  const W = window.AnetWallet;
  if (state.anetWallet.viaAuth) return 'auth';
  if (state.anetWallet.viaExtension) return 'connect';
  if (W && W.isUnlocked()) return 'manage';
  if (state.anetAuth.signedIn) return 'auth';
  return 'connect';
}

function openAnetWalletModal(mode) {
  if (INVESTOR_WEB_VIEW_ONLY) {
    toast('Open the A Network wallet app to authorize.', 'info', 5000);
    openWalletApp('connect');
    return;
  }
  _anetWalletMode = mode || defaultAnetWalletModalMode();
  renderAnetWalletModal();
  const overlay = document.getElementById('anet-wallet-modal');
  if (overlay) overlay.classList.add('open');
}

function closeAnetWalletModal() {
  const overlay = document.getElementById('anet-wallet-modal');
  if (overlay) overlay.classList.remove('open');
}

// Kept for the header button onclick.
function connectAnetWallet() { openAnetWalletModal(); }

function switchAnetWalletMode(mode) { _anetWalletMode = mode; renderAnetWalletModal(); }

function rpcAdvancedHtml() {
  const rpc = escapeHtml(CHAIN_API);
  return `
    <details class="anet-advanced" style="margin-top:14px;">
      <summary style="cursor:pointer;font-size:13px;color:var(--muted-2);">Advanced: RPC endpoint</summary>
      <div style="margin-top:10px;">
        <label class="form-label" for="anet-rpc-input">A Network L1 RPC URL</label>
        <input class="form-input" id="anet-rpc-input" type="text" spellcheck="false"
               autocomplete="off" value="${rpc}" placeholder="https://explorer.a-network.net">
        <div style="display:flex;gap:8px;margin-top:8px;">
          <button class="btn btn-outline btn-sm" type="button" data-click="useCustomRpc">Use this node</button>
          <button class="btn btn-ghost btn-sm" type="button" data-click="resetCustomRpc">Reset to default</button>
        </div>
        <p style="font-size:13px;color:var(--muted-2);margin:8px 0 0;">
          Point the DEX at the public RPC or another node this page's security policy (connect-src) lists. Page reloads on change.
        </p>
      </div>
    </details>`;
}

function renderAnetWalletModal() {
  const body = document.getElementById('anet-wallet-modal-body');
  const titleEl = document.getElementById('anet-modal-title');
  if (!body) return;
  const setTitle = (text) => { if (titleEl) titleEl.textContent = text; };
  const W = window.AnetWallet;
  const hasVault = !!(W && W.hasVault());
  const unlocked = !!(W && W.isUnlocked());

  // ── BNB Smart Chain / Ethereum: ANET Core Wallet first, other browser wallets below ─────
  if (_anetWalletMode === 'evm-connect') {
    setTitle('CONNECT BNB / ETH WALLET');
    const wallets = window.AnetEvmWallets;
    const core = wallets ? wallets.core() : null;
    const others = wallets ? wallets.others() : (window.ethereum ? [{ info: { rdns: 'injected', name: 'Browser wallet', icon: '' } }] : []);
    const icon = (w) => (w.info.icon ? `<img src="${escapeHtml(w.info.icon)}" alt="" width="18" height="18">` : '');
    const coreRdns = wallets ? wallets.CORE_RDNS : 'net.a-network.wallet';
    const installUrl = wallets ? wallets.INSTALL_URL : 'https://a-network.net/wallet/download.html';
    body.innerHTML = `
      ${core
        ? `<button class="btn btn-primary btn-full" type="button" data-click="connectEvmWith" data-arg="${escapeHtml(coreRdns)}">${icon(core)}Connect ANET Core Wallet</button>`
        : `<a class="btn btn-primary btn-full" href="${escapeHtml(installUrl)}" target="_blank" rel="noopener">Install ANET Core Wallet</a>
           <div class="info-box">ANET Core Wallet was not found in this browser. Install it, then reload this page.</div>`}
      <div class="evm-other">
        <span>Other browser wallet</span>
        <button type="button" class="tip-btn" aria-label="About other wallets" aria-expanded="false" aria-controls="tip-evm-other"></button>
      </div>
      ${others.length
        ? others.map((w) => `<button class="btn btn-ghost btn-sm btn-full" type="button" data-click="connectEvmWith" data-arg="${escapeHtml(w.info.rdns)}">${icon(w)}${escapeHtml(w.info.name)}</button>`).join('')
        : '<p class="evm-none">None found.</p>'}`;
    return;
  }

  // ── A mobile browser without a wallet ─────
  if (_anetWalletMode === 'evm-mobile') {
    setTitle('BNB / ETH WALLET');
    body.innerHTML = `
      <div class="info-box">
        This mobile browser has no wallet. For <strong>wANET (BEP-20) on BNB Smart Chain</strong>,
        open this page in your wallet app's browser.
      </div>
      <div class="info-box">Native ANET lives in the A Network app (or ANET Core Wallet on desktop).</div>
      <button class="btn btn-outline btn-full" type="button" data-click="openAppFromModal">Open the A Network app</button>`;
    return;
  }

  // ── Waiting for approval in the A Network app ─────────────────────────────
  if (_anetWalletMode === 'app-pending') {
    const req = state.anetAuth.request || {};
    const created = req.created || {};
    const deepLink = /^anetwork:\/\//i.test(String(created.deep_link || ''))
      ? String(created.deep_link)
      : `anetwork://sign?request=${encodeURIComponent(created.id || '')}`;
    const expires = Date.parse(created.expires_at);
    const mobile = isMobileBrowser();
    setTitle('APPROVE IN THE A NETWORK APP');
    body.innerHTML = `
      <div class="info-box"><strong>${escapeHtml(req.summary || 'Signature request')}</strong></div>
      <div class="info-box">
        Open the A Network app${mobile ? '' : ' on your phone'} and approve this request. Nothing is signed or
        submitted until you approve it there; you can also reject it in the app.${Number.isFinite(expires) ? ` It expires at ${escapeHtml(new Date(expires).toLocaleTimeString())}.` : ''}
      </div>
      ${mobile ? `<a class="btn btn-primary btn-full" href="${escapeHtml(deepLink)}">Open the A Network app</a>` : ''}
      <div style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted-2);"><span class="spinner"></span> Waiting for approval…</div>
      <button class="btn btn-ghost btn-full" type="button" data-click="closeAnetWalletModal">Hide</button>`;
    return;
  }

  // ── One-time notice for a wallet saved by an earlier version ──────────────
  if (_anetWalletMode === 'notice') {
    setTitle('WALLET IMPORT REMOVED');
    body.innerHTML = `
      <div class="warn-box">
        Seed phrase and private-key import has been removed from the DEX. Connect with the
        <strong>ANET Core Wallet</strong> or the <strong>A Network app</strong> instead.
        Never paste a recovery phrase or private key into a website.
      </div>
      ${hasVault ? `<div class="info-box">
        Your wallet saved in this browser (<strong style="word-break:break-all;">${escapeHtml(W.vaultAddress())}</strong>) has not been deleted.
        You can still unlock it here with its password, or move it into ANET Core Wallet
        (unlock it, then use Show private key).
      </div>` : ''}
      <button class="btn btn-primary btn-full" type="button" data-click="continueWithAnetwork">Continue with A Network</button>
      ${hasVault ? `<button class="btn btn-outline btn-full" type="button" data-click="switchAnetWalletMode" data-arg="unlock">Unlock saved wallet</button>` : ''}
      <button class="btn btn-ghost btn-full" type="button" data-click="closeAnetWalletModal">Got it</button>`;
    return;
  }

  // ── Signed in with A Network ──────────────────────────────────────────────
  if (_anetWalletMode === 'auth' && state.anetAuth.signedIn) {
    setTitle('A NETWORK ACCOUNT');
    const a = state.anetAuth;
    const wallet = a.wallet;
    const active = state.anetWallet.viaAuth;
    const acct = (active && state.anetWallet.account) || {};
    const sessions = Number(acct.sessions || 0);
    const bal = active && state.anetWallet.balance != null ? fmt(parseFloat(ants2anet(state.anetWallet.balance)), 8) + ' ANET' : '—';
    const fee = networkFeeText();
    const walletHtml = wallet
      ? `<strong style="font-size:13px;word-break:break-all;">${escapeHtml(wallet)}</strong>
        <div style="margin-top:8px;font-size:13px;">Balance: <strong>${bal}</strong> · Sessions: <strong>${fmt(sessions, 0)}</strong></div>
        ${lockedAnetHtml(acct)}
        <div style="margin-top:4px;font-size:13px;">${sessions >= 1000
          ? '✓ Eligible: 1,000+ verified sessions.'
          : `Native DEX swaps need <strong>1,000 verified sessions</strong> (${fmt(sessions, 0)} so far) until block 60,000; from then (ANET Core 0.10.0), any wallet’s unlocked ANET (L1). Sending unlocked ANET (L1) needs no sessions.`}</div>
        <a href="${escapeHtml(CHAIN_API)}/explorer/accounts/${encodeURIComponent(wallet)}" target="_blank" rel="noopener" style="font-size:13px;">View on Explorer ↗</a>`
      : 'This account has no ANET wallet yet. Create one in the A Network app, then continue with A Network again.';
    const proofHtml = !wallet ? '' : a.proven
      ? `<div class="success-box">✓ Wallet ownership verified. Transactions are signed by ${a.extensionMatch ? 'ANET Core Wallet' : 'the A Network app'}.</div>`
      : !(window.AnetAuth && window.AnetAuth.session())
        ? `<div class="warn-box">Your A Network sign-in expired. Continue with A Network again to verify this wallet.</div>
          <button class="btn btn-primary btn-full" type="button" data-click="continueWithAnetwork">Continue with A Network</button>`
        : `<button class="btn btn-primary btn-full" id="anet-auth-verify-btn" type="button" data-click="verifyAnetAuthWallet">Verify wallet ownership</button>
          <div class="info-box">Required once before your first transaction: ${a.extensionMatch ? 'your ANET Core Wallet' : 'the A Network app'} signs a one-time challenge.</div>`;
    body.innerHTML = `
      <div class="info-box">
        <div style="font-size:13px;color:var(--muted-2);margin-bottom:4px;">Signed in${a.name ? ' as ' + escapeHtml(a.name) : ''} · account wallet</div>
        ${walletHtml}
      </div>
      ${proofHtml}
      ${wallet && hasAnetExtension() && !a.extensionMatch ? `<button class="btn btn-outline btn-full" type="button" data-click="useExtensionForAuthWallet">Sign with ANET Core Wallet</button>` : ''}
      ${fee ? `<div class="info-box">${escapeHtml(fee)} per signed action.</div>` : ''}
      <div class="info-box">Signing in identifies your account only and never authorizes a transaction. Every action is approved and signed by your wallet.</div>
      <button class="btn btn-ghost btn-full" type="button" data-click="signOutAnetAuth">Sign out</button>
      ${rpcAdvancedHtml()}`;
    return;
  }

  // ── Wallet saved by an earlier version: manage ────────────────────────────
  if (_anetWalletMode === 'manage' && unlocked) {
    setTitle('SAVED BROWSER WALLET');
    const addr = state.anetWallet.address || W.currentAddress();
    const bal = state.anetWallet.balance != null ? fmt(parseFloat(ants2anet(state.anetWallet.balance)), 8) + ' ANET' : '—';
    body.innerHTML = `
      <div class="info-box" style="word-break:break-all;">
        <div style="font-size:13px;color:var(--muted-2);margin-bottom:4px;">Your L1 address</div>
        <strong style="font-size:13px;">${escapeHtml(addr)}</strong>
        <div style="margin-top:8px;font-size:13px;">Balance: <strong>${bal}</strong></div>
        ${lockedAnetHtml(state.anetWallet.account)}
        <a href="${escapeHtml(CHAIN_API)}/explorer/accounts/${encodeURIComponent(addr)}" target="_blank" rel="noopener" style="font-size:13px;">View on Explorer ↗</a>
      </div>
      <div class="info-box">This wallet was saved in this browser by an earlier version of the DEX. To move it into ANET Core Wallet, use Show private key and import it in the extension.</div>
      <button class="btn btn-primary btn-full" type="button" data-click="lockAnetWallet" style="margin-top:12px;">Lock wallet</button>
      <div style="display:flex;gap:8px;margin-top:8px;">
        <button class="btn btn-outline btn-sm" type="button" data-click="switchAnetWalletMode" data-arg="reveal" style="flex:1;">Show private key</button>
        <button class="btn btn-ghost btn-sm" type="button" data-click="forgetAnetWallet" style="flex:1;color:#c5221f;">Remove from device</button>
      </div>
      ${rpcAdvancedHtml()}`;
    return;
  }

  // ── Reveal private key (backup / move to the extension) ───────────────────
  if (_anetWalletMode === 'reveal' && hasVault) {
    setTitle('SHOW PRIVATE KEY');
    body.innerHTML = `
      <div class="warn-box">Warning: Never share your private key. Anyone with it controls your funds. Import it only into ANET Core Wallet or the A Network app, never into a website.</div>
      <div class="form-group">
        <label class="form-label" for="anet-reveal-pw">Password</label>
        <input class="form-input" id="anet-reveal-pw" type="password" autocomplete="off" placeholder="Your wallet password">
      </div>
      <button class="btn btn-primary btn-full" type="button" data-click="revealAnetPrivateKey">Reveal</button>
      <div id="anet-reveal-output" style="display:none;margin-top:12px;"></div>
      <button class="btn btn-ghost btn-sm" type="button" data-click="switchAnetWalletMode" data-arg="manage" style="margin-top:10px;">← Back</button>`;
    return;
  }

  // ── Unlock a wallet saved by an earlier version ───────────────────────────
  if (_anetWalletMode === 'unlock' && hasVault) {
    setTitle('UNLOCK SAVED WALLET');
    body.innerHTML = `
      <div class="info-box">
        Wallet saved in this browser by an earlier version:<br><strong style="font-size:13px;word-break:break-all;">${escapeHtml(W.vaultAddress())}</strong>
      </div>
      <div class="form-group" style="margin-top:12px;">
        <label class="form-label" for="anet-unlock-password">Password</label>
        <input class="form-input" id="anet-unlock-password" type="password" autocomplete="current-password"
               placeholder="Your wallet password">
      </div>
      <button class="btn btn-primary btn-full" type="button" data-click="submitAnetUnlock">Unlock</button>
      <div style="display:flex;gap:8px;margin-top:10px;">
        <button class="btn btn-ghost btn-sm" type="button" data-click="switchAnetWalletMode" data-arg="connect" style="flex:1;">← Back</button>
        <button class="btn btn-ghost btn-sm" type="button" data-click="forgetAnetWallet" style="flex:1;color:#c5221f;">Forget</button>
      </div>
      ${rpcAdvancedHtml()}`;
    return;
  }

  // ── Connect (default) ─────────────────────────────────────────────────────
  setTitle('CONNECT ANET WALLET');
  const extConnected = !!(state.anetWallet.viaExtension && state.anetWallet.address);
  body.innerHTML = `
    ${extConnected ? `<div class="info-box">
      Connected with ANET Core Wallet:<br><strong style="font-size:13px;word-break:break-all;">${escapeHtml(state.anetWallet.address)}</strong><br>
      <button class="btn btn-ghost btn-sm" type="button" data-click="disconnectAnetWallet" style="margin-top:8px;">Disconnect</button>
    </div>` : ''}
    <button class="btn btn-primary btn-full" type="button" data-click="continueWithAnetwork">Continue with A Network</button>
    <div class="info-box">
      Sign in with your A Network account. Your wallet address loads automatically. Trades are
      signed in ANET Core Wallet that holds this wallet; the A Network app approves sign-ins and transfers.
    </div>
    ${hasAnetExtension() && !extConnected ? `<button class="btn btn-outline btn-full" type="button" data-click="connectExtensionFromModal">Connect ANET Core Wallet</button>` : ''}
    <button class="btn btn-ghost btn-full" type="button" data-click="openWalletApp" data-arg="connect">Open the A Network app</button>
    ${hasVault && !unlocked ? `<div class="info-box">
      Wallet saved in this browser by an earlier version:<br><strong style="font-size:13px;word-break:break-all;">${escapeHtml(W.vaultAddress())}</strong><br>
      <button class="btn btn-ghost btn-sm" type="button" data-click="switchAnetWalletMode" data-arg="unlock" style="margin-top:8px;">Unlock saved wallet</button>
    </div>` : ''}
    <div class="warn-box">A Network never asks for your recovery phrase or private key on a website. Never paste them into any site.</div>
    ${rpcAdvancedHtml()}`;
}

// Shown once to browsers that still hold a wallet saved by an earlier version.
function maybeShowLegacyVaultNotice() {
  const W = window.AnetWallet;
  if (!W || !W.hasVault()) return;
  try {
    if (localStorage.getItem(LEGACY_VAULT_NOTICE_KEY)) return;
    localStorage.setItem(LEGACY_VAULT_NOTICE_KEY, String(Date.now()));
  } catch (_) {
    return;
  }
  openAnetWalletModal('notice');
}

async function useExtensionForAuthWallet() {
  if (!hasAnetExtension()) return;
  try {
    const res = await window.anet.connect();
    const addr = normSym((res && res.address) || (await window.anet.getAddress()));
    bindAnetExtensionEvents();
    if (!(await refreshAuthSignerMatch())) {
      toast(`The extension holds a different wallet (${shortAddr(addr)}). To trade, use the extension with ${shortAddr(state.anetAuth.wallet)}.`, 'info', 7000);
    }
    renderAnetWalletModal();
  } catch (e) {
    toast(e.message || 'Extension connect failed', 'error');
  }
}

async function submitAnetUnlock() {
  const pw = document.getElementById('anet-unlock-password')?.value || '';
  if (!pw) { toast('Enter your password', 'error'); return; }
  try {
    const addr = await window.AnetWallet.unlock(pw);
    await afterAnetUnlock(addr, 'unlocked');
  } catch (e) {
    toast(e.message || 'Unlock failed', 'error');  }
}

async function revealAnetPrivateKey() {
  const pw = document.getElementById('anet-reveal-pw')?.value || '';
  const out = document.getElementById('anet-reveal-output');
  if (!pw) { toast('Enter your password', 'error'); return; }
  try {
    const hex = await window.AnetWallet.revealPrivateKey(pw);
    if (out) {
      out.style.display = 'block';
      out.innerHTML = `<div class="info-box" style="word-break:break-all;font-family:monospace;font-size:13px;">${escapeHtml(hex)}</div>`;
    }
  } catch (e) {
    toast(e.message || 'Could not reveal key', 'error');
  }
}

async function afterAnetUnlock(addr, how) {
  state.anetWallet = { address: addr, sessionToken: 'native', balance: null, assets: {}, account: null, viaExtension: false, viaAuth: false };
  updateAnetWalletUI();
  closeAnetWalletModal();
  toast('ANET wallet connected: ' + shortAddr(addr), 'success');
  try { await refreshAnetBalance(); } catch (_) {}
  recordChainActivity('web_dex_connect', how, null);
}

function lockAnetWallet() {
  if (window.AnetWallet) window.AnetWallet.lock();
  state.anetWallet = { address: '', sessionToken: '', balance: null, assets: {}, account: null, viaExtension: false, viaAuth: false };
  updateAnetWalletUI();
  closeAnetWalletModal();
  toast('Wallet locked', 'info');
}

// Sign out (ANET Auth), disconnect the extension, or lock the saved wallet.
function disconnectAnetWallet() {
  if (state.anetWallet.viaAuth) { signOutAnetAuth(); return; }
  if (state.anetWallet.viaExtension) {
    if (hasAnetExtension()) window.anet.disconnect().catch(() => {});
    state.anetWallet = { address: '', sessionToken: '', balance: null, assets: {}, account: null, viaExtension: false, viaAuth: false };
    updateAnetWalletUI();
    closeAnetWalletModal();
    toast('ANET Core Wallet disconnected', 'info');
    return;
  }
  lockAnetWallet();
}

function forgetAnetWallet() {
  if (!confirm('Remove this wallet from this browser?\n\nBack it up first (Show private key): it cannot be recovered here.')) return;
  if (window.AnetWallet) window.AnetWallet.forget();
  if (!state.anetWallet.viaAuth && !state.anetWallet.viaExtension) {
    state.anetWallet = { address: '', sessionToken: '', balance: null, assets: {}, account: null, viaExtension: false, viaAuth: false };
  }
  updateAnetWalletUI();
  _anetWalletMode = 'connect';
  renderAnetWalletModal();
  toast('Wallet removed from this device', 'info');
}

function setCustomRpc(url) {
  const u = String(url || '').trim().replace(/\/+$/, '');
  if (u && !/^https:\/\//i.test(u)) { toast('RPC URL must start with https://', 'error'); return; }
  if (u && u !== DEFAULT_CHAIN_API && !cspAllowsConnect(u)) {
    toast('This page may only call the nodes its security policy lists; the browser would block that one.', 'error', 6000);
    return;
  }
  if (u && u !== DEFAULT_CHAIN_API && !window.confirm(
    `Use ${u} as your A Network node?\n\nOnly use a node you run or fully trust. ` +
    'A dishonest node can show false balances, prices and pools.'
  )) return;
  try {
    if (u) localStorage.setItem(CHAIN_API_OVERRIDE_KEY, u);
    else localStorage.removeItem(CHAIN_API_OVERRIDE_KEY);
  } catch (_) {}
  toast('RPC endpoint updated — reloading…', 'success', 1500);
  setTimeout(() => location.reload(), 700);
}

function showCustomNodeBanner() {
  const bar = document.createElement('div');
  bar.setAttribute('role', 'alert');
  bar.style.cssText = 'position:sticky;top:0;z-index:9999;display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap;padding:8px 12px;background:#b45309;color:#fff;font-size:13px;font-weight:600;';
  const text = document.createElement('span');
  text.textContent = `Custom node in use: ${CHAIN_API} — balances and prices come from this node, not the official A Network RPC.`;
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'btn btn-ghost btn-sm';
  reset.style.cssText = 'color:#fff;border:1px solid rgba(255,255,255,.7);';
  reset.textContent = 'Use official node';
  reset.addEventListener('click', () => setCustomRpc(''));
  bar.append(text, reset);
  document.body.prepend(bar);
}

function walletViaLabel() {
  if (state.anetWallet.viaAuth) return ' · A Network';
  return state.anetWallet.viaExtension ? ' · Ext' : '';
}

function updateAnetWalletUI() {
  const btn = document.getElementById('anet-wallet-btn');
  if (btn) {
    const { address, balance } = state.anetWallet;
    if (!address) {
      btn.innerHTML = '<span class="dot"></span><span>Connect ANET Wallet</span>';
      btn.className = 'wallet-btn';
    } else {
      const anet = balance != null ? ants2anet(balance) : '—';
      const balLabel = balance != null ? fmt(parseFloat(anet), 4) + ' ANET' : '';
      btn.innerHTML = `<span class="dot"></span><span class="addr">${shortAddr(address)}</span><span style="color:var(--muted-2);">${balLabel}${walletViaLabel()}</span>`;
      btn.className = 'wallet-btn connected';
    }
  }
  // update balance displays in swap/liq UI
  updateSwapFromBalance();
  updateBridgeWalletDisplay();
  renderLockedAnet();
  // Hide wallet hint once ANET wallet is connected
  const hint = document.getElementById('wallet-hint');
  if (hint) hint.style.display = state.anetWallet.address ? 'none' : 'block';
  // keep cashout panel in sync if it's visible
  if (state.activeTab === 'cashout') initCashoutTab();
  // keep the portfolio tab in sync if it's visible (state-only, no re-fetch)
  if (state.activeTab === 'portfolio') renderPortfolioSummary();
  renderAnrc20TokenStudio();
  // keep the Open L1 Market status current
  openL1MarketRefresh();
}

// AIP-2: "Locked: X ANET (i)" under the wallet balances while some of the wallet's ANET is still vesting.
function renderLockedAnet() {
  const bal = window.AnetUI.balances(state.anetWallet.address ? state.anetWallet.account : null);
  document.querySelectorAll('.locked-anet').forEach((line) => { line.hidden = !(bal.locked > 0); });
  document.querySelectorAll('.locked-anet-amount').forEach((el) => { el.textContent = fmt(bal.locked / ANTS_PER_ANET, 4); });
  const next = document.getElementById('tip-locked-next');
  if (next) {
    next.textContent = bal.next ? `Next unlock: ${fmt(bal.next.ants / ANTS_PER_ANET, 4)} ANET on ${bal.next.date}.` : '';
    next.hidden = !bal.next;
  }
}

function lockedAnetHtml(acct) {
  const locked = window.AnetUI.balances(acct).locked;
  return locked > 0
    ? `<div style="margin-top:4px;font-size:13px;">Locked: <strong>${fmt(locked / ANTS_PER_ANET, 8)} ANET</strong> <button type="button" class="tip-btn" aria-label="About locked ANET" aria-expanded="false" aria-controls="tip-locked"></button></div>`
    : '';
}

/* ── Tab navigation ─────────────────────────── */
function setTab(name) {
  state.activeTab = name;
  document.querySelectorAll('.dex-tabs [role="tab"]').forEach(b => {
    const selected = b.dataset.tab === name;
    b.classList.toggle('active', selected);
    b.setAttribute('aria-selected', String(selected));
  });
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
  if (name === 'markets') {
    renderMarketsTable();
    renderMarketMicrostructure();
    refreshMarketActivity();
  }
  if (name === 'liquidity')   { renderLiquidityPools(); openL1MarketRefresh(); }
  if (name === 'multichain')  renderMultiChainTab();
  if (name === 'cashout')     initCashoutTab();
  if (name === 'portfolio')   refreshPortfolio();
  if (name === 'tokens')      renderAnrc20TokenStudio();
  if (name === 'prices' && window.AnetMarkets) window.AnetMarkets.open();
  if (name === 'p2p' && window.AnetP2P) window.AnetP2P.open();
}

// A link to a tab opens it, e.g. dex.html#p2p (ANET Core Wallet's Buy ANET).
window.addEventListener('load', () => {
  const name = location.hash.slice(1);
  if (/^[\w-]+$/.test(name) && document.querySelector(`.tab-btn[data-tab="${name}"]:not([hidden])`)) setTab(name);
});

/* ── Cash Out tab ───────────────────────────── */
function initCashoutTab() {
  // Sync wallet state into the cashout panel
  const addrEl   = document.getElementById('co-anet-addr');
  const balEl    = document.getElementById('co-anet-balance');
  const pillEl   = document.getElementById('co-wallet-status-pill');
  const btnEl    = document.getElementById('co-connect-btn');
  const step1    = document.getElementById('cstep-1');
  const step2    = document.getElementById('cstep-2');

  if (state.anetWallet.address) {
    if (addrEl) addrEl.textContent = state.anetWallet.address;
    if (balEl)  balEl.textContent  = fmt(state.anetWallet.balance / ANTS_PER_ANET, 4);
    if (pillEl) { pillEl.textContent = 'Connected'; pillEl.className = 'pill live green'; }
    if (btnEl)  { btnEl.textContent = 'Wallet Connected ✓'; btnEl.disabled = true; }
    if (step1)  step1.classList.add('done');
    if (step2)  step2.classList.add('active');
  } else {
    if (addrEl) addrEl.textContent = '—';
    if (balEl)  balEl.textContent  = '—';
    if (pillEl) { pillEl.textContent = 'Not connected'; pillEl.className = 'pill'; }
    if (btnEl)  { btnEl.textContent = 'Connect ANET Wallet'; btnEl.disabled = false; }
    if (step1)  step1.classList.remove('done');
    if (step2)  step2.classList.remove('active');
  }
}

let _cashoutQuoteTimer = null;
async function getCashoutQuote() {
  const amtEl    = document.getElementById('co-anet-in');
  const stableEl = document.getElementById('co-stable-token');
  const qBox     = document.getElementById('co-quote-box');
  const recvEl   = document.getElementById('co-receive-amt');
  const feeEl    = document.getElementById('co-fee-amt');
  const impEl    = document.getElementById('co-impact');
  const swapBtn  = document.getElementById('co-swap-btn');

  if (!amtEl || !stableEl) return;
  const amt = parseFloat(amtEl.value);
  if (isNaN(amt) || amt <= 0) {
    if (qBox)    qBox.style.display = 'none';
    if (swapBtn) { swapBtn.disabled = true; swapBtn.textContent = 'Get a quote first'; }
    return;
  }

  // debounce 450ms
  clearTimeout(_cashoutQuoteTimer);
  _cashoutQuoteTimer = setTimeout(async () => {
    if (swapBtn) { swapBtn.disabled = true; swapBtn.textContent = 'Getting quote…'; }
    try {
      const stable = normSym(stableEl.value);
      const q = await getSwapQuote({ tokenSymbol: stable, amountIn: anet2ants(amt), anetToToken: true });
      const amtOut  = tokenUnitsToAmount(stable, q.amount_out || 0);
      const fee     = parseInt(q.fee_paid || 0) / ANTS_PER_ANET;
      const impact  = (parseInt(q.price_impact_bps || 0, 10) / 100).toFixed(2);

      if (recvEl)  recvEl.textContent = `${fmt(amtOut, 4)} ${stable}`;
      if (feeEl)   feeEl.textContent  = `${fmt(fee, 6)} ANET`;
      const netFeeRow = document.getElementById('co-network-fee-row');
      if (netFeeRow) {
        netFeeRow.style.display = networkFeeActive() ? 'flex' : 'none';
        const netFeeEl = document.getElementById('co-network-fee-amt');
        if (netFeeEl && networkFeeActive()) netFeeEl.textContent = networkFeeAmountText(state.networkFee.fixed_fee_ants);
      }
      if (impEl)   { impEl.textContent = `${impact}%`; impEl.style.color = parseFloat(impact) > 2 ? 'var(--warn)' : ''; }
      if (qBox)    qBox.style.display  = 'flex';
      if (swapBtn) {
        swapBtn.disabled    = !state.anetWallet.address;
        swapBtn.textContent = state.anetWallet.address
          ? `Swap ${fmt(amt,4)} ANET → ${fmt(amtOut,4)} ${stable}`
          : 'Connect wallet first';
      }
      // cache quote for doCashout
      state._cashoutQuote = { amt, amtOut, stable, amountOutUnits: String(q.amount_out || '0') };
    } catch (e) {
      if (qBox)    qBox.style.display = 'none';
      if (swapBtn) { swapBtn.disabled = true; swapBtn.textContent = e.message || 'Quote failed'; }
    }
  }, 450);
}

function setCashoutMax() {
  const amtEl = document.getElementById('co-anet-in');
  if (!amtEl) return;
  const bal = state.anetWallet.balance / ANTS_PER_ANET;
  if (!bal || bal <= 0) { toast('Connect your ANET wallet first', 'error'); return; }
  // Leave a tiny buffer for any chain fees (ANET L1 fees are negligible but good practice)
  amtEl.value = fmt(Math.max(0, bal - 0.001), 8);
  getCashoutQuote();
}

async function doCashout() {
  if (INVESTOR_WEB_VIEW_ONLY) {
    toast('Cashout is executed in the A Network wallet app.', 'info', 5000);
    openWalletApp('cashout');
    return;
  }
  if (!anetSignerReady()) {
    ensureAnetSigner();
    return;
  }
  if (!state._cashoutQuote) { toast('Get a quote first', 'error'); return; }

  const { amt, stable, amountOutUnits } = state._cashoutQuote;
  if (!amt || amt <= 0) { toast('Invalid amount', 'error'); return; }
  // Same protection as Trade: the swap reverts if the price moved past tolerance.
  const minAmountOut = BigInt(amountOutUnits || '0') > 0n
    ? applySlippageUnits(amountOutUnits, Number(state.slippage) || 1)
    : null;

  const btn      = document.getElementById('co-swap-btn');
  const statusEl = document.getElementById('co-swap-status');

  btn.disabled    = true;
  btn.textContent = 'Swapping…';
  if (statusEl) { statusEl.className = 'swap-status show loading'; statusEl.innerHTML = '<span class="spinner"></span> Broadcasting transaction…'; }

  try {
    const result = await executeSwap({
      trader:      state.anetWallet.address,
      tokenSymbol: stable,
      amountIn:    anet2ants(amt),
      anetToToken: true,
      minAmountOut,
    });

    const received = tokenUnitsToAmount(stable, result.amount_out || 0);

    appendLocalTrade({
      side: 'SELL',
      pair: `ANET/${stable}`,
      tokenSymbol: stable,
      amountBase: amt,
      amountQuote: received,
      anetToToken: true,
      source: 'DEX',
      timestamp: Date.now(),
    });

    if (statusEl) {
      statusEl.className   = 'swap-status show success';
      statusEl.textContent = `✓ Swapped ${fmt(amt,4)} ANET → ${fmt(received,4)} ${stable}. Your ${stable} is now in your ANET L1 wallet.`;
    }
    toast(`Swap successful! ${fmt(received,4)} ${stable} is in your ANET wallet. Bridge to EVM launches in Phase 2.`, 'success', 8000);

    // Mark step 2 done, step 3 active
    const s2 = document.getElementById('cstep-2');
    const s3 = document.getElementById('cstep-3');
    if (s2) s2.classList.add('done');
    if (s3) s3.classList.add('active');

    state._cashoutQuote = null;
    document.getElementById('co-anet-in').value = '';
    document.getElementById('co-quote-box').style.display = 'none';
    btn.textContent = 'Swap complete ✓';
    await Promise.all([refreshPools(), refreshAnetBalance()]);
    initCashoutTab(); // refresh balance display
  } catch (e) {
    if (statusEl) { statusEl.className = 'swap-status show error'; statusEl.textContent = `✕ ${e.message || 'Swap failed'}`; }
    toast(e.message || 'Swap failed', 'error');
    btn.disabled    = false;
    btn.textContent = 'Retry Swap';
  }
}

function submitBridgeNotify() {
  const emailEl  = document.getElementById('co-notify-email');
  const statusEl = document.getElementById('co-notify-status');
  if (!emailEl || !statusEl) return;

  const email = emailEl.value.trim();
  // Basic email format validation
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    statusEl.style.display = 'block';
    statusEl.style.color   = 'var(--error)';
    statusEl.textContent   = 'Please enter a valid email address.';
    return;
  }

  // Opens a mailto to the team — can be replaced with a real API endpoint later
  const subject = encodeURIComponent('ANET Bridge Phase 2 — Notify Me');
  const body    = encodeURIComponent(`Please notify me when the ANET L1 bridge goes live.\n\nEmail: ${email}`);
  window.open(`mailto:hello@a-network.net?subject=${subject}&body=${body}`, '_blank');

  emailEl.value          = '';
  statusEl.style.display = 'block';
  statusEl.style.color   = 'var(--accent-2)';
  statusEl.textContent   = '✓ Request sent! We will email you when the bridge launches.';
}

/* ── Smart-contract bridge: EVM → ANET L1 ──── */

/**
 * Returns a minimal ethers-like JSON-RPC call helper using the connected wallet's provider directly.
 * We avoid a full ethers.js import to stay dependency-free in this static file.
 */
function bridgeRpcCall(method, params) {
  const eth = evmProvider();
  if (!eth) return Promise.reject(new Error('Connect your BNB / ETH wallet first.'));
  return eth.request({ method, params });
}

function bridgeEncodeABI(fnSig, ...args) {
  // Minimal ABI encoder for the two swap functions (no ethers dependency needed).
  // fnSig: 'swapNativeForAnet(string)' | 'swapTokenForAnet(address,uint256,string)'
  const keccak4 = (sig) => {
    // 4-byte selector: first 4 bytes of keccak256(signature)
    // We pre-compute these rather than importing keccak256.
    const selectors = {
      'swapNativeForAnet(string)':                  '0x4b2c3a5e',
      'swapTokenForAnet(address,uint256,string)':   '0x6b9d2f1a',
      'approve(address,uint256)':                   '0x095ea7b3',
      'allowance(address,address)':                 '0xdd62ed3e',
      'feeBps()':                                   '0x90b98a11',
      'paused()':                                   '0x5c975abb',
      'tokenConfigs(address)':                      '0x9d5e8a7f',
    };
    return selectors[sig];
  };

  const selector = keccak4(fnSig);
  if (!selector) throw new Error(`Unknown bridge function: ${fnSig}`);

  function padLeft32(hex) {
    return hex.replace(/^0x/, '').padStart(64, '0');
  }
  function encodeAddress(addr) {
    return padLeft32(addr.toLowerCase());
  }
  function encodeUint256(val) {
    const n = typeof val === 'bigint' ? val : BigInt(val);
    return padLeft32(n.toString(16));
  }
  function encodeString(str) {
    const utf8 = new TextEncoder().encode(str);
    const len  = padLeft32(BigInt(utf8.length).toString(16));
    const data = Array.from(utf8).map(b => b.toString(16).padStart(2, '0')).join('');
    const padded = data.padEnd(Math.ceil(data.length / 64) * 64, '0');
    return len + padded;
  }

  if (fnSig === 'swapNativeForAnet(string)') {
    // (string) — 1 dynamic param
    const [anetRecipient] = args;
    const offset = padLeft32('20');           // offset to string data = 32 bytes
    return selector + offset + encodeString(anetRecipient);
  }

  if (fnSig === 'swapTokenForAnet(address,uint256,string)') {
    // (address, uint256, string)
    const [tokenAddr, amount, anetRecipient] = args;
    // offset to string = 3 params * 32 = 96 = 0x60
    const strOffset = padLeft32('60');
    return selector
      + encodeAddress(tokenAddr)
      + encodeUint256(amount)
      + strOffset
      + encodeString(anetRecipient);
  }

  if (fnSig === 'approve(address,uint256)') {
    const [spender, amount] = args;
    return selector + encodeAddress(spender) + encodeUint256(amount);
  }

  if (fnSig === 'allowance(address,address)') {
    const [owner, spender] = args;
    return selector + encodeAddress(owner) + encodeAddress(spender);
  }

  throw new Error(`No encoder for: ${fnSig}`);
}

/**
 * Executes the EVM → ANET L1 bridge swap using the deployed AnetSwap contract.
 *
 * Steps:
 *  1. Validate: EVM wallet connected, contract deployed on this chain, amount valid.
 *  2. For ERC-20 tokens: check allowance; if insufficient, send approve() tx first.
 *  3. Send the swap transaction (swapNativeForAnet or swapTokenForAnet).
 *  4. Show the EVM tx hash and poll the pi-backend /api/bridge/evm/status for L1 credit.
 */
async function doBridgeEvmToAnet() {
  const btn     = document.getElementById('bridge-exec-btn');
  const statusEl = document.getElementById('bridge-exec-status');

  const setStatus = (msg, color = 'var(--accent)') => {
    if (statusEl) { statusEl.textContent = msg; statusEl.style.color = color; statusEl.style.display = 'block'; }
  };
  const resetBtn  = (label = 'Bridge to ANET L1', disabled = false) => {
    if (btn) { btn.disabled = disabled; btn.textContent = label; }
  };

  // ONE-WAY BRIDGE POLICY (2026-08-14, whitepaper v4.4): external deposits can
  // no longer mint native L1 ANET — the L1 refuses every inbound credit (410).
  // Never submit a deposit that cannot be credited. Pre-policy flow below is
  // retained for audit history but is unreachable.
  setStatus(
    'Bridging INTO A-Network L1 is permanently disabled (one-way bridge policy, ' +
    'whitepaper v4.4). New native ANET is issued only by mining — buying wANET or depositing ' +
    'tokens grants no claim on native L1 ANET. Eligible miners can still bridge ' +
    'mined ANET OUT to BSC and trade wANET freely on external markets.',
    'var(--danger, #ff6b6b)'
  );
  resetBtn('Bridge-In Disabled — One-Way Policy', true);
  return;

  try {
    // ── 1. Guard: EVM wallet ───────────────────────────────────────────────
    if (!state.evmWallet.address) {
      toast('Connect your BNB / ETH wallet first.', 'error', 4000);
      return;
    }

    const chainId   = state.evmWallet.chainId || state.selectedBridgeChain;
    const contractAddr = ANET_SWAP_CONTRACTS[chainId];
    if (!contractAddr || contractAddr === '0x') {
      toast(`The AnetSwap contract is not yet deployed on this chain (chainId ${chainId}). Switch to BNB Smart Chain.`, 'error', 5000);
      return;
    }

    // ── 2. Collect form values ─────────────────────────────────────────────
    const amountRaw  = parseFloat(document.getElementById('bridge-amount')?.value || '0');
    if (!amountRaw || amountRaw <= 0) {
      toast('Enter an amount to bridge.', 'error'); return;
    }

    const anetRecipient = (
      document.getElementById('bridge-anet-recipient')?.value?.trim() ||
      state.anetWallet.address || ''
    );
    if (!anetRecipient) {
      toast('Enter your ANET L1 wallet address to receive tokens.', 'error', 4000); return;
    }

    const tokenSel  = document.getElementById('bridge-token');
    const tokenSym  = tokenSel?.value || '';
    const tokenAddr = tokenSel?.selectedOptions[0]?.dataset?.addr || 'native';
    const isNative  = tokenAddr === 'native' || tokenAddr === '0x0000000000000000000000000000000000000000';

    // Get decimals (18 for BNB, look up for ERC-20)
    let decimals = 18;
    if (!isNative) {
      try {
        const tokenChain = CHAIN_TOKENS[chainId] || [];
        const found = tokenChain.find(t => t.symbol === tokenSym);
        decimals = found?.decimals ?? 18;
      } catch (_) { decimals = 18; }
    }

    // Convert human amount → wei (big integer string in hex)
    const factor    = BigInt(10) ** BigInt(decimals);
    const wholePart = BigInt(Math.floor(amountRaw));
    const fracStr   = amountRaw.toFixed(decimals).split('.')[1] || '0';
    const fracPart  = BigInt(fracStr.slice(0, decimals).padEnd(decimals, '0'));
    const amountWei = (wholePart * factor + fracPart).toString(16);
    const amountHex = '0x' + amountWei;

    resetBtn('Preparing…', true);
    setStatus('Preparing bridge transaction…');

    // ── 3. ERC-20: check & request allowance ──────────────────────────────
    if (!isNative) {
      setStatus(`Checking ${tokenSym} allowance…`);
      let currentAllowance = BigInt(0);
      try {
        const allowanceData = bridgeEncodeABI('allowance(address,address)', state.evmWallet.address, contractAddr);
        const allowanceHex  = await bridgeRpcCall('eth_call', [{
          to: tokenAddr, data: allowanceData
        }, 'latest']);
        currentAllowance = BigInt(allowanceHex || '0x0');
      } catch (_) { currentAllowance = BigInt(0); }

      const amountBig = BigInt('0x' + amountWei);
      if (currentAllowance < amountBig) {
        setStatus(`Requesting ${tokenSym} approval in your wallet…`);
        const approveData = bridgeEncodeABI('approve(address,uint256)', contractAddr, amountBig);
        const approveTx   = await bridgeRpcCall('eth_sendTransaction', [{
          from: state.evmWallet.address,
          to:   tokenAddr,
          data: approveData,
        }]);
        setStatus(`Approval sent (${approveTx.slice(0, 10)}…). Waiting for confirmation…`);
        // Wait for approval receipt
        await waitForEvmReceipt(approveTx, 60);
        setStatus(`${tokenSym} approved. Submitting bridge transaction…`);
      }
    }

    // ── 4. Send the swap transaction ──────────────────────────────────────
    resetBtn('Confirm in your wallet…', true);
    setStatus('Confirm the bridge transaction in your wallet…');

    let txData, txValue;
    if (isNative) {
      txData  = bridgeEncodeABI('swapNativeForAnet(string)', anetRecipient);
      txValue = amountHex;
    } else {
      txData  = bridgeEncodeABI('swapTokenForAnet(address,uint256,string)', tokenAddr, BigInt('0x' + amountWei), anetRecipient);
      txValue = '0x0';
    }

    const txHash = await bridgeRpcCall('eth_sendTransaction', [{
      from:  state.evmWallet.address,
      to:    contractAddr,
      value: txValue,
      data:  txData,
    }]);

    resetBtn('Waiting for confirmation…', true);
    setStatus(`Transaction sent: ${txHash.slice(0, 18)}… — waiting for block confirmation…`);

    // ── 5. Wait for on-chain confirmation ─────────────────────────────────
    const receipt = await waitForEvmReceipt(txHash, 120);
    if (!receipt || receipt.status === '0x0') {
      setStatus('Transaction reverted. Check your wallet for details.', 'var(--error)');
      resetBtn('Retry Bridge');
      toast('Bridge transaction failed on-chain. No funds were moved.', 'error', 6000);
      return;
    }

    // ── 6. Notify pi-backend so it can process the L1 credit ─────────────
    try {
      await fetch(`${CHAIN_API}/api/bridge/evm/notify`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          txHash,
          chainId,
          evmSender:     state.evmWallet.address,
          anetRecipient,
          tokenAddress:  isNative ? '0x0000000000000000000000000000000000000000' : tokenAddr,
          grossAmountHex: amountHex,
        }),
      });
    } catch (_) { /* non-fatal — backend also polls */ }

    resetBtn('Bridge to ANET L1');
    setStatus(`✓ Swap confirmed! ANET L1 credit will arrive within 2 minutes.\nEVM TX: ${txHash}`, 'var(--accent-2)');
    toast(`Bridge swap confirmed! ANET arriving at ${anetRecipient.slice(0, 12)}… shortly.`, 'success', 8000);

    // Poll for L1 credit (shows user when it's processed)
    pollBridgeCreditStatus(txHash, chainId, statusEl);

  } catch (err) {
    const msg = err?.message || String(err);
    if (/user (rejected|denied)/i.test(msg)) {
      setStatus('Transaction cancelled.', 'var(--muted)');
    } else {
      setStatus(`Error: ${escapeHtml(msg)}`, 'var(--error)');
      toast(`Bridge error: ${msg.slice(0, 80)}`, 'error', 5000);
    }
    resetBtn('Retry Bridge');
  }
}

/**
 * Poll the ANET L1 backend to check when the bridge swap has been credited on L1.
 */
async function pollBridgeCreditStatus(txHash, chainId, statusEl) {
  const maxAttempts = 24; // 2 min at 5s interval
  let attempts = 0;

  const interval = setInterval(async () => {
    attempts++;
    try {
      const res  = await fetch(`${CHAIN_API}/api/bridge/evm/status/${encodeURIComponent(txHash)}?chainId=${chainId}`);
      const data = await res.json().catch(() => ({}));
      if (data.processed) {
        clearInterval(interval);
        if (statusEl) {
          statusEl.textContent = `✓ ANET L1 credited! L1 TX: ${escapeHtml(data.anetTxId || 'confirmed')}`;
          statusEl.style.color = 'var(--accent-2)';
        }
        toast('ANET L1 balance credited. Refresh your wallet.', 'success', 6000);
      }
    } catch (_) { /* silent */ }

    if (attempts >= maxAttempts) clearInterval(interval);
  }, 5000);
}

/**
 * Wait for an EVM transaction receipt with a timeout.
 */
async function waitForEvmReceipt(txHash, timeoutSeconds = 60) {
  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() < deadline) {
    try {
      const receipt = await bridgeRpcCall('eth_getTransactionReceipt', [txHash]);
      if (receipt) return receipt;
    } catch (_) { /* retry */ }
    await new Promise(r => setTimeout(r, 2500));
  }
  return null;
}

/**
 * Load the user's own bridge swap history from the contract.
 */
async function loadBridgeHistory() {
  const tbody = document.getElementById('bridge-history-tbody');
  if (!tbody || !state.evmWallet.address) return;

  const chainId      = state.evmWallet.chainId || state.selectedBridgeChain;
  const contractAddr = ANET_SWAP_CONTRACTS[chainId];
  if (!contractAddr || contractAddr === '0x') return;

  try {
    // Call getSwapsBySender via eth_call
    const sel    = '0x'; // getSwapsBySender(address) selector placeholder
    // For simplicity, fetch history from backend which indexes events
    const res    = await fetch(`${CHAIN_API}/api/bridge/evm/history/${state.evmWallet.address}?chainId=${chainId}`);
    const data   = await res.json().catch(() => ({ swaps: [] }));
    const swaps  = Array.isArray(data.swaps) ? data.swaps : [];

    if (!swaps.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted" style="text-align:center;padding:16px;">No bridge history yet.</td></tr>';
      return;
    }

    tbody.innerHTML = swaps.map(s => `
      <tr>
        <td class="mono" style="font-size:13px;">${escapeHtml(String(s.id))}</td>
        <td>${escapeHtml(s.tokenSymbol || 'BNB')} ${escapeHtml(s.grossAmountFormatted || s.grossAmount || '')}</td>
        <td class="mono" style="font-size:13px;">${escapeHtml((s.anetRecipient || '').slice(0, 16))}…</td>
        <td>
          <span class="pill" style="font-size:13px;background:${s.processed ? 'rgba(34,231,184,0.1)' : 'rgba(240,185,11,0.1)'};color:${s.processed ? '#188038' : '#F0B90B'};">
            ${s.processed ? '✓ Credited' : 'Pending'}
          </span>
        </td>
        <td class="mono" style="font-size:13px;">
          <a href="${escapeHtml(s.explorerUrl || '#')}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);">
            ${escapeHtml((s.txHash || '').slice(0, 10))}…
          </a>
        </td>
      </tr>
    `).join('');
  } catch (_) {
    tbody.innerHTML = '<tr><td colspan="5" class="muted" style="text-align:center;padding:16px;">Could not load history.</td></tr>';
  }
}
/* ── Pool data & rendering ──────────────────── */
async function refreshPools() {
  state.pools = await loadPools();
  captureMiniChartSnapshots();
  renderPoolsSidebar();
  renderMarketsTable();
  refreshSelectedMarketViews();
  renderLiqPoolList();
  updateHeroStats();
  renderMiniLiveChart();
  // pick default token for swap
  if (!state.toToken && state.pools.length > 0) {
    state.toToken = state.pools[0].token_symbol;
    renderSwapTokenSelectors();
  }
}

function getPoolPriceInAnet(pool) {
  const anetRes = parseFloat(pool.anet_reserve_anet || ants2anet(pool.anet_reserve_ants || 0));
  const tokRes = tokenUnitsToAmount(pool.token_symbol, pool.token_reserve_units || 0);
  if (!isFinite(anetRes) || !isFinite(tokRes) || tokRes <= 0) {
    return null;
  }
  return anetRes / tokRes;
}

function captureMiniChartSnapshots() {
  const now = Date.now();
  state.pools.forEach(pool => {
    const sym = (pool.token_symbol || '').toUpperCase();
    if (!sym) return;

    const price = getPoolPriceInAnet(pool);
    if (price == null || !isFinite(price) || price <= 0) return;

    if (!Array.isArray(state.miniPriceSeries[sym])) {
      state.miniPriceSeries[sym] = [];
    }

    const series = state.miniPriceSeries[sym];
    const last = series[series.length - 1];
    if (last && Math.abs(last.price - price) < 1e-12) {
      last.time = now;
    } else {
      series.push({ time: now, price });
    }

    if (series.length > 42) {
      series.splice(0, series.length - 42);
    }
  });
}

function buildSparklinePath(points, width, height) {
  if (!Array.isArray(points) || points.length < 2) return '';

  const values = points.map(p => p.price);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  return points.map((p, i) => {
    const x = (i / (points.length - 1)) * width;
    const y = height - ((p.price - min) / span) * height;
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
  }).join(' ');
}

function renderMiniLiveChart() {
  const pairEl = document.getElementById('mini-chart-pair');
  const priceEl = document.getElementById('mini-chart-price');
  const changeEl = document.getElementById('mini-chart-change');
  const pathEl = document.getElementById('mini-chart-path');
  const updatedEl = document.getElementById('mini-chart-updated');
  if (!pairEl || !priceEl || !changeEl || !pathEl || !updatedEl) return;

  let symbol = (state.selectedPool || state.toToken || '').toUpperCase();
  if (!symbol || symbol === 'ANET' || !state.miniPriceSeries[symbol]?.length) {
    const candidates = Object.keys(state.miniPriceSeries);
    if (candidates.includes('WBNB')) symbol = 'WBNB';
    else symbol = candidates[0] || '';
  }

  const series = state.miniPriceSeries[symbol] || [];
  if (!symbol || series.length === 0) {
    pairEl.textContent = 'ANET / --';
    priceEl.textContent = '--';
    changeEl.className = 'mini-chart-change neutral';
    changeEl.textContent = 'Waiting for first pool ticks';
    pathEl.setAttribute('d', '');
    pathEl.style.stroke = 'var(--accent)';
    updatedEl.textContent = 'waiting...';
    return;
  }

  const first = series[0].price;
  const last = series[series.length - 1].price;
  const pct = first > 0 ? ((last - first) / first) * 100 : 0;

  pairEl.textContent = `ANET / ${symbol}`;
  priceEl.textContent = `${fmt(last, 6)} ANET`;
  updatedEl.textContent = `updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  let trendClass = 'neutral';
  if (pct > 0.01) trendClass = 'up';
  else if (pct < -0.01) trendClass = 'down';
  changeEl.className = `mini-chart-change ${trendClass}`;
  changeEl.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;

  const path = buildSparklinePath(series, 260, 74);
  pathEl.setAttribute('d', path);
  pathEl.style.stroke = trendClass === 'up'
    ? 'var(--accent-2)'
    : trendClass === 'down'
      ? 'var(--danger)'
      : 'var(--accent)';
}

function renderPoolsSidebar() {
  const container = document.getElementById('pools-sidebar');
  if (!container) return;

  if (state.pools.length === 0) {
    container.innerHTML = `<div class="empty-state"><p>No pools found yet.<br>Be the first to create one.</p></div>`;
    return;
  }

  container.innerHTML = state.pools.map(pool => {
    const sym = pool.token_symbol || '';
    const dispSym = dexTokenDisplaySym(sym);
    const anetBal = parseFloat(pool.anet_reserve_anet || ants2anet(pool.anet_reserve_ants || 0));
    const tokenBal = tokenUnitsToAmount(sym, pool.token_reserve_units || 0);
    const price = tokenBal > 0 ? fmt(anetBal / tokenBal, 6) : '—';
    const feePct = ((pool.fee_bps || 30) / 100).toFixed(2);
    return `
    <div class="pool-card ${state.selectedPool === sym ? 'active' : ''}" data-click="selectPool" data-arg="${escapeHtml(sym)}">
      <div class="pool-card-header">
        <div class="pool-pair">
          ${dexPairLogoHtml('ANET', sym, { size: 28 })}
          <div class="pool-pair-meta">
            <span class="pool-pair-name">ANET / ${escapeHtml(dispSym)}</span>
            <span class="pool-pair-sub"><img src="assets/img/tokens/anet.png" width="12" height="12" alt="">A Network L1 · AMM</span>
          </div>
        </div>
        <span class="pool-fee">${feePct}% fee</span>
      </div>
      <div class="pool-stats">
        <div class="pool-stat"><div class="l">ANET Reserve</div><div class="v mono">${fmt(anetBal, 4)}</div></div>
        <div class="pool-stat"><div class="l">${escapeHtml(dispSym)} Reserve</div><div class="v mono">${fmt(tokenBal, 4)}</div></div>
        <div class="pool-stat"><div class="l">Spot (ANET)</div><div class="v mono">${price}</div></div>
      </div>
    </div>`;
  }).join('');
}

function selectPool(symbol) {
  state.selectedPool = symbol;
  // Update toToken based on fromToken
  if (state.fromToken === 'ANET') {
    state.toToken = symbol;
  } else {
    state.fromToken = symbol;
    state.toToken = 'ANET';
  }
  renderSwapTokenSelectors();
  renderPoolsSidebar();
  clearQuote();
}

function renderLiqPoolList() {
  const el = document.getElementById('liq-pool-list');
  if (!el) return;
  if (state.pools.length === 0) {
    el.innerHTML = '<div class="empty-state" style="padding:24px 0;"><p>No pools yet. Create the first one above.</p></div>';
    return;
  }
  el.innerHTML = state.pools.map(pool => {
    const sym = pool.token_symbol || '';
    const dispSym = dexTokenDisplaySym(sym);
    const anetRes = parseFloat(pool.anet_reserve_anet || ants2anet(pool.anet_reserve_ants || 0));
    const tokRes  = tokenUnitsToAmount(sym, pool.token_reserve_units || 0);
    const feePct  = ((pool.fee_bps || 30) / 100).toFixed(2);
    const lpHolders = Number(pool.lp_holders || 0);
    return `
    <div class="lp-position-row">
      <div class="lp-row-left">
        ${dexPairLogoHtml('ANET', sym, { size: 30 })}
        <div>
          <div class="lp-pair-line">
            <span class="lp-pair">ANET / ${escapeHtml(dispSym)}</span>
            ${dexChainPillHtml('L1')}
            <span class="pool-fee">${feePct}%</span>
          </div>
          <div class="lp-reserves-line">
            <span>${dexTokenLogoHtml('ANET', { size: 15, chain: null })} ${fmt(anetRes, 4)} ANET</span>
            <span class="dot-sep">·</span>
            <span>${dexTokenLogoHtml(sym, { size: 15, chain: null })} ${fmt(tokRes, 4)} ${escapeHtml(dispSym)}</span>
            ${lpHolders ? `<span class="dot-sep">·</span><span>${lpHolders} LP${lpHolders === 1 ? '' : 's'}</span>` : ''}
          </div>
        </div>
      </div>
      <button class="btn btn-outline btn-sm" data-click="tradePool" data-arg="${escapeHtml(sym)}">Trade →</button>
    </div>`;
  }).join('');
}

function updateHeroStats() {
  const poolCount = document.getElementById('stat-pools');
  const tvlEl = document.getElementById('stat-tvl');
  if (poolCount) poolCount.textContent = state.pools.length;
  if (tvlEl) {
    const totalAnet = state.pools.reduce((sum, p) => sum + parseFloat(p.anet_reserve_anet || ants2anet(p.anet_reserve_ants || 0)), 0);
    tvlEl.textContent = fmt(totalAnet, 2) + ' ANET';
  }
}

/* ── Swap UI ────────────────────────────────── */
function renderSwapTokenSelectors() {
  const fromBtn = document.getElementById('from-token-btn');
  const toBtn   = document.getElementById('to-token-btn');
  if (!fromBtn || !toBtn) return;

  function buildBtn(btn, sym) {
    if (!sym || sym === 'Select') {
      btn.innerHTML = `<span>Select token</span><svg class="tok-caret" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5"/></svg>`;
      return;
    }
    btn.innerHTML = `${dexTokenLogoHtml(sym, { size: 26, chain: 'auto' })}<span class="tok-btn-sym">${escapeHtml(dexTokenDisplaySym(sym))}</span><svg class="tok-caret" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5"/></svg>`;
  }

  buildBtn(fromBtn, state.fromToken || 'Select');
  buildBtn(toBtn,   state.toToken   || 'Select');
  updateSwapFromBalance();
}

function updateSwapFromBalance() {
  const el = document.getElementById('from-balance');
  if (!el) return;
  if (state.fromToken === 'ANET' && state.anetWallet.balance != null) {
    el.textContent = `Balance: ${fmt(parseFloat(ants2anet(state.anetWallet.balance)), 4)} ANET`;
  } else if (state.fromToken && state.anetWallet.assets?.[state.fromToken] != null) {
    el.textContent = `Balance: ${fmt(tokenUnitsToAmount(state.fromToken, state.anetWallet.assets[state.fromToken]), 6)} ${state.fromToken}`;
  } else {
    el.textContent = state.anetWallet.address ? 'Balance: —' : 'Connect wallet to see balance';
  }
}

function setSwapMax() {
  if (state.anetWallet.balance && state.fromToken === 'ANET') {
    const max = (state.anetWallet.balance / 100000000 * 0.999).toFixed(8);
    document.getElementById('from-amount').value = max;
    onAmountChange();
  }
}

function swapDirection() {
  const tmp = state.fromToken;
  state.fromToken = state.toToken;
  state.toToken = tmp;
  // clear amounts
  const inp = document.getElementById('from-amount');
  if (inp) inp.value = '';
  state.fromAmount = '';
  clearQuote();
  renderSwapTokenSelectors();
}

function clearQuote() {
  state.quote = null;
  hideSwapReceipt();
  const priceInfo = document.getElementById('swap-price-info');
  if (priceInfo) priceInfo.style.display = 'none';
  const swapBtn = document.getElementById('do-swap-btn');
  if (swapBtn) { swapBtn.disabled = true; swapBtn.textContent = 'Enter an amount'; }
}

async function onAmountChange() {
  const inp = document.getElementById('from-amount');
  if (!inp) return;
  state.fromAmount = inp.value;
  const amt = parseFloat(inp.value);
  if (isNaN(amt) || amt <= 0 || !state.fromToken || !state.toToken) { clearQuote(); return; }
  if (!state.fromToken || !state.toToken || state.fromToken === state.toToken) { clearQuote(); return; }

  // determine token symbol and direction
  const isAnetToToken = state.fromToken === 'ANET';
  const tokenSym = isAnetToToken ? state.toToken : state.fromToken;
  const amountAnts = isAnetToToken ? anet2ants(amt) : tokenAmountToUnits(tokenSym, amt);

  try {
    const q = await getSwapQuote({ tokenSymbol: tokenSym, amountIn: amountAnts, anetToToken: isAnetToToken });
    state.quote = q;
    renderQuote(q, isAnetToToken);
  } catch (e) {
    clearQuote();
    if (e.message !== 'pool has no liquidity') {
      toast(e.message || 'Quote failed', 'error');
    }
  }
}

function renderQuote(q, isAnetToToken) {
  const priceInfo = document.getElementById('swap-price-info');
  if (!priceInfo) return;
  const amtOutAnts = parseInt(q.amount_out || 0);
  const amtOut = isAnetToToken ? tokenUnitsToAmount(state.toToken, amtOutAnts) : amtOutAnts / ANTS_PER_ANET;
  const feeAnts = parseInt(q.fee_paid || 0);
  const fee = isAnetToToken ? feeAnts / ANTS_PER_ANET : tokenUnitsToAmount(state.fromToken, feeAnts);
  const impact = (parseInt(q.price_impact_bps || 0) / 100).toFixed(2);
  const minOutRaw = parseInt(q.min_out_1pct_slippage || 0);
  const minOut = isAnetToToken ? tokenUnitsToAmount(state.toToken, minOutRaw) : minOutRaw / ANTS_PER_ANET;
  const outSym = isAnetToToken ? state.toToken : 'ANET';
  const feeSym = isAnetToToken ? 'ANET' : state.fromToken;

  // update output field
  const toAmtEl = document.getElementById('to-amount-display');
  if (toAmtEl) toAmtEl.textContent = fmt(amtOut, 6);

  priceInfo.style.display = 'flex';
  priceInfo.innerHTML = `
    <div class="price-row highlight"><span>You receive</span><span class="val dex-val-logo">${dexTokenLogoHtml(outSym, { size: 16, chain: null })} ${fmt(amtOut, 6)} ${escapeHtml(dexTokenDisplaySym(outSym))}</span></div>
    <div class="price-row"><span>Pool LP fee (0.30%)</span><span class="val dex-val-logo">${dexTokenLogoHtml(feeSym, { size: 15, chain: null })} ${fmt(fee, 6)} ${escapeHtml(dexTokenDisplaySym(feeSym))}</span></div>
    ${networkFeeRowHtml()}
    <div class="price-row ${parseFloat(impact) > 2 ? 'warn' : ''}"><span>Price impact</span><span class="val">${impact}%</span></div>
    <div class="price-row"><span>Min received (${escapeHtml(String(state.slippage || 1))}% slip.)</span><span class="val dex-val-logo">${dexTokenLogoHtml(outSym, { size: 15, chain: null })} ${fmt(minOut, 6)} ${escapeHtml(dexTokenDisplaySym(outSym))}</span></div>
  `;

  const swapBtn = document.getElementById('do-swap-btn');
  if (swapBtn) {
    swapBtn.disabled = false;
    swapBtn.textContent = `Swap ${dexTokenDisplaySym(state.fromToken)} → ${dexTokenDisplaySym(state.toToken)}`;
  }
}

function hideSwapReceipt() {
  const receiptEl = document.getElementById('swap-receipt');
  if (!receiptEl) return;
  receiptEl.style.display = 'none';
  receiptEl.innerHTML = '';
  state.lastSwapReceipt = null;
}

function buildSwapReceiptPayload({ result, inputAmountDisplay, outputAmountDisplay, fromSymbol, toSymbol, poolAfter }) {
  const nowIso = new Date().toISOString();
  const payload = {
    generated_at: nowIso,
    api_base: CHAIN_API,
    pair_id: String(result?.pair_id || `${fromSymbol}/${toSymbol}`),
    direction: String(result?.direction || `${fromSymbol}->${toSymbol}`),
    from_symbol: String(fromSymbol || '').toUpperCase(),
    to_symbol: String(toSymbol || '').toUpperCase(),
    input_amount_display: Number(inputAmountDisplay || 0),
    output_amount_display: Number(outputAmountDisplay || 0),
    amount_in_units: String(result?.amount_in || '0'),
    amount_out_units: String(result?.amount_out || '0'),
    fee_paid_units: String(result?.fee_paid || '0'),
  };

  if (poolAfter) {
    payload.pool_after = {
      token_symbol: String(poolAfter.token_symbol || '').toUpperCase(),
      anet_reserve_ants: String(poolAfter.anet_reserve_ants || '0'),
      token_reserve_units: String(poolAfter.token_reserve_units || '0'),
      fee_bps: Number(poolAfter.fee_bps || 0),
      updated_at: String(poolAfter.updated_at || ''),
    };
  }

  return payload;
}

async function copySwapReceiptJson() {
  if (!state.lastSwapReceipt) {
    toast('No receipt available yet.', 'error');
    return;
  }

  const text = JSON.stringify(state.lastSwapReceipt, null, 2);
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    toast('Receipt JSON copied to clipboard.', 'success', 2600);
  } catch (e) {
    toast(e.message || 'Failed to copy receipt JSON', 'error');
  }
}

function downloadSwapReceiptJson() {
  if (!state.lastSwapReceipt) {
    toast('No receipt available yet.', 'error');
    return;
  }

  const json = JSON.stringify(state.lastSwapReceipt, null, 2);
  const pair = state.lastSwapReceipt.pair_id || 'ANET';
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
  const filename = `receipt-${ts}-${pair}.json`;
  
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  
  toast(`Receipt downloaded: ${filename}`, 'success', 2600);
}

function renderSwapReceipt({ result, inputAmountDisplay, outputAmountDisplay, fromSymbol, toSymbol, poolAfter }) {
  const receiptEl = document.getElementById('swap-receipt');
  if (!receiptEl) return;

  state.lastSwapReceipt = buildSwapReceiptPayload({
    result,
    inputAmountDisplay,
    outputAmountDisplay,
    fromSymbol,
    toSymbol,
    poolAfter,
  });

  const fee = displayUnitsForSymbol(fromSymbol, result?.fee_paid || 0);
  const direction = escapeHtml(result?.direction || `${fromSymbol}->${toSymbol}`);
  const pairId = escapeHtml(result?.pair_id || `${fromSymbol}/${toSymbol}`);
  fromSymbol = escapeHtml(fromSymbol);
  toSymbol = escapeHtml(toSymbol);

  let poolHtml = '<div style="color:var(--muted-2);">Pool snapshot unavailable.</div>';
  if (poolAfter) {
    const reserveSymbol = escapeHtml(String(poolAfter.token_symbol || toSymbol || '').toUpperCase());
    const anetReserve = Number(poolAfter.anet_reserve_ants || 0) / ANTS_PER_ANET;
    const tokenReserve = tokenUnitsToAmount(reserveSymbol, poolAfter.token_reserve_units || 0);
    poolHtml = `
      <div class="price-row"><span>ANET reserve</span><span class="val">${fmt(anetReserve, 8)} ANET</span></div>
      <div class="price-row"><span>${reserveSymbol} reserve</span><span class="val">${fmt(tokenReserve, 8)} ${reserveSymbol}</span></div>
    `;
  }

  receiptEl.style.display = 'block';
  receiptEl.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
      <strong>Trade receipt</strong>
      <span style="color:var(--muted-2);">${new Date().toLocaleString()}</span>
    </div>
    <div class="price-row"><span>Pair</span><span class="val">${pairId}</span></div>
    <div class="price-row"><span>Direction</span><span class="val">${direction}</span></div>
    <div class="price-row"><span>You paid</span><span class="val">${fmt(inputAmountDisplay, 8)} ${fromSymbol}</span></div>
    <div class="price-row"><span>You received</span><span class="val">${fmt(outputAmountDisplay, 8)} ${toSymbol}</span></div>
    <div class="price-row"><span>Fee paid</span><span class="val">${fmt(fee, 8)} ${fromSymbol}</span></div>
    <div style="margin:8px 0 6px;color:var(--muted-2);">Post-trade reserves</div>
    ${poolHtml}
    <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-ghost btn-sm" type="button" data-click="copySwapReceiptJson" aria-label="Copy swap receipt JSON">Copy JSON</button>
      <button class="btn btn-ghost btn-sm" type="button" data-click="downloadSwapReceiptJson" aria-label="Download swap receipt JSON">Download JSON</button>
    </div>
  `;
}

async function doSwap() {
  if (INVESTOR_WEB_VIEW_ONLY) {
    toast('Buy/Sell executes in the A Network wallet app.', 'info', 5000);
    openWalletApp('swap');
    return;
  }
  if (!anetSignerReady()) {
    if (!ensureAnetSigner()) return;
  }
  if (!state.quote) { toast('Get a quote first', 'error'); return; }
  const amt = parseFloat(state.fromAmount);
  if (isNaN(amt) || amt <= 0) { toast('Invalid amount', 'error'); return; }
  hideSwapReceipt();

  const isAnetToToken = state.fromToken === 'ANET';
  const tokenSym = isAnetToToken ? state.toToken : state.fromToken;
  const amountAnts = isAnetToToken ? anet2ants(amt) : tokenAmountToUnits(tokenSym, amt);

  // Slippage-protected minimum output (smallest units), derived from the live
  // quote and the user's tolerance, so the on-chain swap reverts on a bad price.
  const expectedOut = BigInt(String(state.quote.amount_out || '0'));
  const slipPct = Number(state.slippage) || 1;
  const minAmountOut = expectedOut > 0n ? applySlippageUnits(state.quote.amount_out, slipPct) : null;

  const btn = document.getElementById('do-swap-btn');
  const statusEl = document.getElementById('swap-status');
  btn.disabled = true;
  if (statusEl) { statusEl.className = 'swap-status show loading'; statusEl.innerHTML = '<span class="spinner"></span> Signing &amp; broadcasting on A Network L1…'; }

  try {
    const result = await executeSwap({
      trader: state.anetWallet.address,
      tokenSymbol: tokenSym,
      amountIn: amountAnts,
      anetToToken: isAnetToToken,
      minAmountOut,
    });

    const amtOut = isAnetToToken
      ? tokenUnitsToAmount(tokenSym, result.amount_out || 0)
      : parseInt(result.amount_out || 0) / ANTS_PER_ANET;
    const outSym = isAnetToToken ? tokenSym : 'ANET';

    let poolAfter = null;
    try {
      poolAfter = await getPoolBySymbol(tokenSym);
    } catch (_) {}

    if (statusEl) {
      statusEl.className = 'swap-status show success';
      statusEl.textContent = `✓ Swapped ${fmt(amt, 4)} ${state.fromToken} → ${fmt(amtOut, 6)} ${outSym}`;
    }

    renderSwapReceipt({
      result,
      inputAmountDisplay: amt,
      outputAmountDisplay: amtOut,
      fromSymbol: state.fromToken,
      toSymbol: state.toToken,
      poolAfter,
    });

    appendLocalTrade({
      side: isAnetToToken ? 'BUY' : 'SELL',
      pair: `ANET/${tokenSym}`,
      tokenSymbol: tokenSym,
      amountBase: amt,
      amountQuote: amtOut,
      anetToToken: isAnetToToken,
      source: 'DEX',
      timestamp: Date.now(),
    });

    toast(`Swap successful! Received ${fmt(amtOut, 6)} ${isAnetToToken ? tokenSym : 'ANET'}`, 'success', 6000);
    recordChainActivity('web_dex_swap', 'success', `${isAnetToToken ? 'ANET->' + tokenSym : tokenSym + '->ANET'}`);

    // refresh balance & pools
    document.getElementById('from-amount').value = '';
    state.fromAmount = '';
    clearQuote();
    await Promise.all([refreshPools(), refreshAnetBalance()]);
  } catch (e) {
    if (statusEl) { statusEl.className = 'swap-status show error'; statusEl.textContent = `✕ ${e.message || 'Swap failed'}`; }
    toast(e.message || 'Swap failed', 'error');
    btn.disabled = false;
  }
}

async function refreshAnetBalance() {
  if (!state.anetWallet.address) return;
  try {
    const acct = await getAccount(state.anetWallet.address);
    // AIP-2: the balance shown and every MAX / balance check use the spendable part (renderLockedAnet shows the rest).
    state.anetWallet.balance = window.AnetUI.balances(acct).spendable;
    state.anetWallet.account = acct;
    state.anetWallet.assets = Object.entries(acct.asset_balances || {}).reduce((acc, [symbol, units]) => {
      const normalized = normSym(symbol);
      if (normalized) acc[normalized] = Number(units || 0);
      return acc;
    }, {});
    updateAnetWalletUI();
  } catch (_) {}
}

/* ── Portfolio tab: balance, token assets, transaction history ── */
function renderPortfolioSummary() {
  const disconnectedEl = document.getElementById('portfolio-disconnected');
  const connectedEl    = document.getElementById('portfolio-connected');
  if (!disconnectedEl || !connectedEl) return;

  const address = state.anetWallet.address;
  disconnectedEl.style.display = address ? 'none' : '';
  connectedEl.style.display    = address ? '' : 'none';
  if (!address) return;

  const addrEl = document.getElementById('pf-address');
  if (addrEl) addrEl.textContent = address;
  const linkEl = document.getElementById('pf-explorer-link');
  if (linkEl) linkEl.href = `https://explorer.a-network.net/explorer/accounts/${encodeURIComponent(address)}`;

  const acct = state.anetWallet.account || {};
  const balEl = document.getElementById('pf-stat-balance');
  if (balEl) balEl.textContent = state.anetWallet.balance != null ? fmt(state.anetWallet.balance / ANTS_PER_ANET, 4) : '—';
  const assetsCountEl = document.getElementById('pf-stat-assets');
  if (assetsCountEl) assetsCountEl.textContent = String(Object.keys(state.anetWallet.assets || {}).length + 1);
  const sessionsEl = document.getElementById('pf-stat-sessions');
  if (sessionsEl) sessionsEl.textContent = fmt(acct.sessions ?? 0, 0);
  const validatorEl = document.getElementById('pf-stat-validator');
  if (validatorEl) validatorEl.textContent = acct.is_validator ? 'Yes' : 'No';

  renderPortfolioAssets();
}

async function refreshPortfolio() {
  if (!state.anetWallet.address) { renderPortfolioSummary(); return; }
  // A brand-new (never-funded) wallet has no account on chain yet, so
  // refreshAnetBalance's GET /accounts/:address legitimately 404s — that
  // must not prevent the connected view from rendering (balance/assets
  // simply show as zero/empty, which is accurate).
  try { await refreshAnetBalance(); } catch (_) {}
  renderPortfolioSummary();
  await loadPortfolioHistory({ reset: true });
}

function renderPortfolioAssets() {
  const list = document.getElementById('pf-assets-list');
  if (!list) return;

  const rows = [{
    symbol: 'ANET',
    icon: 'ANT',
    label: 'Native L1 coin',
    amount: (state.anetWallet.balance || 0) / ANTS_PER_ANET,
  }];
  Object.entries(state.anetWallet.assets || {}).forEach(([symbol, units]) => {
    if (!units) return;
    const meta = state.tokenMeta[symbol];
    rows.push({
      symbol,
      icon: tokenInitials(symbol),
      label: meta?.name ? meta.name : 'ANRC-20 · Wrapped / bridged asset',
      amount: tokenUnitsToAmount(symbol, units),
    });
  });

  list.innerHTML = rows.map(r => `
    <div class="asset-row">
      <div style="display:flex;align-items:center;gap:12px;">
        ${dexTokenLogoHtml(r.symbol, { size: 34, chain: 'auto' })}
        <div>
          <div style="display:flex;align-items:center;gap:6px;font-size:14px;font-weight:700;">
            <span>${escapeHtml(dexTokenDisplaySym(r.symbol))}</span>
            ${dexChainPillHtml('L1')}
          </div>
          <div style="font-size:13px;color:var(--muted);margin-top:2px;">${escapeHtml(r.label)}</div>
        </div>
      </div>
      <div style="text-align:right;">
        <div class="mono" style="font-size:14.5px;font-weight:700;color:var(--text);">${fmt(r.amount, 6)}</div>
        <button class="btn btn-ghost btn-sm" style="padding:3px 8px;font-size:13px;" data-click="setTab" data-arg="swap">Trade →</button>
      </div>
    </div>`).join('');
}

async function loadPortfolioHistory({ reset = false } = {}) {
  const tbody   = document.getElementById('pf-history-tbody');
  const countEl = document.getElementById('pf-history-count');
  const moreBtn = document.getElementById('pf-load-more-btn');
  if (!tbody || !state.anetWallet.address) return;

  if (reset) {
    state.portfolio.historyOffset = 0;
    state.portfolio.historyItems = [];
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--muted);"><span class="spinner"></span> Loading history…</td></tr>';
  }
  if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = 'Loading…'; }

  try {
    const data  = await getAccountActivity(state.anetWallet.address, {
      limit: state.portfolio.historyLimit,
      offset: state.portfolio.historyOffset,
    });
    const items = Array.isArray(data.history) ? data.history : [];
    state.portfolio.historyItems = reset ? items : state.portfolio.historyItems.concat(items);
    state.portfolio.historyTotal = Number(data.total || 0);
    state.portfolio.historyOffset += items.length;
    renderPortfolioHistory();
    if (countEl) countEl.textContent = state.portfolio.historyTotal
      ? `Showing ${state.portfolio.historyItems.length} of ${state.portfolio.historyTotal}`
      : 'No on-chain wallet activity yet.';
    if (moreBtn) {
      moreBtn.disabled = false;
      moreBtn.textContent = 'Load more';
      moreBtn.style.display = state.portfolio.historyItems.length < state.portfolio.historyTotal ? '' : 'none';
    }
  } catch (e) {
    if (reset) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--muted);">Could not load history: ${escapeHtml(e.message || 'unknown error')}</td></tr>`;
    if (moreBtn) { moreBtn.disabled = false; moreBtn.textContent = 'Retry'; }
  }
}

function loadMorePortfolioHistory() { loadPortfolioHistory({ reset: false }); }

// Labels for DEX/app ChainEvents merged into wallet history alongside plain
// transfers (see anet-chain rpc.rs get_account_activity — transaction_type is
// the raw on-chain event_type for these rows).
const CHAIN_ACTIVITY_LABELS = {
  SwapExecuted: '⇄ Swap',
  LiquidityAdded: 'Add Liquidity',
  LiquidityRemoved: 'Remove Liquidity',
  PoolCreated: '🆕 Create Pool',
  TokenTransferred: 'Token Transfer',
  AppActivity: 'App Activity',
};

function renderPortfolioHistory() {
  const tbody = document.getElementById('pf-history-tbody');
  if (!tbody) return;
  const items = state.portfolio.historyItems;
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--muted);">No on-chain wallet activity yet — swap, bridge, or receive ANET to see history here.</td></tr>';
    return;
  }
  tbody.innerHTML = items.map(item => {
    const isTransfer    = item.direction === 'outgoing' || item.direction === 'incoming';
    const outgoing      = item.direction === 'outgoing';
    const counterparty  = outgoing ? item.to_address : item.from_address;
    const amountAnet    = Number(item.amount || 0) / ANTS_PER_ANET;
    const confirmed     = item.status === 'confirmed';
    const txShort       = item.tx_hash ? escapeHtml(item.tx_hash.slice(0, 10)) + '…' : '—';
    const txCell        = item.block_number != null
      ? `<a href="https://explorer.a-network.net/explorer/blocks/${item.block_number}" target="_blank" rel="noopener" style="color:var(--accent);">${txShort}</a>`
      : `<span class="mono" style="font-size:13px;color:var(--muted-2);">${txShort}</span>`;

    // Plain ANET transfers show Sent/Received; DEX/app activity (which carries
    // its own amounts inside `description`, since units vary per token) shows
    // a labeled type instead, sourced straight from the on-chain event_type.
    const typeCell = isTransfer
      ? `<span style="font-weight:700;color:${outgoing ? 'var(--danger)' : 'var(--accent-2)'};">${outgoing ? '↑ Sent' : '↓ Received'}</span>`
      : `<span style="font-weight:700;color:var(--accent);">${CHAIN_ACTIVITY_LABELS[item.transaction_type] || ('' + escapeHtml(item.transaction_type || 'Activity'))}</span>`;
    const amountCell = isTransfer ? `${outgoing ? '-' : '+'}${fmt(amountAnet, 6)} ANET` : '—';
    const counterpartyCell = isTransfer && counterparty ? shortAddr(counterparty) : '—';

    return `
      <tr>
        <td>
          ${typeCell}
          <div style="font-size:13px;color:var(--muted-2);margin-top:2px;">${escapeHtml(item.description || '')}</div>
        </td>
        <td class="mono">${amountCell}</td>
        <td class="mono" style="font-size:13px;">${counterpartyCell}</td>
        <td><span class="pill ${confirmed ? 'green' : 'amber'}" style="font-size:13px;">${confirmed ? '✓ Confirmed' : 'Pending'}</span></td>
        <td style="font-size:13px;color:var(--muted-2);">${item.created_at ? new Date(item.created_at).toLocaleString() : '—'}</td>
        <td>${txCell}</td>
      </tr>`;
  }).join('');
}

/* ── Token dropdown ─────────────────────────── */
let activeDropdown = null;

function openTokenDropdown(side) {
  closeTokenDropdown();
  const refBtn = document.getElementById(side === 'from' ? 'from-token-btn' : 'to-token-btn');
  if (!refBtn) return;

  const overlay = document.getElementById('token-dropdown-overlay');
  const dropdown = document.getElementById('token-dropdown');
  if (!overlay || !dropdown) return;

  overlay.classList.add('open');
  dropdown.classList.add('open');
  activeDropdown = side;

  renderTokenDropdownItems(side, '');

  // Below the button, kept inside the screen on small phones (above it when there is no room below)
  const rect = refBtn.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  dropdown.style.position = 'fixed';
  dropdown.style.zIndex = '601';
  dropdown.style.left = Math.max(12, Math.min(rect.left, vw - dropdown.offsetWidth - 12)) + 'px';
  const below = rect.bottom + 6;
  dropdown.style.top = (below + dropdown.offsetHeight <= vh - 12 ? below : Math.max(12, rect.top - 6 - dropdown.offsetHeight)) + 'px';
  const searchInp = dropdown.querySelector('.token-search input');
  if (searchInp) { searchInp.value = ''; searchInp.focus(); }
}

function closeTokenDropdown() {
  const overlay = document.getElementById('token-dropdown-overlay');
  const dropdown = document.getElementById('token-dropdown');
  if (overlay) overlay.classList.remove('open');
  if (dropdown) dropdown.classList.remove('open');
  activeDropdown = null;
}

function renderTokenDropdownItems(side, filter) {
  const dropdown = document.getElementById('token-dropdown');
  if (!dropdown) return;
  const list = dropdown.querySelector('.token-list');
  if (!list) return;

  // build available token list: ANET first, then pool tokens + known tokens,
  // de-duplicated (KNOWN_TOKENS already contains ANET, so a single Set over the
  // whole list prevents ANET appearing twice).
  const poolTokens = state.pools.map(p => p.token_symbol);
  const allTokens = [...new Set(['ANET', ...poolTokens, ...KNOWN_TOKENS.map(t => t.symbol)])];
  const q = filter.trim().toUpperCase();
  const filtered = allTokens.filter(sym => !q || sym.includes(q));

  list.innerHTML = filtered.map(sym => {
    const liveMeta = state.tokenMeta[normSym(sym)];
    const info = KNOWN_TOKENS.find(t => t.symbol === sym) || { name: liveMeta?.name || (sym + ' Token'), chain: 'L1' };
    const isSel = side === 'from' ? state.fromToken === sym : state.toToken === sym;
    const chainKey = dexTokenChainKey(sym);
    return `<div class="token-list-item ${isSel ? 'selected' : ''}" data-click="selectToken" data-side="${side}" data-sym="${escapeHtml(sym)}">
      ${dexTokenLogoHtml(sym, { size: 30, chain: 'auto' })}
      <div class="token-info-col">
        <div class="token-sym">${escapeHtml(dexTokenDisplaySym(sym))}</div>
        <div class="token-name">${escapeHtml(info.name)}</div>
      </div>
      ${dexChainPillHtml(chainKey)}
    </div>`;
  }).join('') || '<div style="padding:14px;color:var(--muted-2);font-size:13px;text-align:center;">No tokens found</div>';
}

function selectToken(side, sym) {
  if (side === 'from') {
    if (sym === state.toToken) { state.toToken = state.fromToken; } // swap if same
    state.fromToken = sym;
  } else {
    if (sym === state.fromToken) { state.fromToken = state.toToken; }
    state.toToken = sym;
  }
  closeTokenDropdown();
  renderSwapTokenSelectors();
  clearQuote();

  // auto-select pool
  if (state.fromToken !== 'ANET' && state.toToken !== 'ANET') {
    // multi-hop not supported in v1; require one side to be ANET
    toast('Direct token-to-token swaps route through ANET. Select ANET on one side.', 'info', 5000);
    state.toToken = 'ANET';
    renderSwapTokenSelectors();
  }
}

/* ── Markets table & tape ───────────────────── */
function formatRelativeTime(ts) {
  if (!ts) return '—';
  const t = typeof ts === 'number' ? ts : Date.parse(ts);
  if (!Number.isFinite(t)) return '—';
  const delta = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (delta < 5) return 'just now';
  if (delta < 60) return `${delta}s ago`;
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)}h ago`;
  return `${Math.floor(delta / 86400)}d ago`;
}

function sanitizeMemo(memo) {
  const m = String(memo || '').trim();
  if (!m) return 'Transfer';
  const truncated = m.length > 64 ? (m.slice(0, 64) + '\u2026') : m;
  return escapeHtml(truncated);
}

function appendLocalTrade(trade) {
  const amountAnet = trade.anetToToken ? trade.amountBase : trade.amountQuote;
  const amountToken = trade.anetToToken ? trade.amountQuote : trade.amountBase;
  const priceAnetPerToken = amountToken > 0 ? amountAnet / amountToken : null;
  state.recentLocalTrades.unshift({
    side: trade.side,
    pair: trade.pair,
    tokenSymbol: trade.tokenSymbol,
    amountAnet: trade.anetToToken ? trade.amountBase : trade.amountQuote,
    amountToken: trade.anetToToken ? trade.amountQuote : trade.amountBase,
    price: priceAnetPerToken,
    source: trade.source || 'DEX',
    timestamp: trade.timestamp || Date.now(),
  });
  state.recentLocalTrades = state.recentLocalTrades.slice(0, 80);
  if (state.activeTab === 'markets') renderLastTradesTable();
}

async function loadLatestBlocks() {
  try {
    const data = await apiFetch('/blocks?limit=128');
    let blocks = [];
    if (Array.isArray(data)) blocks = data;
    else if (Array.isArray(data?.blocks)) blocks = data.blocks;
    else if (data && typeof data === 'object') blocks = [data];

    const txs = [];
    const trades = [];
    blocks.forEach((b, bi) => {
      const list = Array.isArray(b.transactions) ? b.transactions : [];
      list.forEach((tx, ti) => {
        txs.push({
          blockHeight: b.block_height ?? b.height ?? '—',
          from: tx.from || '—',
          to: tx.to || '—',
          memo: sanitizeMemo(tx.memo || b.block_event || 'Transfer'),
          amountAnts: Number(tx.amount_ants || 0),
          feeAnts: Number(tx.fee_ants || 0),
          timestamp: tx.timestamp || b.epoch_end || b.epoch_start || b.timestamp || null,
          txRef: tx.txid || tx.hash || tx.id || `${b.block_height || bi}-${ti}`,
        });
      });
      const events = Array.isArray(b.events) ? b.events : [];
      events.forEach((event, eventIndex) => {
        const attributes = event.attributes || {};
        const pair = String(attributes.pair_id || '');
        const symbol = pair.startsWith('ANET-') ? pair.slice(5) : '';
        const eventTime = event.timestamp || b.epoch_end || b.epoch_start || null;
        const blockHeight = b.block_height ?? b.height ?? '—';
        if (event.event_type === 'SwapExecuted' && symbol) {
          const direction = String(attributes.direction || '');
          const anetToToken = direction.startsWith('ANET->');
          const amountIn = Number(attributes.amount_in || 0);
          const amountOut = Number(attributes.amount_out || 0);
          const amountAnet = (anetToToken ? amountIn : amountOut) / ANTS_PER_ANET;
          const amountToken = tokenUnitsToAmount(symbol, anetToToken ? amountOut : amountIn);
          trades.push({
            side: anetToToken ? 'BUY' : 'SELL',
            pair,
            tokenSymbol: symbol,
            amountAnet,
            amountToken,
            price: amountToken > 0 ? amountAnet / amountToken : null,
            timestamp: eventTime,
            blockHeight,
            eventIndex,
          });
          txs.push({
            blockHeight,
            from: attributes.trader || '—',
            to: '—',
            memo: `Swap ${pair}`,
            amountAnts: amountAnet * ANTS_PER_ANET,
            feeAnts: 0,
            timestamp: eventTime,
            txRef: `${b.block_height || bi}-event-${eventIndex}`,
          });
          return;
        }

        const eventLabels = {
          PoolCreated: 'Pool created',
          LiquidityAdded: 'Liquidity added',
          LiquidityRemoved: 'Liquidity removed',
          TokenTransferred: attributes.from === 'MINT' ? 'Token issued' : 'Token transfer',
          AppActivity: 'App activity',
        };
        const label = eventLabels[event.event_type];
        if (!label) return;
        const asset = String(attributes.token_symbol || attributes.symbol || '');
        const subject = pair || asset || String(attributes.action || '');
        txs.push({
          blockHeight,
          from: attributes.provider || attributes.trader || (attributes.from === 'MINT' ? attributes.to : attributes.from) || attributes.wallet || '—',
          to: attributes.to || '—',
          memo: [label, subject].filter(Boolean).join(' '),
          amountAnts: Number(attributes.amount_ants || 0),
          feeAnts: 0,
          timestamp: eventTime,
          txRef: `${b.block_height || bi}-event-${eventIndex}`,
        });
      });
    });

    txs.sort((a, b) => {
      const ta = Date.parse(a.timestamp || 0) || 0;
      const tb = Date.parse(b.timestamp || 0) || 0;
      return tb - ta;
    });
    state.chainTxs = txs.slice(0, 60);
    state.chainTrades = trades.sort((a, b) => (Date.parse(b.timestamp || 0) || 0) - (Date.parse(a.timestamp || 0) || 0)).slice(0, 80);
  } catch (e) {
    console.warn('loadLatestBlocks:', e?.message || e);
  }
}

async function refreshMarketActivity() {
  await loadLatestBlocks();
  if (state.activeTab !== 'markets') return;
  renderMarketsTable();
  renderChainTxTable();
  renderLastTradesTable();
  refreshSelectedMarketViews();
}

function getMarketPoolsForView() {
  return state.pools;
}

function renderMarketEnvironmentNote() {
  const noteEl = document.getElementById('market-env-note');
  if (!noteEl) return;

  if (!state.pools.length) {
    noteEl.textContent = 'No active Layer 1 pools. Create a token, then add liquidity to open its market.';
    return;
  }

  noteEl.textContent = 'Prices and reserves are live from Layer 1; recent swap counts use its latest 128 blocks.';
}

function refreshSelectedMarketViews() {
  renderMarketMicrostructure();
  captureDexChartSnapshot();
  const history = readDexChartHistory();
  renderDexChart(history);
  renderMarketEnvironmentNote();
}

function hydrateMarketPairSelector() {
  const sel = document.getElementById('market-pair-select');
  const headBadge = document.getElementById('market-selected-pair');
  const pools = getMarketPoolsForView();
  if (pools.length && (!state.marketPair || !pools.some(p => p.token_symbol === state.marketPair))) {
    state.marketPair = state.selectedPool && pools.some(p => p.token_symbol === state.selectedPool)
      ? state.selectedPool
      : pools[0].token_symbol;
  }
  if (sel) {
    if (pools.length === 0) {
      sel.innerHTML = '<option value="">No pools available</option>';
      sel.hidden = true;
    } else {
      sel.innerHTML = pools.map(p => `<option value="${escapeHtml(p.token_symbol)}">ANET / ${escapeHtml(dexTokenDisplaySym(p.token_symbol))}</option>`).join('');
      sel.value = state.marketPair;
      sel.hidden = pools.length <= 1;
    }
  }
  if (headBadge) {
    const activePool = pools.find(p => p.token_symbol === state.marketPair) || pools[0];
    if (!activePool) {
      headBadge.innerHTML = '';
    } else {
      const sym = normSym(activePool.token_symbol);
      const dispSym = dexTokenDisplaySym(sym);
      const spot = getPoolPriceInAnet(activePool);
      headBadge.innerHTML = `
        ${dexPairLogoHtml('ANET', sym, { size: 24 })}
        <strong class="market-spot-pair">ANET / ${escapeHtml(dispSym)}</strong>
        ${spot != null ? `<span class="market-spot-val mono">${fmt(spot, 6)} ANET</span>` : ''}
        ${dexChainPillHtml('L1')}
      `;
    }
  }
}

function getSelectedMarketPool() {
  const sel = document.getElementById('market-pair-select');
  if (sel && sel.value) state.marketPair = sel.value;
  const pools = getMarketPoolsForView();
  if (!state.marketPair && pools.length) state.marketPair = pools[0].token_symbol;
  return pools.find(p => p.token_symbol === state.marketPair) || null;
}

function renderMarketMicrostructure() {
  hydrateMarketPairSelector();
  renderLastTradesTable();
}

function renderLastTradesTable() {
  const tbody = document.getElementById('last-trades-tbody');
  if (!tbody) return;
  const pool = getSelectedMarketPool();
  const sym = pool?.token_symbol;

  const local = state.recentLocalTrades
    .filter(t => !sym || t.tokenSymbol === sym)
    .map(t => ({
      side: t.side,
      price: t.price,
      amountToken: t.amountToken,
      time: t.timestamp,
    }));

  const chainTrades = state.chainTrades
    .filter(trade => !sym || trade.tokenSymbol === sym)
    .slice(0, 16)
    .map(trade => ({
      side: trade.side,
      price: trade.price,
      amountToken: trade.amountToken,
      time: trade.timestamp,
    }));

  const merged = [...local, ...chainTrades]
    .sort((a, b) => (Date.parse(b.time || 0) || b.time || 0) - (Date.parse(a.time || 0) || a.time || 0))
    .slice(0, 16);

  if (merged.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" style="padding:18px;text-align:center;color:var(--muted);">No recent trades yet. Execute a swap to start the tape.</td></tr>';
    return;
  }

  tbody.innerHTML = merged.map(r => {
    const sideColor = r.side === 'SELL' ? '#c5221f' : (r.side === 'BUY' ? '#188038' : 'var(--muted)');
    return `<tr>
      <td class="mono" style="color:${sideColor};font-weight:700;">${r.side}</td>
      <td class="mono">${r.price != null ? fmt(r.price, 6) : '—'}</td>
      <td class="mono">${fmt(r.amountToken, 4)} ${sym || ''}</td>
      <td style="font-size:13px;color:var(--muted-2);">${formatRelativeTime(r.time)}</td>
    </tr>`;
  }).join('');
}

function renderChainTxTable() {
  const tbody = document.getElementById('chain-tx-tbody');
  if (!tbody) return;
  if (!state.chainTxs.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="table-empty">No chain transactions available.</td></tr>';
    return;
  }
  tbody.innerHTML = state.chainTxs.slice(0, 16).map(tx => `
    <tr>
      <td class="mono">#${escapeHtml(tx.blockHeight)}</td>
      <td class="mono">${shortAddr(tx.from)}</td>
      <td>${sanitizeMemo(tx.memo)}</td>
      <td>${formatRelativeTime(tx.timestamp)}</td>
    </tr>
  `).join('');
}

function renderMarketsTable() {
  const tbody = document.getElementById('markets-tbody');
  if (!tbody) return;
  const query = String(document.getElementById('market-search')?.value || '').trim().toUpperCase();
  const pools = getMarketPoolsForView().filter(pool => {
    const symbol = normSym(pool.token_symbol);
    const name = String(state.tokenMeta[symbol]?.name || '').toUpperCase();
    return !query || symbol.includes(query) || name.includes(query) || `ANET-${symbol}`.includes(query);
  });
  if (!pools.length) {
    const message = state.pools.length
      ? 'No pairs match this search.'
      : 'No Layer 1 pools yet. Create a token and add liquidity to open a market.';
    tbody.innerHTML = `<tr><td colspan="9" class="table-empty">${message}</td></tr>`;
    hydrateMarketPairSelector();
    renderMarketEnvironmentNote();
    return;
  }
  const activeSym = state.marketPair || (pools[0] && normSym(pools[0].token_symbol)) || '';
  tbody.innerHTML = pools.map(pool => {
    const symbol = normSym(pool.token_symbol);
    const dispSym = dexTokenDisplaySym(symbol);
    const anetReserve = Number(pool.anet_reserve_anet || ants2anet(pool.anet_reserve_ants || 0));
    const tokenReserve = tokenUnitsToAmount(symbol, pool.token_reserve_units || 0);
    const price = tokenReserve > 0 ? anetReserve / tokenReserve : 0;
    const fee = ((pool.fee_bps || 30) / 100).toFixed(2);
    const recentTrades = state.chainTrades.filter(trade => trade.tokenSymbol === symbol);
    const volumeAnet = recentTrades.reduce((sum, trade) => sum + (Number(trade.amountAnet) || 0), 0);
    const token = state.tokenMeta[symbol];
    const known = KNOWN_TOKENS.find(t => t.symbol === symbol);
    const tokenTitle = token?.name || known?.name || symbol;
    const supplyUnits = token?.total_supply_units ?? String(token?.total_supply ?? '0');
    const fdv = token ? tokenUnitsToAmount(symbol, supplyUnits) * price : null;
    const isSelected = symbol === activeSym;
    return `<tr data-symbol="${escapeHtml(symbol)}" class="${isSelected ? 'is-selected' : ''}">
      <td class="market-pair-cell">
        <div class="pair-cell">
          ${dexPairLogoHtml('ANET', symbol, { size: 30 })}
          <div>
            <strong>ANET / ${escapeHtml(dispSym)}</strong>
            <small class="pair-sub-chain"><img src="assets/img/tokens/anet.png" width="12" height="12" alt=""><span>${escapeHtml(tokenTitle)} · A Network L1</span></small>
          </div>
        </div>
      </td>
      <td class="mono">${fmt(price, 6)} ANET</td>
      <td>${recentTrades.length}</td>
      <td class="mono">${fmt(volumeAnet, 4)}</td>
      <td class="mono"><span class="dex-val-logo">${dexTokenLogoHtml('ANET', { size: 15, chain: null })} ${fmt(anetReserve, 4)}</span></td>
      <td class="mono"><span class="dex-val-logo">${dexTokenLogoHtml(symbol, { size: 15, chain: null })} ${fmt(tokenReserve, 4)} ${escapeHtml(dispSym)}</span></td>
      <td class="mono">${fdv == null ? '—' : fmt(fdv, 4)}</td>
      <td><span class="pool-fee">${fee}%</span></td>
      <td><button class="btn btn-outline btn-sm" type="button" data-trade="${escapeHtml(symbol)}">Trade →</button></td>
    </tr>`;
  }).join('');
  tbody.querySelectorAll('tr[data-symbol]').forEach(row => {
    row.addEventListener('click', () => {
      state.marketPair = row.dataset.symbol;
      const sel = document.getElementById('market-pair-select');
      if (sel) sel.value = state.marketPair;
      tbody.querySelectorAll('tr[data-symbol]').forEach(r => r.classList.toggle('is-selected', r === row));
      refreshSelectedMarketViews();
    });
  });
  // The row selects its pair on click; its Trade button must not.
  tbody.querySelectorAll('button[data-trade]').forEach(btn => {
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      openTokenMarket(btn.dataset.trade);
    });
  });
  hydrateMarketPairSelector();
  renderMarketEnvironmentNote();
}

/* ── DEX Chart functions ────────────────────– */
function getDexChartTimeframe() {
  const tf = DEX_CHART_TIMEFRAMES.find(t => t.key === state.dexChartTimeframeKey);
  return tf || DEX_CHART_TIMEFRAMES[0];
}

function getDexChartHistoryKey() {
  const pool = getSelectedMarketPool();
  return pool ? `dex_chart_history_${normalizeKey(pool.token_symbol)}` : null;
}

function normalizeKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '');
}

function readDexChartHistory() {
  try {
    const key = getDexChartHistoryKey();
    if (!key) return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => ({
        t: safeIntDex(item?.t),
        v: parseFloat(item?.v) || 0,
      }))
      .filter((item) => item.t > 0 && item.v > 0)
      .slice(-DEX_CHART_HISTORY_POINTS);
  } catch (_) {
    return [];
  }
}

function writeDexChartHistory(points) {
  try {
    const key = getDexChartHistoryKey();
    if (!key) return;
    localStorage.setItem(key, JSON.stringify(points.slice(-DEX_CHART_HISTORY_POINTS)));
  } catch (_) {
    // Ignore localStorage write failures
  }
}

function safeIntDex(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.floor(num));
}

function captureDexChartSnapshot() {
  const pool = getSelectedMarketPool();
  if (!pool) return;
  
  const price = getPoolPriceInAnet(pool);
  if (price == null || !isFinite(price) || price <= 0) return;
  
  const key = getDexChartHistoryKey();
  if (!key) return;
  
  if (!state.dexChartPriceHistory[key]) {
    state.dexChartPriceHistory[key] = [];
  }
  
  const history = state.dexChartPriceHistory[key];
  const now = Date.now();
  const last = history[history.length - 1];
  
  if (last && Math.abs(last.v - price) < 1e-12 && now - last.t < 1000) {
    last.t = now;
  } else {
    history.push({ t: now, v: price });
  }
  
  if (history.length > DEX_CHART_HISTORY_POINTS) {
    history.splice(0, history.length - DEX_CHART_HISTORY_POINTS);
  }
  
  writeDexChartHistory(history);
}

function aggregateDexChartHistory(history, bucketMs) {
  if (!Array.isArray(history) || history.length === 0) return [];
  
  const buckets = {};
  history.forEach(point => {
    const bucketKey = Math.floor(point.t / bucketMs);
    if (!buckets[bucketKey]) {
      buckets[bucketKey] = { times: [], prices: [] };
    }
    buckets[bucketKey].times.push(point.t);
    buckets[bucketKey].prices.push(point.v);
  });
  
  return Object.keys(buckets)
    .sort((a, b) => Number(a) - Number(b))
    .map(bucketKey => {
      const bucket = buckets[bucketKey];
      const prices = bucket.prices;
      const open = prices[0];
      const close = prices[prices.length - 1];
      const high = Math.max(...prices);
      const low = Math.min(...prices);
      const isBullish = close >= open;
      return {
        t: Number(bucketKey) * bucketMs,
        open,
        close,
        high,
        low,
        isBullish,
      };
    });
}

function renderDexChart(history) {
  const svg = document.getElementById('dex-chart-svg');
  const emptyNoteEl = document.getElementById('dex-chart-empty-note');
  if (!svg || !Array.isArray(history) || history.length === 0) {
    if (svg) svg.innerHTML = '';
    if (emptyNoteEl) {
      emptyNoteEl.style.display = 'flex';
      emptyNoteEl.textContent = 'No observed price history yet. Snapshots are collected while this market is open.';
    }
    const startEl = document.getElementById('dex-chart-start');
    const midEl = document.getElementById('dex-chart-mid');
    const endEl = document.getElementById('dex-chart-end');
    if (startEl) startEl.textContent = '—';
    if (midEl) midEl.textContent = '—';
    if (endEl) endEl.textContent = '—';
    return;
  }

  const timeframe = getDexChartTimeframe();
  const fullOhlc = aggregateDexChartHistory(history, timeframe.bucketMs);
  
  // Apply viewport slicing for pan/zoom
  const total = fullOhlc.length;
  let viewStart = Math.max(0, state.dexChartViewStart || 0);
  let viewCount = state.dexChartViewCount || Math.min(DEX_CHART_MAX_VISIBLE_CANDLES, total);
  if (viewCount === 0 || viewCount > total) viewCount = total;
  viewStart = Math.max(0, Math.min(total - viewCount, viewStart));
  state.dexChartViewStart = viewStart;
  state.dexChartViewCount = viewCount;
  
  const ohlc = fullOhlc.slice(viewStart, viewStart + viewCount);
  if (!ohlc.length) {
    if (emptyNoteEl) {
      emptyNoteEl.style.display = 'flex';
      emptyNoteEl.textContent = 'Not enough observed data points to draw this chart.';
    }
    return;
  }
  if (emptyNoteEl) emptyNoteEl.style.display = 'none';

  const allHighs = ohlc.map((c) => c.high);
  const allLows = ohlc.map((c) => c.low);
  const rawMax = Math.max(...allHighs);
  const rawMin = Math.min(...allLows);
  const rawRange = Math.max(1, rawMax - rawMin);
  const pad = Math.max(1, rawRange * 0.08);
  const maxValue = rawMax + pad;
  const minValue = Math.max(0, rawMin - pad);
  const range = Math.max(1, maxValue - minValue);

  // Drawn 1:1 in the box inside the container's border, so the 13px axis labels are never scaled down on phones.
  const rect = svg.getBoundingClientRect();
  const width = Math.max(200, rect.width || 600);
  const height = rect.height || 300;
  const rightAxisWidth = 76;
  const leftPad = 12;
  const topPad = 12;
  const bottomPad = 16;
  const plotWidth = width - leftPad * 2 - rightAxisWidth;
  const plotHeight = height - topPad - bottomPad;
  const candleStep = Math.max(6, plotWidth / Math.max(1, ohlc.length));
  const valueToY = (value) => topPad + (maxValue - value) / range * plotHeight;

  // Draw observed pool-price samples as a single line.
  const points = ohlc.map((candle, index) => ({
    x: leftPad + index * candleStep + candleStep * 0.5,
    y: valueToY(candle.close),
  }));
  const firstClose = ohlc[0].close;
  const lastClose = ohlc[ohlc.length - 1].close;
  const trendColor = lastClose >= firstClose ? '#188038' : '#c5221f';
  const trendFill = lastClose >= firstClose ? 'rgba(34,231,184,0.14)' : 'rgba(255,125,143,0.14)';

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(' ');
  const baselineY = (topPad + plotHeight).toFixed(2);
  const areaPath = points.length
    ? `M${points[0].x.toFixed(2)} ${baselineY} `
      + points.map((p) => `L${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')
      + ` L${points[points.length - 1].x.toFixed(2)} ${baselineY} Z`
    : '';
  const candleSvgs =
    `<path class="dex-trend-area" d="${areaPath}" fill="${trendFill}" stroke="none"></path>`
    + `<path class="dex-trend-line" d="${linePath}" fill="none" stroke="${trendColor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"></path>`;

  const gridLevels = [minValue, minValue + range / 2, maxValue];
  const gridLines = gridLevels
    .map((v) => {
      const y = valueToY(v);
      return `<line class="dex-grid-line" x1="${leftPad}" y1="${y.toFixed(2)}" x2="${(leftPad + plotWidth).toFixed(2)}" y2="${y.toFixed(2)}" stroke="rgba(88,197,255,0.1)" stroke-width="0.8"></line>`;
    })
    .join('');

  const rightAxisLabels = gridLevels
    .map((v) => {
      const y = valueToY(v);
      return `<text class="dex-axis-text" x="${(width - 6).toFixed(2)}" y="${(y + 3).toFixed(2)}" text-anchor="end" font-size="13" fill="var(--muted)">${fmt(v, 6)}</text>`;
    })
    .join('');

  const lastCandle = ohlc[ohlc.length - 1];
  const lastY = valueToY(lastCandle.close);
  const lastX = leftPad + (ohlc.length - 1) * candleStep + candleStep * 0.5;
  const lastMarker = `<circle class="dex-last-dot" cx="${lastX.toFixed(2)}" cy="${lastY.toFixed(2)}" r="2.5" fill="#1a73e8" stroke="rgba(216,251,255,0.6)" stroke-width="1.2"></circle>`;

  const pool = getSelectedMarketPool();
  const sym = pool?.token_symbol || '?';
  const title = `Observed ${timeframe.label} ANET price for ${sym}. Last: ${fmt(lastCandle?.close, 6)} ANET per token.`;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('aria-label', title);
  svg.innerHTML = `<title>${title}</title>${gridLines}${candleSvgs}${lastMarker}${rightAxisLabels}`;

  state.dexChartLastRender = {
    candles: ohlc,
    totalCandles: fullOhlc.length,
    chartWidth: width,
    chartHeight: height,
    topPad,
    bottomPad: topPad + plotHeight,
    plotLeft: leftPad,
    plotRight: leftPad + plotWidth,
    candleStep,
    valueToY,
  };

  const first = ohlc[0];
  const middle = ohlc[Math.floor(ohlc.length / 2)];
  const last = ohlc[ohlc.length - 1];
  
  const formatLabel = (ts) => {
    if (!ts || ts <= 0) return '-';
    const date = new Date(ts);
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
  };
  
  const startEl = document.getElementById('dex-chart-start');
  const midEl = document.getElementById('dex-chart-mid');
  const endEl = document.getElementById('dex-chart-end');
  if (startEl) startEl.textContent = formatLabel(first?.t || 0);
  if (midEl) midEl.textContent = formatLabel(middle?.t || 0);
  if (endEl) endEl.textContent = formatLabel(last?.t || 0);
  
  setActiveDexChartTimeframeButton();
}

function setActiveDexChartTimeframeButton() {
  const buttons = document.querySelectorAll('#dex-chart-timeframes button');
  buttons.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.timeframe === state.dexChartTimeframeKey);
  });
}

function setDexChartTimeframe(timeframeKey) {
  if (timeframeKey === state.dexChartTimeframeKey) return;
  state.dexChartTimeframeKey = timeframeKey;
  state.dexChartViewStart = 0;
  state.dexChartViewCount = 0;
  setActiveDexChartTimeframeButton();
  const history = readDexChartHistory();
  renderDexChart(history);
}

function onDexChartWheel(event) {
  const render = state.dexChartLastRender;
  if (!render) return;
  event.preventDefault();

  const total = render.totalCandles;
  const oldCount = Math.max(1, state.dexChartViewCount || total);
  const oldStart = Math.max(0, state.dexChartViewStart || 0);

  let nextCount = oldCount;
  if (event.deltaY < 0) {
    nextCount = Math.max(12, Math.round(oldCount * 0.84));
  } else {
    nextCount = Math.min(total, Math.round(oldCount * 1.18));
  }

  if (nextCount === oldCount) return;

  const rect = document.getElementById('dex-chart-container').getBoundingClientRect();
  const x = event.clientX - rect.left;
  const ratio = Math.max(0, Math.min(1, (x - render.plotLeft) / Math.max(1, render.plotRight - render.plotLeft)));
  const anchor = oldStart + Math.floor(ratio * oldCount);
  const nextStart = Math.round(anchor - ratio * nextCount);

  state.dexChartViewCount = nextCount;
  state.dexChartViewStart = Math.max(0, Math.min(total - nextCount, nextStart));
  const history = readDexChartHistory();
  renderDexChart(history);
}

function onDexChartDragStart(event) {
  const render = state.dexChartLastRender;
  if (!render) return;
  const rect = document.getElementById('dex-chart-container').getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  const withinX = x >= render.plotLeft && x <= render.plotRight;
  const withinY = y >= render.topPad && y <= render.bottomPad;
  if (!withinX || !withinY) return;

  state.dexChartDrag = {
    startX: event.clientX,
    startViewStart: state.dexChartViewStart || 0,
  };
  document.getElementById('dex-chart-container').classList.add('is-dragging');
}

function onDexChartDragMove(event) {
  if (!state.dexChartDrag || !state.dexChartLastRender) return;

  const render = state.dexChartLastRender;
  const dx = event.clientX - state.dexChartDrag.startX;
  const shift = Math.round(-dx / Math.max(1, render.candleStep));
  const total = render.totalCandles;
  const viewCount = state.dexChartViewCount || total;
  const maxStart = Math.max(0, total - viewCount);
  const nextStart = Math.max(0, Math.min(maxStart, state.dexChartDrag.startViewStart + shift));
  if (nextStart === state.dexChartViewStart) return;

  state.dexChartViewStart = nextStart;
  const history = readDexChartHistory();
  renderDexChart(history);
}

function onDexChartDragEnd() {
  state.dexChartDrag = null;
  document.getElementById('dex-chart-container')?.classList.remove('is-dragging');
}

/* ── Liquidity panel ────────────────────────── */
function renderLiquidityPools() {
  const sel = document.getElementById('liq-pool-select');
  if (!sel) return;
  sel.innerHTML = state.pools.map(p => `<option value="${escapeHtml(p.token_symbol)}">ANET / ${escapeHtml(p.token_symbol)}</option>`).join('');
  if (state.pools.length === 0) sel.innerHTML = '<option value="">No pools available</option>';
}

async function doAddLiquidity() {
  if (INVESTOR_WEB_VIEW_ONLY) {
    toast('Investor web view is read-only for liquidity writes. Use wallet app.', 'info', 5000);
    openWalletApp('liquidity');
    return;
  }
  if (!ensureAnetSigner()) return;

  const sym    = document.getElementById('liq-pool-select')?.value;
  const anetAmt = parseFloat(document.getElementById('liq-anet-amount')?.value);
  const tokAmt  = parseFloat(document.getElementById('liq-token-amount')?.value);

  if (!sym)          { toast('Select a pool', 'error'); return; }
  if (isNaN(anetAmt) || anetAmt <= 0) { toast('Enter ANET amount', 'error'); return; }
  if (isNaN(tokAmt)  || tokAmt <= 0)  { toast('Enter token amount', 'error'); return; }

  const btn = document.getElementById('add-liq-btn');
  btn.disabled = true;
  btn.textContent = 'Adding…';

  try {
    const result = await addLiquidity({
      provider: state.anetWallet.address,
      tokenSymbol: sym,
      anetAmountAnts: anet2ants(anetAmt),
      tokenAmountUnits: tokenAmountToUnits(sym, tokAmt),
    });
    toast(`Liquidity added! LP units: ${result.lp_minted}`, 'success', 6000);
    recordChainActivity('web_dex_add_liquidity', 'success', `ANET/${normSym(sym)}`);
    await Promise.all([refreshPools(), refreshAnetBalance()]);
    document.getElementById('liq-anet-amount').value = '';
    document.getElementById('liq-token-amount').value = '';
  } catch (e) {
    toast(e.message || 'Add liquidity failed', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Add Liquidity';
  }
}

async function doCreatePool() {
  if (INVESTOR_WEB_VIEW_ONLY) {
    toast('Pool creation is available in wallet app only.', 'info', 5000);
    openWalletApp('create-pool');
    return;
  }
  if (!ensureAnetSigner()) return;

  const sym    = document.getElementById('create-token-sym')?.value?.trim()?.toUpperCase();
  const anetAmt = parseFloat(document.getElementById('create-anet-amount')?.value);
  const tokAmt  = parseFloat(document.getElementById('create-token-amount')?.value);
  const fee     = parseInt(document.getElementById('create-fee-bps')?.value || '30');

  if (!sym)          { toast('Enter token symbol', 'error'); return; }
  if (isNaN(anetAmt) || anetAmt <= 0) { toast('Enter ANET amount', 'error'); return; }
  if (isNaN(tokAmt)  || tokAmt <= 0)  { toast('Enter token amount', 'error'); return; }

  const discoveryMode = isCreatePoolDiscoveryModeEnabled();

  // When discovery mode is OFF, enforce stable-pair 1:1 bootstrap at submission.
  const submitTokAmt = (!discoveryMode && isStableSymbol(sym)) ? anetAmt : tokAmt;
  if (!discoveryMode && isStableSymbol(sym) && Math.abs(tokAmt - anetAmt) > 0.0000001) {
    const tokEl = document.getElementById('create-token-amount');
    if (tokEl) tokEl.value = String(anetAmt);
    toast(`Adjusted ${sym} amount to match ANET for a 1:1 starting ratio (market sets the real price).`, 'info', 3500);
  }

  const btn = document.getElementById('create-pool-btn');
  btn.disabled = true;
  btn.textContent = 'Creating…';

  try {
    await createPool({
      provider: state.anetWallet.address,
      tokenSymbol: sym,
      anetAmountAnts: anet2ants(anetAmt),
      tokenAmountUnits: tokenAmountToUnits(sym, submitTokAmt),
      feeBps: fee,
    });
    toast(`Pool ANET/${sym} created!`, 'success', 6000);
    recordChainActivity('web_dex_create_pool', 'success', `ANET/${normSym(sym)}`);
    await refreshPools();
    applyCreatePoolStartDefaults();
    syncCreatePoolPegDraft();
  } catch (e) {
    toast(e.message || 'Create pool failed', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Create Pool';
  }
}

/* ── Open L1 Market (guided ANET/wANET pool seeding) ─────────────────
   Every step is a signed Layer-1 action recorded in a block:
   wrap (dex_wrap), create pool (dex_create_pool), add liquidity
   (dex_add_liquidity). Nothing is off-chain. */
let l1MarketPair = 'WANET';
function setL1MarketPair(sym) {
  l1MarketPair = normSym(sym) || 'WANET';
  document.querySelectorAll('#l1-pair-row .net-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.pair === l1MarketPair));
  const isWrap = l1MarketPair === 'WANET';
  const wrapStep = document.getElementById('l1-step-wrap');
  if (wrapStep) wrapStep.style.display = isWrap ? '' : 'none';
  const oneClick = document.getElementById('l1-oneclick');
  if (oneClick) oneClick.style.display = isWrap ? '' : 'none';
  document.querySelectorAll('.l1-pair-name').forEach(el => { el.textContent = isWrap ? 'wANET' : l1MarketPair; });
  const pairLabel = document.getElementById('l1-pair-label');
  if (pairLabel) pairLabel.textContent = isWrap ? 'wANET' : l1MarketPair;
  const pairInput = document.getElementById('l1-pool-pair');
  if (pairInput) pairInput.placeholder = (isWrap ? 'wANET' : l1MarketPair) + ' amount';
  const note = document.getElementById('l1-pair-note');
  if (note) note.innerHTML = isWrap
    ? 'wANET is the external market asset and native ANET stays mining-originated. This pair is a market bridge-out venue: users set depth and markets set price.'
    : `${l1MarketPair} is a <strong>dollar-priced</strong> pair. The ratio you deposit only seeds a starting point — the <strong>free market</strong> (and arbitrage with the wANET market) discovers the real price. The ${l1MarketPair} side must be a reserve-backed L1 asset (bring it onto L1 first) and is subject to the v3.9 real-liquidity gates.`;
  const step1 = document.getElementById('l1-step1-note');
  if (step1) step1.innerHTML = isWrap
    ? 'Bring native ANET onto L1 from mining issuance only. External wANET cannot be bridged into native ANET under the one-way policy.'
    : `You need <strong>native ANET</strong> and reserve-backed <strong>${l1MarketPair}</strong> on L1. Bring both onto L1 with your own wallet first; balances are debited when you seed the pool.`;
  const step3 = document.getElementById('l1-step3-note');
  if (step3) step3.innerHTML = isWrap
    ? 'Equal amounts seed a starting inventory split only. Market price is never guaranteed to stay 1:1. 0.30% pool fee. Once any pool is live, anyone can buy and sell ANET on the L1 DEX.'
    : `The ANET:${l1MarketPair} ratio only seeds a starting point — the free market discovers the price from there. 0.30% pool fee. Disclose reserves per the v3.9 gates.`;
  openL1MarketRefresh();
}

async function openL1MarketRefresh() {
  const statusEl = document.getElementById('l1-market-status');
  if (!statusEl) return;
  if (!state.anetWallet.address) {
    statusEl.innerHTML = 'Connect your ANET wallet (or the extension) to begin.';
    return;
  }
  let anet = null;
  try {
    const acct = await getAccount(state.anetWallet.address);
    anet = window.AnetUI.balances(acct).spendable / ANTS_PER_ANET;
  } catch (_) {}
  const pool = state.pools.find(p => normSym(p.token_symbol) === l1MarketPair);
  const via = walletViaLabel();
  const pairName = l1MarketPair === 'WANET' ? 'wANET' : l1MarketPair;
  statusEl.innerHTML =
    `Wallet <strong>${shortAddr(state.anetWallet.address)}${via}</strong> · ` +
    `L1 ANET: <strong>${anet == null ? '—' : fmt(anet, 4)}</strong> · ` +
    `ANET/${pairName} pool: <strong style="color:${pool ? 'var(--accent-2)' : 'var(--muted-2)'};">${pool ? 'LIVE' : 'not created'}</strong>`;
}

async function openL1MarketWrap() {
  if (!ensureAnetSigner()) return;
  const amt = parseFloat(document.getElementById('l1-wrap-amount')?.value);
  if (!(amt > 0)) { toast('Enter an ANET amount to wrap', 'error'); return; }
  const btn = document.getElementById('l1-wrap-btn');
  const msg = document.getElementById('l1-market-msg');
  if (btn) { btn.disabled = true; btn.textContent = 'Wrapping…'; }
  if (msg) { msg.className = 'swap-status show loading'; msg.innerHTML = '<span class="spinner"></span> Signing & recording wrap on L1…'; }
  try {
    await dexWrap(anet2ants(amt));
    if (msg) { msg.className = 'swap-status show success'; msg.textContent = `✓ Wrapped ${fmt(amt, 4)} ANET → wANET · recorded on L1.`; }
    toast('Wrapped on L1', 'success');
    recordChainActivity('l1_market_wrap', 'success', `${amt} ANET`);
    document.getElementById('l1-wrap-amount').value = '';
    await Promise.all([refreshAnetBalance(), refreshPools()]);
    openL1MarketRefresh();
  } catch (e) {
    if (msg) { msg.className = 'swap-status show error'; msg.textContent = `✕ ${e.message || 'Wrap failed'}`; }
    toast(e.message || 'Wrap failed', 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Wrap'; }
  }
}

async function openL1MarketCreate() {
  if (!ensureAnetSigner()) return;
  const anetAmt = parseFloat(document.getElementById('l1-pool-anet')?.value);
  const pairAmt = parseFloat(document.getElementById('l1-pool-pair')?.value);
  const pairName = l1MarketPair === 'WANET' ? 'wANET' : l1MarketPair;
  if (!(anetAmt > 0) || !(pairAmt > 0)) { toast(`Enter ANET and ${pairName} amounts`, 'error'); return; }
  const btn = document.getElementById('l1-create-btn');
  const msg = document.getElementById('l1-market-msg');
  if (btn) { btn.disabled = true; btn.textContent = 'Opening…'; }
  if (msg) { msg.className = 'swap-status show loading'; msg.innerHTML = '<span class="spinner"></span> Signing & broadcasting to A Network L1…'; }
  try {
    const existing = state.pools.find(p => normSym(p.token_symbol) === l1MarketPair);
    if (existing) {
      await addLiquidity({
        provider: state.anetWallet.address,
        tokenSymbol: l1MarketPair,
        anetAmountAnts: anet2ants(anetAmt),
        tokenAmountUnits: tokenAmountToUnits(l1MarketPair, pairAmt),
      });
      if (msg) { msg.className = 'swap-status show success'; msg.textContent = `✓ Added liquidity to ANET/${pairName} · recorded on L1.`; }
    } else {
      await createPool({
        provider: state.anetWallet.address,
        tokenSymbol: l1MarketPair,
        anetAmountAnts: anet2ants(anetAmt),
        tokenAmountUnits: tokenAmountToUnits(l1MarketPair, pairAmt),
        feeBps: 30,
      });
      if (msg) { msg.className = 'swap-status show success'; msg.textContent = `✓ ANET/${pairName} pool created & seeded. The L1 market is OPEN — recorded on-chain.`; }
    }
    toast('L1 market opened', 'success', 6000);
    recordChainActivity('open_l1_market', 'success', `ANET/${l1MarketPair}`);
    document.getElementById('l1-pool-anet').value = '';
    document.getElementById('l1-pool-pair').value = '';
    await Promise.all([refreshPools(), refreshAnetBalance()]);
    renderSwapTokenSelectors();
    openL1MarketRefresh();
  } catch (e) {
    if (msg) { msg.className = 'swap-status show error'; msg.textContent = `✕ ${e.message || 'Failed to open market'}`; }
    toast(e.message || 'Failed to open market', 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Create & Open Market'; }
  }
}

// One-click: wrap the shortfall + create/seed the ANET/wANET pool in a single guided flow.
async function openL1MarketSeedOneClick() {
  if (l1MarketPair !== 'WANET') { toast('One-click seeding is for the ANET/wANET on-ramp pair.', 'info'); return; }
  if (!ensureAnetSigner()) return;
  const perSide = parseFloat(document.getElementById('l1-seed-amount')?.value);
  if (!(perSide > 0)) { toast('Enter the ANET amount per side', 'error'); return; }
  const btn = document.getElementById('l1-seed-btn');
  const msg = document.getElementById('l1-market-msg');
  const setBtn = (t, d) => { if (btn) { btn.textContent = t; btn.disabled = d; } };
  const setMsg = (cls, html) => { if (msg) { msg.className = `swap-status show ${cls}`; msg.innerHTML = html; } };
  setBtn('Working…', true);
  try {
    const perSideUnits = BigInt(anet2ants(perSide));

    // Read balances so we wrap only the shortfall and can pre-check native ANET (AIP-2: the spendable part).
    let nativeAnts = 0n, lockedAnts = 0n, wanetUnits = 0n;
    try {
      const acct = await getAccount(state.anetWallet.address);
      const bal = window.AnetUI.balances(acct);
      nativeAnts = BigInt(bal.spendable);
      lockedAnts = BigInt(bal.locked);
      wanetUnits = BigInt((acct.asset_balances && acct.asset_balances.WANET) || 0);
    } catch (_) {}

    const wrapUnits = perSideUnits > wanetUnits ? (perSideUnits - wanetUnits) : 0n;
    const requiredNative = perSideUnits + wrapUnits; // pool ANET side + amount to wrap
    if ((nativeAnts > 0n || lockedAnts > 0n) && nativeAnts < requiredNative) {
      const need = Number(requiredNative) / ANTS_PER_ANET;
      const have = Number(nativeAnts) / ANTS_PER_ANET;
      const locked = lockedAnts > 0n ? ` spendable; ${fmt(Number(lockedAnts) / ANTS_PER_ANET, 4)} ANET is still locked` : '';
      setMsg('error', `✕ Not enough native L1 ANET. Need ~${fmt(need, 4)} ANET (have ${fmt(have, 4)}${locked}). Bring more ANET onto L1 first.`);
      toast('Insufficient L1 ANET', 'error');
      return;
    }

    // Step 1 — wrap the shortfall to wANET.
    if (wrapUnits > 0n) {
      setMsg('loading', '<span class="spinner"></span> Step 1/2 · signing wrap ANET → wANET on L1…');
      await dexWrap(wrapUnits.toString());
      recordChainActivity('l1_market_wrap', 'success', `${Number(wrapUnits) / ANTS_PER_ANET} ANET`);
      await Promise.all([refreshAnetBalance(), refreshPools()]);
    }

    // Step 2 — create the pool (or add to it if it already exists).
    const existing = state.pools.find(p => normSym(p.token_symbol) === 'WANET');
    setMsg('loading', `<span class="spinner"></span> Step 2/2 · signing ${existing ? 'add liquidity' : 'create pool'} on A Network L1…`);
    const args = {
      provider: state.anetWallet.address,
      tokenSymbol: 'WANET',
      anetAmountAnts: perSideUnits.toString(),
      tokenAmountUnits: perSideUnits.toString(),
    };
    if (existing) await addLiquidity(args);
    else await createPool({ ...args, feeBps: 30 });

    setMsg('success', existing
      ? '✓ Added liquidity to the ANET/wANET market · recorded on L1.'
      : '✓ ANET/wANET pool created & seeded. The L1 market is OPEN — recorded on-chain.');
    toast('L1 market opened', 'success', 6000);
    recordChainActivity('open_l1_market', 'success', 'ANET/WANET');
    const seedInput = document.getElementById('l1-seed-amount');
    if (seedInput) seedInput.value = '';
    await Promise.all([refreshPools(), refreshAnetBalance()]);
    renderSwapTokenSelectors();
    openL1MarketRefresh();
  } catch (e) {
    setMsg('error', `✕ ${e.message || 'Failed to open market'}`);
    toast(e.message || 'Failed to open market', 'error');
  } finally {
    setBtn('Seed market', false);
  }
}

function isStableSymbol(sym) {
  return ['USDT', 'USDC', 'DAI', 'BUSD'].includes((sym || '').toUpperCase());
}

function isCreatePoolDiscoveryModeEnabled() {
  const el = document.getElementById('create-discovery-mode');
  return !!el && el.checked;
}

function applyCreatePoolStartDefaults() {
  const symEl  = document.getElementById('create-token-sym');
  const anetEl = document.getElementById('create-anet-amount');
  const tokEl  = document.getElementById('create-token-amount');
  const feeEl  = document.getElementById('create-fee-bps');
  const discoveryEl = document.getElementById('create-discovery-mode');
  if (!symEl || !anetEl || !tokEl || !feeEl) return;

  if (!symEl.value || !symEl.value.trim()) symEl.value = 'USDT';
  if (!anetEl.value || parseFloat(anetEl.value) <= 0) anetEl.value = '1';
  tokEl.value = anetEl.value;
  if (!feeEl.value || parseInt(feeEl.value, 10) <= 0) feeEl.value = '30';
  if (discoveryEl) discoveryEl.checked = true;
}

async function useAvailableAnetForCreatePool() {
  const anetEl = document.getElementById('create-anet-amount');
  const tokEl = document.getElementById('create-token-amount');
  const symEl = document.getElementById('create-token-sym');
  if (!anetEl || !tokEl || !symEl) return;

  if (!state.anetWallet.address) {
    toast('Connect ANET wallet first to use available balance.', 'error');
    openAnetWalletModal();
    return;
  }
  if (state.anetWallet.balance == null) {
    await refreshAnetBalance();
  }
  if (state.anetWallet.balance == null || Number(state.anetWallet.balance) <= 0) {
    toast('No ANET balance available in connected wallet.', 'error');
    return;
  }

  const availableAnet = Number(state.anetWallet.balance) / ANTS_PER_ANET;
  const amountStr = Math.max(availableAnet, 0).toFixed(8);
  const amount = parseFloat(amountStr);
  anetEl.value = amountStr;

  const sym = (symEl.value || '').trim().toUpperCase();
  if (!isCreatePoolDiscoveryModeEnabled() && isStableSymbol(sym)) {
    tokEl.value = amountStr;
  } else if (!tokEl.value || parseFloat(tokEl.value) <= 0) {
    tokEl.value = amountStr;
  }

  syncCreatePoolPegDraft();
  toast(`Filled ANET amount from wallet balance: ${amountStr} ANET`, 'info', 4500);
}

function quickCreateStablePool(symbol) {
  const symEl  = document.getElementById('create-token-sym');
  const anetEl = document.getElementById('create-anet-amount');
  const tokEl  = document.getElementById('create-token-amount');
  const feeEl  = document.getElementById('create-fee-bps');
  if (!symEl || !anetEl || !tokEl) return;

  symEl.value = symbol;
  // Keep a small bootstrap amount by default so operators can test immediately.
  if (!anetEl.value || parseFloat(anetEl.value) <= 0) anetEl.value = '1';
  tokEl.value = anetEl.value;
  if (feeEl && (!feeEl.value || parseInt(feeEl.value, 10) <= 0)) feeEl.value = '30';

  syncCreatePoolPegDraft();
  updateCreatePoolDepthPreview();

  toast(`Draft set: ANET/${symbol} at a 1:1 starting ratio. The market sets the real price from here — no fixed or guaranteed USD value. Review and click Create Pool.`, 'info', 4500);
}

function syncCreatePoolPegDraft() {
  const symEl  = document.getElementById('create-token-sym');
  const anetEl = document.getElementById('create-anet-amount');
  const tokEl  = document.getElementById('create-token-amount');
  const hintEl = document.getElementById('create-peg-hint');
  if (!symEl || !anetEl || !tokEl) return;

  const sym = (symEl.value || '').trim().toUpperCase();
  const anetAmt = parseFloat(anetEl.value || '0');
  const discoveryMode = isCreatePoolDiscoveryModeEnabled();

  if (!discoveryMode && isStableSymbol(sym) && !isNaN(anetAmt) && anetAmt > 0) {
    tokEl.value = String(anetAmt);
    if (hintEl) {
      hintEl.textContent = `Peg mode active: ${sym} amount mirrors ANET amount (1:1 starting ratio). The AMM discovers the real price — no fixed USD value.`;
      hintEl.style.color = 'var(--accent-2)';
    }
  } else if (discoveryMode) {
    if (hintEl) {
      hintEl.textContent = 'Discovery mode active: market sets price from your ANET/TOKEN ratio (no forced peg).';
      hintEl.style.color = 'var(--accent)';
    }
  } else if (hintEl) {
    hintEl.textContent = 'Tip: keeping TOKEN AMOUNT equal to ANET AMOUNT starts the pool at a 1:1 ratio. The market sets the price from there — no fixed or redeemable USD value.';
    hintEl.style.color = 'var(--muted-2)';
  }

  updateCreatePoolDepthPreview();
}

function estimateImpactBps({ reserveIn, reserveOut, amountIn }) {
  if (reserveIn <= 0 || reserveOut <= 0 || amountIn <= 0) return 0;
  const midPrice = reserveOut / reserveIn;
  const out = reserveOut - (reserveIn * reserveOut) / (reserveIn + amountIn);
  const execPrice = out / amountIn;
  const impact = Math.max(0, (1 - (execPrice / midPrice)) * 10000);
  return impact;
}

function updateCreatePoolDepthPreview() {
  const symEl = document.getElementById('create-token-sym');
  const anetEl = document.getElementById('create-anet-amount');
  const tokEl = document.getElementById('create-token-amount');
  const badgeEl = document.getElementById('create-depth-badge');
  const summaryEl = document.getElementById('create-depth-summary');
  const gridEl = document.getElementById('create-depth-grid');
  if (!symEl || !anetEl || !tokEl || !badgeEl || !summaryEl || !gridEl) return;

  const sym = (symEl.value || '').trim().toUpperCase();
  const anetAmt = parseFloat(anetEl.value || '0');
  const tokAmt = parseFloat(tokEl.value || '0');

  if (!sym || isNaN(anetAmt) || isNaN(tokAmt) || anetAmt <= 0 || tokAmt <= 0) {
    badgeEl.className = 'pill';
    badgeEl.textContent = 'Set amounts';
    summaryEl.style.color = 'var(--muted)';
    summaryEl.textContent = 'Enter ANET + token amounts to preview initial depth and trade impact.';
    gridEl.innerHTML = '';
    return;
  }

  const stableMode = isStableSymbol(sym);
  const tvlUsd = stableMode ? (anetAmt + tokAmt) : (2 * anetAmt);
  const imbalance = Math.abs(tokAmt - anetAmt) / Math.max(anetAmt, 0.0000001);

  let tier = 'Bootstrap';
  let color = 'var(--warn)';
  if (tvlUsd >= 5000) { tier = 'Deep'; color = 'var(--accent-2)'; }
  else if (tvlUsd >= 1000) { tier = 'Healthy'; color = 'var(--accent)'; }
  else if (tvlUsd >= 100) { tier = 'Thin'; color = 'var(--warn)'; }

  badgeEl.className = 'pill';
  badgeEl.textContent = `${tier} Depth`;
  badgeEl.style.color = color;
  badgeEl.style.borderColor = color;

  const pegHint = stableMode
    ? `${fmt(1, 2)} ANET = ${fmt(tokAmt / anetAmt, 4)} ${sym}`
    : `${fmt(1, 2)} ANET = ${fmt(tokAmt / anetAmt, 4)} ${sym} (non-stable pair)`;

  if (stableMode && imbalance > 0.02) {
    summaryEl.style.color = 'var(--warn)';
    summaryEl.textContent = `Pool starts off-peg: ${pegHint}. For a $1 launch target, keep ANET and ${sym} equal.`;
  } else if (tvlUsd < 100) {
    summaryEl.style.color = 'var(--warn)';
    summaryEl.textContent = `Very low depth (~$${fmt(tvlUsd, 2)}). Large slippage expected. Use for testing/bootstrap only.`;
  } else {
    summaryEl.style.color = 'var(--muted)';
    summaryEl.textContent = `Estimated launch price: ${pegHint}. Approx pool depth: ~$${fmt(tvlUsd, 2)}.`;
  }

  // Slippage estimates for selling ANET into this pool at common trade sizes.
  const testSizes = stableMode ? [1, 5, 10] : [1, 3, 5];
  gridEl.innerHTML = testSizes.map(size => {
    const impactBps = estimateImpactBps({ reserveIn: anetAmt, reserveOut: tokAmt, amountIn: size });
    const impactPct = impactBps / 100;
    const warn = impactPct > 10;
    const medium = impactPct > 3 && impactPct <= 10;
    const impactColor = warn ? 'var(--error)' : (medium ? 'var(--warn)' : 'var(--accent-2)');
    return `
      <div style="padding:8px;border:1px solid var(--line);border-radius:var(--radius-sm);background:rgba(5,11,18,0.5);">
        <div style="color:var(--muted-2);margin-bottom:3px;">Sell ${size} ANET</div>
        <div style="font-weight:700;color:${impactColor};">~${fmt(impactPct, 2)}% impact</div>
      </div>
    `;
  }).join('');
}

function initCreatePoolHelpers() {
  const symEl  = document.getElementById('create-token-sym');
  const anetEl = document.getElementById('create-anet-amount');
  const tokEl  = document.getElementById('create-token-amount');
  const discoveryEl = document.getElementById('create-discovery-mode');
  if (!symEl || !anetEl || !tokEl) return;
  applyCreatePoolStartDefaults();
  symEl.addEventListener('input', syncCreatePoolPegDraft);
  anetEl.addEventListener('input', syncCreatePoolPegDraft);
  tokEl.addEventListener('input', updateCreatePoolDepthPreview);
  if (discoveryEl) discoveryEl.addEventListener('change', syncCreatePoolPegDraft);
  syncCreatePoolPegDraft();
}

/* ── Bridge UI ──────────────────────────────── */
function updateBridgeWalletDisplay() {
  const evmEl  = document.getElementById('bridge-evm-addr');
  const anetEl = document.getElementById('bridge-anet-addr');
  if (evmEl) {
    evmEl.textContent = state.evmWallet.address ? shortAddr(state.evmWallet.address) : 'Not connected';
    evmEl.style.color = state.evmWallet.address ? 'var(--accent-2)' : 'var(--muted-2)';
  }
  if (anetEl) {
    anetEl.textContent = state.anetWallet.address ? shortAddr(state.anetWallet.address) : 'Not connected';
    anetEl.style.color = state.anetWallet.address ? 'var(--accent-2)' : 'var(--muted-2)';
  }
  // Auto-fill recipient input when ANET wallet connects (only if field is empty)
  const recipientEl = document.getElementById('bridge-anet-recipient');
  if (recipientEl && state.anetWallet.address && !recipientEl.value.trim()) {
    recipientEl.value = state.anetWallet.address;
  }
}

function setBridgeDirection(dir) {
  state.bridgeDirection = dir;
  document.querySelectorAll('.bridge-dir-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.dir === dir)
  );
  renderBridgeUI();
  buildBridgeTokenOptions(state.selectedBridgeChain);
}

function renderBridgeUI() {
  const fromLabel = document.getElementById('bridge-from-label');
  const toLabel   = document.getElementById('bridge-to-label');
  if (!fromLabel || !toLabel) return;
  if (state.bridgeDirection === 'evm_to_anet') {
    fromLabel.textContent = 'EVM Chain → Wrapped on ANET L1';
    toLabel.textContent   = 'Receive on ANET wallet';
  } else {
    fromLabel.textContent = 'ANET L1 Wrapped Token → EVM Chain';
    toLabel.textContent   = 'Receive on EVM wallet';
  }
}

function selectBridgeChain(chainId) {
  state.selectedBridgeChain = chainId;
  document.querySelectorAll('.chain-btn').forEach(b =>
    b.classList.toggle('active', parseInt(b.dataset.chain) === chainId)
  );
  buildBridgeTokenOptions(chainId);
  if (state.evmWallet.address) switchEvmChain(chainId);
}

/* Dynamically populate bridge token dropdown for a given chainId */
function buildBridgeTokenOptions(chainId) {
  const sel = document.getElementById('bridge-token');
  if (!sel) return;
  const tokens = CHAIN_TOKENS[chainId] || [];
  const chainName = EVM_CHAINS[chainId]?.name || 'EVM';
  sel.innerHTML = tokens.map(t => {
    const dirFrom = state.bridgeDirection === 'evm_to_anet';
    const label = dirFrom
      ? `${t.symbol} (${chainName}) → w${t.symbol} on ANET L1`
      : `w${t.symbol} on ANET L1 → ${t.symbol} (${chainName})`;
    return `<option value="${t.symbol}" data-addr="${t.addr || 'native'}">${label}</option>`;
  }).join('');
  if (!tokens.length) sel.innerHTML = '<option value="">No tokens found for this chain</option>';

  // Also update the bridge fee estimate display
  updateBridgeFeeEstimate(chainId);
}

function updateBridgeFeeEstimate(chainId) {
  const el = document.getElementById('bridge-fee-estimate');
  if (!el) return;
  const chain = EVM_CHAINS[chainId];
  if (!chain) return;
  const gasMap = { 1: '~$8–18', 56: '~$0.10–0.30', 137: '~$0.01–0.05',
    8453: '~$0.05–0.15', 42161: '~$0.20–0.60', 43114: '~$0.05–0.20',
    10: '~$0.05–0.15', 324: '~$0.10–0.30', 250: '~$0.01–0.05',
    25: '~$0.01–0.05', 59144: '~$0.05–0.20', 1101: '~$0.05–0.20' };
  el.textContent = gasMap[chainId] || '~$0.05–0.50';
}

/* Render the multi-chain availability table */
function renderMultiChainTab() {
  const tbody = document.getElementById('multichain-tbody');
  if (!tbody) return;

  const rows = Object.entries(EVM_CHAINS).map(([id, chain]) => {
    const cid = parseInt(id);
    const tokens = CHAIN_TOKENS[cid] || [];
    const stables = tokens.filter(t => ['USDC','USDT','DAI','BUSD'].includes(t.symbol));
    const stableStr = stables.map(t =>
      `<span class="pill" style="font-size:13px;padding:1px 6px;background:rgba(38,163,122,0.12);color:#26A17B;border-color:rgba(38,163,122,0.25);">${t.symbol}</span>`
    ).join(' ');
    const nativeToken = tokens.find(t => t.native);
    const gasMap = { 1: 'High', 56: 'Low', 137: 'Very Low', 8453: 'Low',
      42161: 'Low', 43114: 'Low', 10: 'Low', 324: 'Low', 250: 'Very Low',
      25: 'Very Low', 59144: 'Low', 1101: 'Very Low' };
    const gasClass = { High: 'danger', Low: 'info', 'Very Low': 'success' };
    const speedMap = { 1: '~15s', 56: '~3s', 137: '~2s', 8453: '~2s',
      42161: '~1s', 43114: '~2s', 10: '~2s', 324: '~5s', 250: '~1s',
      25: '~6s', 59144: '~3s', 1101: '~2s' };
    const gasLevel = gasMap[cid] || 'Low';
    // Published export order (whitepaper): BNB Chain first, then Ethereum, then Base / Arbitrum.
    const wanet = tokens.some(t => t.bridgePrimary)
      ? '<span class="pill live green">Live</span>'
      : [1, 8453, 42161].includes(cid)
        ? '<span class="pill amber">Planned</span>'
        : '<span class="pill">Not scheduled</span>';
    const gasColor = { High:'#ff5c7a', Low:'#1a73e8', 'Very Low':'#188038' }[gasLevel];
    const chainMeta = DEX_CHAIN_META[cid];
    const chainIconHtml = chainMeta?.icon
      ? `<img src="${chainMeta.icon}" width="18" height="18" alt="" style="border-radius:50%;flex-shrink:0;">`
      : `<div style="width:10px;height:10px;border-radius:50%;background:${chain.color};flex-shrink:0;"></div>`;
    return `<tr>
      <td>
        <div style="display:flex;align-items:center;gap:9px;">
          ${chainIconHtml}
          <span style="font-weight:700;font-size:13px;">${chain.name}</span>
        </div>
      </td>
      <td>
        <span class="pill dex-tok-chip">${dexTokenLogoHtml(nativeToken?.symbol || chain.symbol, { size: 14, chain: null })} ${nativeToken?.symbol || chain.symbol}</span>
        ${tokens.filter(t => !t.native).map(t =>
          `<span class="pill dex-tok-chip">${dexTokenLogoHtml(t.symbol, { size: 14, chain: null })} ${t.symbol}</span>`
        ).join(' ')}
      </td>
      <td>${stableStr || '<span style="color:var(--muted-2);font-size:13px;">—</span>'}</td>
      <td>${wanet}</td>
      <td style="color:${gasColor};font-size:13px;font-weight:600;">${gasLevel}</td>
      <td style="color:var(--muted);font-size:13px;">${speedMap[cid] || '~3s'}</td>
      <td>
        <button class="btn btn-ghost btn-sm" style="font-size:13px;padding:5px 10px;"
                data-click="openBridgeChain" data-arg="${cid}">
          Select →
        </button>
      </td>
    </tr>`;
  }).join('');

  tbody.innerHTML = rows;
}

/* ── Slippage ───────────────────────────────── */
function setSlippage(pct) {
  state.slippage = pct;
  document.querySelectorAll('.slip-btn').forEach(b =>
    b.classList.toggle('active', parseFloat(b.dataset.slip) === pct)
  );
}

/* ── Network status bar ─────────────────────── */
async function loadNetworkStats() {
  const el = document.getElementById('network-block');
  const supply = document.getElementById('network-supply');
  try {
    const data = await apiFetch('/stats/investor');
    if (el && data.latest_block_height != null) el.textContent = '#' + data.latest_block_height.toLocaleString();
    if (supply && data.activated_supply_anet) supply.textContent = fmt(parseFloat(data.activated_supply_anet), 0) + ' ANET';
    return;
  } catch (_) {}
  try {
    const sup = await apiFetch('/supply');
    if (el && sup.height != null) el.textContent = '#' + Number(sup.height).toLocaleString();
    if (supply && sup.outstanding_ants != null) supply.textContent = fmt(Number(sup.outstanding_ants) / ANTS_PER_ANET, 2) + ' ANET';
  } catch (_) {}
}

/* ── Network fee (fixed native fee, protocol amendment v4.9) ── */
async function refreshNetworkFee() {
  if (!window.AnetAuth) return;
  try { state.networkFee = await window.AnetAuth.networkFee(); } catch (_) {}
  renderNetworkFeeNotes();
}

function renderNetworkFeeNotes() {
  const text = networkFeeText();
  document.querySelectorAll('[data-network-fee-note]').forEach((el) => {
    el.textContent = text ? `${text} per signed action.` : '';
    el.style.display = text ? '' : 'none';
  });
}

/* ── EVM wallet event hooks ───────────────────── */
function initEvmEventListeners() {
  evmOn('accountsChanged', accts => {
    const next = (accts && accts[0]) || '';
    // After "Disconnect", ignore the wallet until the user connects again.
    if (next && evmUserDisconnected()) return;
    state.evmWallet.address = next;
    state.evmWallet.balance = null;
    refreshEvmBalance();
    updateEvmWalletUI();
  });
  evmOn('chainChanged', chainHex => {
    state.evmWallet.chainId = parseInt(chainHex, 16);
    refreshEvmBalance();
    updateEvmWalletUI();
  });
  // A wallet announced late, or another one chosen: refresh the picker and restore an approved session.
  if (window.AnetEvmWallets) {
    window.AnetEvmWallets.onChange(() => {
      const modal = document.getElementById('anet-wallet-modal');
      if (_anetWalletMode === 'evm-connect' && modal && modal.classList.contains('open')) renderAnetWalletModal();
      if (!state.evmWallet.address) restoreEvmSession();
    });
  }
}

// Restores an already-authorized wallet session without prompting.
async function restoreEvmSession() {
  const eth = evmProvider();
  if (!eth || evmUserDisconnected()) return;
  let address = '';
  try {
    const accts = await eth.request({ method: 'eth_accounts' });
    address = (accts && accts[0]) || '';
  } catch (_) {}
  if (!address) return;
  state.evmWallet.address = address;
  const chainHex = await eth.request({ method: 'eth_chainId' }).catch(() => '0x38');
  state.evmWallet.chainId = parseInt(chainHex, 16);
  await refreshEvmBalance();
  updateEvmWalletUI();
}

/* ── Native wallet bootstrap ────────────────── */
async function loadChainId() {
  try {
    const head = await apiFetch('/sync/head');
    if (head && head.chain_id) state.chainId = String(head.chain_id);
  } catch (_) { /* keep ANET_L1_CHAIN_ID default */ }
}

function initNativeWallet() {
  if (!window.AnetWallet) {
    console.warn('[dex] AnetWallet unavailable — saved browser wallets cannot be unlocked.');
    return;
  }
  updateAnetWalletUI();
  // Keep the UI in sync when a saved browser wallet auto-locks or unlocks.
  window.AnetWallet.onLock(() => {
    if (state.anetWallet.viaAuth || state.anetWallet.viaExtension) return;
    state.anetWallet = { address: '', sessionToken: '', balance: null, assets: {}, account: null, viaExtension: false, viaAuth: false };
    updateAnetWalletUI();
  });
  window.AnetWallet.onUnlock((addr) => {
    state.anetWallet.address = addr;
    state.anetWallet.sessionToken = 'native';
    state.anetWallet.assets = {};
    state.anetWallet.viaExtension = false;
    state.anetWallet.viaAuth = false;
    updateAnetWalletUI();
  });
  // Count user interaction as activity for the inactivity auto-lock timer.
  ['click', 'keydown', 'touchstart'].forEach((evt) =>
    window.addEventListener(evt, () => window.AnetWallet.touch(), { passive: true })
  );
}

/* ── UI events ──────────────────────────────── */
/* The page CSP allows no inline event handlers (script-src 'self'). Markup names its click handler in
   data-click (argument in data-arg or other data-*) and one delegated listener runs it; only the names
   below can run. It listens on the capture phase so a handler runs before listeners other modules bind
   to the same element, as an inline onclick did. */
const CLICK_ACTIONS = {
  openAnetWalletModal: () => openAnetWalletModal(),
  closeAnetWalletModal: () => closeAnetWalletModal(),
  connectAnetExtension: () => connectAnetExtension(),
  connectEvmWallet: () => connectEvmWallet(),
  connectEvmWith: (el) => connectEvmWith(el.dataset.arg),
  disconnectEvmWallet: () => disconnectEvmWallet(),
  openWalletApp: (el) => openWalletApp(el.dataset.arg),
  openAppFromModal: () => { closeAnetWalletModal(); openWalletApp('connect'); },
  connectExtensionFromModal: () => { closeAnetWalletModal(); connectAnetExtension(); },
  continueWithAnetwork: () => continueWithAnetwork(),
  signOutAnetAuth: () => signOutAnetAuth(),
  verifyAnetAuthWallet: () => verifyAnetAuthWallet(),
  useExtensionForAuthWallet: () => useExtensionForAuthWallet(),
  switchAnetWalletMode: (el) => switchAnetWalletMode(el.dataset.arg),
  lockAnetWallet: () => lockAnetWallet(),
  revealAnetPrivateKey: () => revealAnetPrivateKey(),
  submitAnetUnlock: () => submitAnetUnlock(),
  forgetAnetWallet: () => forgetAnetWallet(),
  disconnectAnetWallet: () => disconnectAnetWallet(),
  useCustomRpc: () => setCustomRpc(document.getElementById('anet-rpc-input').value),
  resetCustomRpc: () => setCustomRpc(''),
  setTab: (el) => setTab(el.dataset.arg),
  toggleSlippageSettings: () => document.getElementById('slippage-settings').classList.toggle('show'),
  setSlippage: (el) => setSlippage(Number(el.dataset.arg)),
  openTokenDropdown: (el) => openTokenDropdown(el.dataset.arg),
  closeTokenDropdown: () => closeTokenDropdown(),
  selectToken: (el) => selectToken(el.dataset.side, el.dataset.sym),
  setSwapMax: () => setSwapMax(),
  swapDirection: () => swapDirection(),
  doSwap: () => doSwap(),
  copySwapReceiptJson: () => copySwapReceiptJson(),
  downloadSwapReceiptJson: () => downloadSwapReceiptJson(),
  refreshPools: () => refreshPools(),
  refreshMarkets: () => { refreshPools(); refreshMarketActivity(); },
  selectPool: (el) => selectPool(el.dataset.arg),
  tradePool: (el) => { setTab('swap'); selectPool(el.dataset.arg); },
  setDexChartTimeframe: (el) => setDexChartTimeframe(el.dataset.arg),
  refreshAnrc20Tokens: () => refreshAnrc20Tokens(),
  openTokenMarket: (el) => openTokenMarket(el.dataset.arg),
  openTokenPool: (el) => openTokenPool(el.dataset.arg),
  setL1MarketPair: (el) => setL1MarketPair(el.dataset.arg),
  openL1MarketSeedOneClick: () => openL1MarketSeedOneClick(),
  openL1MarketWrap: () => openL1MarketWrap(),
  openL1MarketCreate: () => openL1MarketCreate(),
  doAddLiquidity: () => doAddLiquidity(),
  quickCreateStablePool: (el) => quickCreateStablePool(el.dataset.arg),
  useAvailableAnetForCreatePool: () => useAvailableAnetForCreatePool(),
  doCreatePool: () => doCreatePool(),
  openBridgeChain: (el) => { setTab('bridge'); selectBridgeChain(Number(el.dataset.arg)); },
  refreshPortfolio: () => refreshPortfolio(),
  loadMorePortfolioHistory: () => loadMorePortfolioHistory(),
  setCashoutMax: () => setCashoutMax(),
  doCashout: () => doCashout(),
};

document.addEventListener('click', (event) => {
  const el = event.target && event.target.closest ? event.target.closest('[data-click]') : null;
  if (!el || el.disabled || !Object.prototype.hasOwnProperty.call(CLICK_ACTIONS, el.dataset.click)) return;
  if (el.tagName === 'A') event.preventDefault();
  CLICK_ACTIONS[el.dataset.click](el);
}, true);

// Input, change, submit and key handlers of the static markup.
function onElement(selector, type, handler) {
  const el = document.querySelector(selector);
  if (el) el.addEventListener(type, handler);
}
onElement('#from-amount', 'input', () => onAmountChange());
onElement('#co-anet-in', 'input', () => getCashoutQuote());
onElement('#co-stable-token', 'change', () => getCashoutQuote());
onElement('#market-search', 'input', () => renderMarketsTable());
onElement('#market-pair-select', 'change', (event) => {
  state.marketPair = event.target.value;
  renderMarketsTable();
  refreshSelectedMarketViews();
});
onElement('#create-discovery-mode', 'change', () => syncCreatePoolPegDraft());
onElement('#token-create-form', 'submit', (event) => submitCreateToken(event));
onElement('#token-mint-form', 'submit', (event) => submitMintToken(event));
onElement('#token-transfer-form', 'submit', (event) => submitTransferToken(event));
onElement('#token-dropdown .token-search input', 'input', (event) => renderTokenDropdownItems(activeDropdown, event.target.value));
onElement('#anet-wallet-modal-body', 'keydown', (event) => {
  if (event.key === 'Enter' && event.target.id === 'anet-unlock-password') submitAnetUnlock();
});

/* ── Init ───────────────────────────────────── */
async function init() {
  if (USING_CUSTOM_NODE) showCustomNodeBanner();
  applyInvestorViewMode();
  initAppWalletEventHooks();
  initNativeWallet();
  setupAnetExtension();
  loadChainId();
  refreshNetworkFee();
  initAnetAuth().then((justSignedIn) => { if (!justSignedIn) maybeShowLegacyVaultNotice(); });
  if (!evmUserDisconnected()) hydrateEvmWalletFromAppConnection();

  // Restore an already-connected wallet session (unless the user disconnected).
  await restoreEvmSession();
  initEvmEventListeners();

  // Load token metadata before pool rendering so reserves use the right decimals.
  await loadTokenMetadata();

  // Load pools
  await refreshPools();
  await loadNetworkStats();

  // Set defaults
  if (!state.toToken && state.pools.length > 0) {
    state.toToken = state.pools[0].token_symbol;
  } else if (!state.toToken) {
    state.toToken = 'WBNB';
  }
  renderSwapTokenSelectors();
  renderBridgeUI();
  buildBridgeTokenOptions(state.selectedBridgeChain);
  initCreatePoolHelpers();
  refreshSelectedMarketViews();
  refreshMarketActivity();

  // DEX Chart event listeners
  const chartContainer = document.getElementById('dex-chart-container');
  if (chartContainer) {
    chartContainer.addEventListener('wheel', onDexChartWheel, { passive: false });
    chartContainer.addEventListener('mousedown', onDexChartDragStart);
  }
  window.addEventListener('mousemove', onDexChartDragMove);
  window.addEventListener('mouseup', onDexChartDragEnd);

  // Auto-refresh
  setInterval(refreshPools, 30_000);
  setInterval(loadNetworkStats, 15_000);
  setInterval(refreshMarketActivity, 12_000);
  setInterval(refreshNetworkFee, 60_000);
}

document.addEventListener('DOMContentLoaded', init);
