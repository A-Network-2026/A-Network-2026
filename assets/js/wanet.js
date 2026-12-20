/*
 * wANET page (a-network.net/wanet/): the live price of the PancakeSwap ANET/WBNB pool (DexScreener), the
 * live supply read from BNB Chain, whether the L1 export is open, copy and add-to-wallet. Everything is read
 * in the visitor's browser; without JavaScript the page keeps its static facts.
 */
(function (root) {
  'use strict';
  const TOKEN = '0x791055A7d52AA392eaE8De04250497f33807E46A';
  const VAULT = '0x31438362a7667ce5559500023D025c7c14168B49';
  const PAIR = '0xB90071e377A31A6EA2cFDeBE19a4d5226c420b6B';
  const L1 = 'https://explorer.a-network.net';
  const LOGO = 'https://a-network.net/assets/img/tokens/anet-256.png';
  const MAX_SUPPLY = 21000000n;
  const WEI = 10n ** 18n;
  const BSC = {
    chainId: '0x38',
    chainName: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc-dataseed.bnbchain.org'],
    blockExplorerUrls: ['https://bscscan.com'],
  };

  /** $10.24 · $24,853 (digits 0) · $0.001235 (four significant digits below $1). */
  function fmtUsd(n, digits = 2) {
    if (!Number.isFinite(n) || n < 0) return '—';
    if (n >= 1 || n === 0 || digits === 0) {
      return '$' + n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    return '$' + n.toLocaleString('en-US', { maximumSignificantDigits: 4 });
  }

  function fmtPct(n) {
    if (!Number.isFinite(n)) return '—';
    return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}%`;
  }

  /** The pool's figures from a DexScreener pairs answer, or null unless it is exactly our pool and token. */
  function pairStats(json) {
    const pairs = json && (Array.isArray(json.pairs) ? json.pairs : json.pair ? [json.pair] : []);
    const p = (pairs || []).find((x) => x && String(x.pairAddress || '').toLowerCase() === PAIR.toLowerCase());
    if (!p || String((p.baseToken && p.baseToken.address) || '').toLowerCase() !== TOKEN.toLowerCase()) return null;
    const priceUsd = Number(p.priceUsd);
    if (!(priceUsd > 0)) return null;
    return {
      priceUsd,
      priceBnb: Number(p.priceNative) > 0 ? Number(p.priceNative) : null,
      change24h: p.priceChange ? Number(p.priceChange.h24) : NaN,
      liquidityUsd: Number(p.liquidity && p.liquidity.usd) || 0,
      volume24hUsd: Number(p.volume && p.volume.h24) || 0,
    };
  }

  /** Whole ANET from the token's totalSupply() and the vault's balanceOf() answers (hex wei). */
  function supply(totalHex, vaultHex) {
    let total;
    let vault;
    try {
      total = BigInt(totalHex);
      vault = BigInt(vaultHex);
    } catch {
      return null;
    }
    if (total <= 0n || vault < 0n || vault > total) return null;
    const anet = (wei) => Number((wei + WEI / 2n) / WEI);
    return {
      total: anet(total),
      vault: anet(vault),
      outside: anet(total - vault),
      withinCap: total <= MAX_SUPPLY * WEI,
    };
  }

  /** The L1 answers 404 "…disabled on this node" while ANET_BRIDGE_BURN_ENABLED is off. */
  function exportState(status, body) {
    if (status === 200) return 'open';
    if (status === 404 && /disabled/i.test(String(body || ''))) return 'closed';
    return 'unknown';
  }

  root.AnetWanet = { TOKEN, VAULT, PAIR, fmtUsd, fmtPct, pairStats, supply, exportState };

  const doc = root.document;
  if (!doc || !doc.getElementById('w-price')) return;
  const $ = (id) => doc.getElementById(id);
  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  const whole = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  const time = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  function loadPrice() {
    fetch(`https://api.dexscreener.com/latest/dex/pairs/bsc/${PAIR}`, { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const s = pairStats(json);
        if (!s) throw new Error('no pool');
        set('w-price', fmtUsd(s.priceUsd));
        const change = $('w-change');
        if (change && Number.isFinite(s.change24h)) {
          change.textContent = `${fmtPct(s.change24h)} in 24 h`;
          change.className = `hint fund-center ${s.change24h < 0 ? 'fund-bad' : 'fund-good'}`;
        }
        set('w-bnb', s.priceBnb ? s.priceBnb.toLocaleString('en-US', { maximumSignificantDigits: 4 }) : '—');
        set('w-liq', fmtUsd(s.liquidityUsd, 0));
        set('w-vol', fmtUsd(s.volume24hUsd, 0));
        set('w-price-src', `PancakeSwap ANET/WBNB · ${time()}`);
      })
      .catch(() => {
        set('w-change', '');
        set('w-price-src', 'Price unavailable right now');
      });
  }

  function loadSupply() {
    const rpc = root.AnetRpc;
    if (!rpc) return;
    const balanceOf = '0x70a08231' + VAULT.slice(2).toLowerCase().padStart(64, '0');
    Promise.all([
      rpc.call(56, 'eth_call', [{ to: TOKEN, data: '0x18160ddd' }, 'latest']),
      rpc.call(56, 'eth_call', [{ to: TOKEN, data: balanceOf }, 'latest']),
    ])
      .then(([total, vault]) => {
        const s = supply(total, vault);
        if (!s) throw new Error('bad supply');
        set('w-total', whole(s.total));
        set('w-vault', whole(s.vault));
        set('w-outside', whole(s.outside));
        set('w-supply-src', s.withinCap ? `Read from BNB Chain · ${time()}` : 'Total supply above 21,000,000: check BscScan');
      })
      .catch(() => set('w-supply-src', 'Live supply unavailable right now'));
  }

  function loadExport() {
    fetch(`${L1}/bridge/burns?limit=1`, { headers: { Accept: 'application/json' } })
      .then(async (r) => exportState(r.status, await r.text()))
      .catch(() => 'unknown')
      .then((state) => {
        const el = $('w-export');
        if (!el) return;
        el.textContent = { open: 'open', closed: 'not open yet', unknown: 'status unavailable' }[state];
        el.className = state === 'open' ? 'fund-good' : state === 'closed' ? 'fund-warn' : '';
      });
  }

  $('w-copy').addEventListener('click', () => {
    const btn = $('w-copy');
    const done = (label) => { btn.textContent = label; setTimeout(() => { btn.textContent = 'Copy'; }, 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(TOKEN).then(() => done('Copied'), () => done('Copy failed'));
    else done('Copy failed');
  });

  $('w-add').addEventListener('click', async () => {
    const eth = (root.AnetEvmWallets && root.AnetEvmWallets.provider()) || root.ethereum;
    if (eth && eth.isAnetCoreWallet) {
      set('w-add-note', 'ANET Core Wallet shows wANET on BNB Smart Chain by itself.');
      return;
    }
    if (!eth || typeof eth.request !== 'function') {
      set('w-add-note', "Open this page in your wallet app's browser, or import the contract on BNB Smart Chain.");
      return;
    }
    try {
      try {
        await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: BSC.chainId }] });
      } catch (e) {
        if (!e || e.code !== 4902) throw e;
        await eth.request({ method: 'wallet_addEthereumChain', params: [BSC] });
      }
      const added = await eth.request({
        method: 'wallet_watchAsset',
        params: { type: 'ERC20', options: { address: TOKEN, symbol: 'ANET', decimals: 18, image: LOGO } },
      });
      set('w-add-note', added ? 'Added to your wallet.' : 'Not added.');
    } catch (e) {
      set('w-add-note', e && e.code === 4001 ? 'Cancelled.' : 'Your wallet could not add it: import the contract instead.');
    }
  });

  loadPrice();
  loadSupply();
  loadExport();
  setInterval(loadPrice, 60000);
})(typeof window !== 'undefined' ? window : globalThis);
