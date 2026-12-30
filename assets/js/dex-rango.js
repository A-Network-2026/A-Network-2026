/**
 * dex-rango.js — the DEX "Cross-chain" tab: swaps between about 70 blockchains through Rango Exchange
 * (https://docs.rango.exchange), shown as Rango's own widget page in a sandboxed frame. No Rango code runs on
 * a-network.net: the frame is another origin and receives its configuration in its URL, exactly as Rango's
 * iframe loader would pass it. A Network's interface fee (0.875%, the same as Trade) is charged by Rango as
 * an affiliate fee and paid on the source chain to A Network's company revenue treasury; Rango adds its own 0.15%.
 * The tab stays hidden until a production API key and affiliate code are set in RANGO below.
 * Pure helpers are exported as window.AnetRango (tests/frontend/dex-rango.test.mjs).
 */
(function (global) {
  'use strict';

  const RANGO = {
    apiKey: '', // production key from Rango (Discord ticket; CORS for a-network.net)
    affiliateRef: '', // affiliate code created with the company revenue treasury (TREASURY) at app.rango.exchange/affiliate
    walletConnectProjectId: '', // optional: enables WalletConnect wallets inside the widget
  };
  const FEE_PERCENT = 0.875;
  const TREASURY = '0x4F7219FB43289DFB58CEe363DED15CeD19670A91'; // A Network company revenue treasury (an EOA on every EVM chain)
  const WIDGET = 'https://widget.rango.exchange/';
  // EVM chains where Rango settles affiliate fees instantly (docs: technical/monetization).
  const EVM_CHAINS = [
    'ETH', 'BSC', 'POLYGON', 'ARBITRUM', 'OPTIMISM', 'BASE', 'AVAX_CCHAIN', 'LINEA', 'ZKSYNC', 'SCROLL', 'BLAST',
    'CRONOS', 'CELO', 'MOONBEAM', 'MOONRIVER', 'METIS', 'MODE', 'SONIC', 'BERACHAIN', 'TAIKO', 'ZORA', 'POLYGONZK',
    'AURORA', 'BOBA', 'BOBA_BNB', 'OKC', 'XLAYER', 'HECO', 'IOTA', 'SHIMMER',
  ];

  function configured(r) {
    const c = r || RANGO;
    return Boolean(String(c.apiKey || '').trim() && String(c.affiliateRef || '').trim());
  }

  // The widget configuration (docs: widget-integration/customization and monetization).
  function widgetConfig(r) {
    const c = r || RANGO;
    const config = {
      apiKey: String(c.apiKey).trim(),
      title: 'Cross-chain swap',
      affiliate: {
        ref: String(c.affiliateRef).trim(),
        percent: FEE_PERCENT,
        wallets: EVM_CHAINS.reduce((out, chain) => { out[chain] = TREASURY; return out; }, {}),
      },
      // wANET is on BNB Chain; until Rango lists it, users import it by its contract address.
      to: { blockchain: 'BSC' },
      features: { customTokens: 'visible', theme: 'hidden' },
      theme: {
        mode: 'light',
        singleTheme: true,
        borderRadius: 18,
        secondaryBorderRadius: 14,
        colors: { light: { primary: '#2f6bff', background: '#ffffff' } },
      },
    };
    if (String(c.walletConnectProjectId || '').trim()) config.walletConnectProjectId = String(c.walletConnectProjectId).trim();
    return config;
  }

  // Rango's iframe loader writes strings that start with '#' (colours) as '$'; the widget turns them back.
  function widgetUrl(config) {
    const json = JSON.stringify(config, (key, value) => (typeof value === 'string' && value[0] === '#' ? '$' + value.slice(1) : value));
    return WIDGET + '?config=' + encodeURIComponent(json);
  }

  global.AnetRango = { FEE_PERCENT, TREASURY, EVM_CHAINS, configured, widgetConfig, widgetUrl };

  const document = global.document;
  if (!document || !document.getElementById('rango-mount') || !configured()) return;

  const url = widgetUrl(widgetConfig());
  const tab = document.querySelector('.dex-tabs [data-tab="crosschain"]');
  const open = document.getElementById('rango-open');
  if (tab) tab.hidden = false;
  if (open) {
    open.href = url;
    open.hidden = false;
  }

  // The frame loads only when the tab is first opened.
  function mount() {
    const box = document.getElementById('rango-mount');
    if (!box || box.querySelector('iframe')) return;
    const frame = document.createElement('iframe');
    frame.src = url;
    frame.title = 'Cross-chain swap by Rango Exchange';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms');
    frame.setAttribute('allow', 'clipboard-write');
    frame.referrerPolicy = 'strict-origin';
    box.textContent = '';
    box.appendChild(frame);
  }
  if (tab) tab.addEventListener('click', mount);
  if (document.getElementById('tab-crosschain') && document.getElementById('tab-crosschain').classList.contains('active')) mount();
})(typeof window !== 'undefined' ? window : globalThis);
