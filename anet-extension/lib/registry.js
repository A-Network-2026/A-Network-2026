/**
 * ANET Core Wallet — the registry of networks and verified assets (Wallet Design System, rmp-site/engineering
 * ASSET_ICON_REGISTRY.md and NETWORK_GAS_REGISTRY.md):
 *  - GAS: each network's fee currency, its decimals and how that network charges fees; `wallet` says whether this
 *    wallet sends on it. Sending an asset never changes which currency pays the fee.
 *  - logo(): an official logo only for an asset recognized by network and contract (or as a network's own coin), never
 *    by its symbol: an imported or ANRC-20 token shows its initials, whatever it calls itself. Logos are local files;
 *    no remote or token-supplied icon is ever loaded.
 *  - BRIDGED: A Network's bridged assets (aUSDT, …): the official logo of the asset that backs each, with A Network's
 *    own badge, and its origin; each stays `planned` until its bridge is live.
 *  - gasCheck() / gasHelp(): whether a balance covers a fee, and how to get that fee currency.
 * Pure: no network access. Loaded after lib/evm-core.js (its CHAINS: every EVM network the wallet has and the
 * official tokens it lists).
 */
(function (root) {
  'use strict';

  const E = () => root.AnetEvmCore;

  // How fees are charged, per kind of network.
  const EVM_GAS = 'gas × gas price (EIP-1559 base fee + tip)';
  const L2_GAS = 'gas × gas price on the rollup, plus a fee for posting its data to Ethereum';
  // Fee currencies (symbol, smallest-unit decimals). The directive's networks the wallet does not send on are listed
  // so that every fee is named right; `wallet: false` keeps them out of the wallet.
  const GAS = Object.freeze({
    anet: { name: 'A Network Mainnet', symbol: 'ANET', unit: 'ANTS', decimals: 8, mechanism: 'a fixed network fee per transaction (25,000 ANTS = 0.00025 ANET)', wallet: true },
    'anet-test': { name: 'A Network Testnet', symbol: 'ANET', unit: 'ANTS', decimals: 8, mechanism: 'a fixed network fee per transaction, in test ANET', wallet: true, test: true },
    1: { symbol: 'ETH', unit: 'wei', decimals: 18, mechanism: EVM_GAS },
    56: { symbol: 'BNB', unit: 'wei', decimals: 18, mechanism: 'gas × gas price' },
    8453: { symbol: 'ETH', unit: 'wei', decimals: 18, mechanism: L2_GAS },
    42161: { symbol: 'ETH', unit: 'wei', decimals: 18, mechanism: L2_GAS },
    10: { symbol: 'ETH', unit: 'wei', decimals: 18, mechanism: L2_GAS },
    59144: { symbol: 'ETH', unit: 'wei', decimals: 18, mechanism: L2_GAS },
    324: { symbol: 'ETH', unit: 'wei', decimals: 18, mechanism: L2_GAS },
    137: { symbol: 'POL', unit: 'wei', decimals: 18, mechanism: EVM_GAS },
    43114: { symbol: 'AVAX', unit: 'wei', decimals: 18, mechanism: EVM_GAS },
    143: { symbol: 'MON', unit: 'wei', decimals: 18, mechanism: EVM_GAS },
    1329: { symbol: 'SEI', unit: 'wei', decimals: 18, mechanism: EVM_GAS },
    bitcoin: { name: 'Bitcoin', symbol: 'BTC', unit: 'satoshi', decimals: 8, mechanism: 'a fee rate (satoshis per virtual byte) × the transaction size', wallet: false },
    solana: { name: 'Solana', symbol: 'SOL', unit: 'lamport', decimals: 9, mechanism: '5,000 lamports per signature, plus an optional priority fee', wallet: false },
    tron: { name: 'TRON', symbol: 'TRX', unit: 'sun', decimals: 6, mechanism: 'Energy (contracts) and Bandwidth (size), obtained by staking TRX or paid by burning TRX', wallet: false },
    ton: { name: 'TON', symbol: 'TON', unit: 'nanoton', decimals: 9, mechanism: 'computation (gas), storage and forwarding fees', wallet: false },
    xrpl: { name: 'XRP Ledger', symbol: 'XRP', unit: 'drop', decimals: 6, mechanism: 'a transaction cost that is destroyed (10 drops minimum, more under load)', wallet: false },
    cardano: { name: 'Cardano', symbol: 'ADA', unit: 'lovelace', decimals: 6, mechanism: 'a minimum fee of a fixed amount plus an amount per byte', wallet: false },
    sui: { name: 'Sui', symbol: 'SUI', unit: 'MIST', decimals: 9, mechanism: 'computation gas × reference gas price, plus storage (partly refunded)', wallet: false },
    aptos: { name: 'Aptos', symbol: 'APT', unit: 'octa', decimals: 8, mechanism: 'gas units × gas unit price', wallet: false },
    polkadot: { name: 'Polkadot Relay Chain', symbol: 'DOT', unit: 'planck', decimals: 10, mechanism: 'a weight- and length-based fee, plus an optional tip', wallet: false },
    cosmoshub: { name: 'Cosmos Hub', symbol: 'ATOM', unit: 'uatom', decimals: 6, mechanism: 'gas × gas price', wallet: false },
  });

  /** The fee currency of network `net` ('anet', 'anet-test', an EVM chain id, or a key of GAS); null if unknown. */
  function gasOf(net) {
    const key = String(net);
    const chain = E() && E().CHAINS[Number(key)];
    if (chain) {
      const base = GAS[key] || { unit: 'wei', decimals: 18, mechanism: chain.eip1559 ? EVM_GAS : 'gas × gas price' };
      return { ...base, name: chain.name, symbol: chain.symbol, wallet: true, test: !!chain.testnet };
    }
    return GAS[key] ? { wallet: true, test: false, ...GAS[key] } : null;
  }

  // Official logos, local files (see LICENSE-web3icons.txt and ASSET_ICON_REGISTRY.md), by the asset they belong to.
  const COIN_LOGO = Object.freeze({
    ANET: 'icons/icon-128.png', BNB: 'icons/tokens/bnb.png', ETH: 'icons/tokens/eth.png', POL: 'icons/tokens/pol.svg',
    AVAX: 'icons/tokens/avax.svg', SEI: 'icons/tokens/sei.svg', MON: 'icons/chain-143.svg', BTC: 'icons/tokens/btc.svg',
    SOL: 'icons/tokens/sol.svg',
  });
  const TOKEN_LOGO = Object.freeze({ USDT: 'icons/tokens/usdt.png', USDC: 'icons/tokens/usdc.png', WANET: 'icons/icon-128.png' });
  const coinLogo = (symbol) => COIN_LOGO[String(symbol || '').replace(/^t(?=[A-Z]{3})/, '').toUpperCase()] || '';

  /**
   * The official token a wallet asset is, or null: { l1, native, chainId, address } → the network's coin, or a token
   * the wallet itself lists on that network (the same contract). An imported token or an ANRC-20 token is not one.
   */
  function officialOf(asset) {
    const a = asset || {};
    if (a.l1) return a.native ? { symbol: 'ANET', logo: COIN_LOGO.ANET } : null;
    const chain = E() && E().CHAINS[Number(a.chainId)];
    if (!chain) return null;
    if (a.native || a.address == null || a.address === 'native') return { symbol: chain.symbol, logo: coinLogo(chain.symbol) };
    const t = chain.tokens.find((x) => x.address.toLowerCase() === String(a.address).toLowerCase());
    return t ? { symbol: t.symbol, logo: TOKEN_LOGO[t.symbol.toUpperCase()] || '' } : null;
  }
  const logo = (asset) => { const o = officialOf(asset); return (o && o.logo) || ''; };

  // A Network's bridged ANRC-20 assets, each shown with the official logo of the asset that backs it (`logo`), A Network's
  // badge (`badge`, as on every Layer 1 token) and its full name with its origin: never by symbol or logo alone. None is
  // live: `planned` until its bridge passes the testnet, the security review and the owner's approval
  // (rmp-site/engineering/UNIVERSAL_BRIDGE_MASTER_PLAN.md).
  const ANET_BADGE = 'icons/icon-32.png';
  const bridged = (symbol, asset, net, netName, contract, logo) => ({
    symbol, name: `${asset} bridged from ${netName}`, origin: { net, asset, contract }, logo, badge: ANET_BADGE, status: 'planned',
  });
  const BRIDGED = Object.freeze([
    bridged('aUSDT', 'USDT', 56, 'BNB Smart Chain', '0x55d398326f99059fF775485246999027B3197955', TOKEN_LOGO.USDT),
    bridged('aUSDC', 'USDC', 56, 'BNB Smart Chain', '0x8AC76a51cc950d9822d68b83fE1Ad97B32Cd580d', TOKEN_LOGO.USDC),
    bridged('aBNB', 'BNB', 56, 'BNB Smart Chain', null, COIN_LOGO.BNB),
    bridged('aETH', 'ETH', 1, 'Ethereum', null, COIN_LOGO.ETH),
    bridged('aBTC', 'BTC', 'bitcoin', 'Bitcoin', null, COIN_LOGO.BTC),
    bridged('aSOL', 'SOL', 'solana', 'Solana', null, COIN_LOGO.SOL),
  ]);

  /** Whether `balance` of the fee currency covers `fee`, plus `value` when the value is paid in that same currency. */
  function gasCheck({ balance, fee, value = 0n }) {
    const need = BigInt(fee) + BigInt(value);
    const have = BigInt(balance);
    return { enough: have >= need, need, short: have >= need ? 0n : need - have };
  }

  /** How to get the fee currency of network `net`, in a sentence. */
  function gasHelp(net) {
    const g = gasOf(net);
    if (!g) return '';
    const key = String(net);
    if (key === 'anet') return 'ANET pays every fee on A Network, in every asset you send. Spendable ANET comes from unlocked mining or from another wallet.';
    if (key === 'anet-test') return 'Test ANET pays the fees on the testnet: P2P, Testnet, Get test tokens (once a year per wallet).';
    if (key === '97') return 'tBNB pays the fees on BNB Smart Chain Testnet: P2P, Testnet, Get test tokens (a little tBNB, once a day).';
    if (g.test) return `${g.symbol} pays the fees on ${g.name}. Test coins come from that network's public faucets and have no value.`;
    return `${g.symbol} pays the network fees on ${g.name}, whatever asset you send. Receive ${g.symbol} on ${g.name} from another wallet or an exchange.`;
  }

  root.AnetRegistry = { GAS, BRIDGED, gasOf, officialOf, logo, coinLogo, gasCheck, gasHelp };
})(typeof window !== 'undefined' ? window : globalThis);
