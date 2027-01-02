/**
 * ANET Core Wallet: the EVM rules shared by the service worker, the approval window and the popup.
 * No keys here. The EVM networks with fixed RPC lists, the methods a site may use, request checks and the
 * decoding shown before anything is signed. Runs in the worker (importScripts), in extension pages and in
 * node:test; it needs only fetch and BigInt.
 */
(function (root) {
  'use strict';

  // Every network reads and sends through A Network's RPC relay first (it holds the RPC provider's key), then
  // through public endpoints, in this order. Tokens: the official USDC (Circle) and USDT (Tether) contracts.
  const RELAY = 'https://rpc.a-network.net/rpc/';
  const USDC = (address, decimals = 6) => ({ symbol: 'USDC', address, decimals });
  const USDT = (address, decimals = 6) => ({ symbol: 'USDT', address, decimals });
  const chain = (id, name, symbol, explorer, explorerName, eip1559, rpcs, tokens = [], testnet = false) =>
    ({ id, hex: '0x' + id.toString(16), name, symbol, explorer, explorerName, eip1559, rpcs: [RELAY + id, ...rpcs], tokens, testnet });

  // In the network switcher's order: the networks, then the test networks.
  const CHAIN_LIST = [
    chain(56, 'BNB Smart Chain', 'BNB', 'https://bscscan.com', 'BscScan', false,
      ['https://bsc-dataseed.binance.org', 'https://bsc-rpc.publicnode.com', 'https://bsc-dataseed1.defibit.io', 'https://bsc-dataseed1.ninicoin.io', 'https://1rpc.io/bnb'],
      [{ symbol: 'wANET', address: '0x791055A7d52AA392eaE8De04250497f33807E46A', decimals: 18 },
        USDT('0x55d398326f99059fF775485246999027B3197955', 18), USDC('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', 18)]),
    chain(1, 'Ethereum', 'ETH', 'https://etherscan.io', 'Etherscan', true,
      ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org', 'https://1rpc.io/eth', 'https://eth-mainnet.public.blastapi.io', 'https://eth.meowrpc.com'],
      [USDC('0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'), USDT('0xdAC17F958D2ee523a2206206994597C13D831ec7')]),
    chain(8453, 'Base', 'ETH', 'https://basescan.org', 'BaseScan', true, ['https://mainnet.base.org'],
      [USDC('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')]),
    chain(42161, 'Arbitrum One', 'ETH', 'https://arbiscan.io', 'Arbiscan', true, ['https://arb1.arbitrum.io/rpc'],
      [USDC('0xaf88d065e77c8cC2239327C5EDb3A432268e5831'), USDT('0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9')]),
    chain(10, 'OP Mainnet', 'ETH', 'https://optimistic.etherscan.io', 'OP Etherscan', true, ['https://mainnet.optimism.io'],
      [USDC('0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85')]),
    chain(137, 'Polygon', 'POL', 'https://polygonscan.com', 'PolygonScan', true, ['https://polygon-bor-rpc.publicnode.com'],
      [USDC('0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359'), USDT('0xc2132D05D31c914a87C6611C10748AEb04B58e8F')]),
    chain(59144, 'Linea', 'ETH', 'https://lineascan.build', 'LineaScan', true, ['https://rpc.linea.build'],
      [USDC('0x176211869cA2b568f2A7D4EE941E073a821EE1ff')]),
    chain(43114, 'Avalanche C-Chain', 'AVAX', 'https://snowtrace.io', 'Snowtrace', true, ['https://api.avax.network/ext/bc/C/rpc'],
      [USDC('0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E'), USDT('0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7')]),
    chain(324, 'zkSync Era', 'ETH', 'https://era.zksync.network', 'zkSync Era Explorer', true, ['https://mainnet.era.zksync.io'],
      [USDC('0x1d17CBcF0D6D143135aE902365D2E5e2A16538D4')]),
    chain(143, 'Monad', 'MON', 'https://monadscan.com', 'MonadScan', true, ['https://rpc.monad.xyz'],
      [USDC('0x754704Bc059F8C67012fEd69BC8A327a5aafb603')]),
    chain(1329, 'Sei', 'SEI', 'https://seitrace.com', 'Seitrace', true, ['https://evm-rpc.sei-apis.com'],
      [USDC('0xe15fC38F6D8c56aF07bbCBe3BAf5708A2Bf42392')]),
    chain(11155111, 'Sepolia', 'ETH', 'https://sepolia.etherscan.io', 'Sepolia Etherscan', true, ['https://ethereum-sepolia-rpc.publicnode.com'],
      [USDC('0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238')], true),
    chain(84532, 'Base Sepolia', 'ETH', 'https://sepolia.basescan.org', 'BaseScan Sepolia', true, ['https://sepolia.base.org'],
      [USDC('0x036CbD53842c5426634e7929541eC2318f3dCF7e')], true),
    // Its tUSDT and twANET are the test tokens of the P2P market's Testnet (the wallet's P2P screen); they have no value.
    chain(97, 'BNB Smart Chain Testnet', 'tBNB', 'https://testnet.bscscan.com', 'BscScan Testnet', false, ['https://bsc-testnet-rpc.publicnode.com'],
      [{ symbol: 'tUSDT', address: '0xd87C0838a0bC87290FA1568687c3c657327d5575', decimals: 18 },
        { symbol: 'twANET', address: '0xAd5779B97BaEA8D8998aaC4d1D633D9D64020485', decimals: 18 }], true),
    chain(421614, 'Arbitrum Sepolia', 'ETH', 'https://sepolia.arbiscan.io', 'Arbiscan Sepolia', true, ['https://sepolia-rollup.arbitrum.io/rpc'],
      [USDC('0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d')], true),
    chain(11155420, 'OP Sepolia', 'ETH', 'https://sepolia-optimism.etherscan.io', 'OP Sepolia Etherscan', true, ['https://sepolia.optimism.io'],
      [USDC('0x5fd84259d66Cd46123540766Be93DFE6D43130D7')], true),
    chain(80002, 'Polygon Amoy', 'POL', 'https://amoy.polygonscan.com', 'PolygonScan Amoy', true, ['https://polygon-amoy-bor-rpc.publicnode.com'],
      [USDC('0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582')], true),
    chain(10143, 'Monad Testnet', 'MON', 'https://testnet.monadscan.com', 'MonadScan Testnet', true, ['https://testnet-rpc.monad.xyz'],
      [USDC('0x534b2f3A21130d7a60830c2Df862319e593943A3')], true),
    chain(43113, 'Avalanche Fuji', 'AVAX', 'https://testnet.snowtrace.io', 'Snowtrace Testnet', true, ['https://api.avax-test.network/ext/bc/C/rpc'],
      [USDC('0x5425890298aed601595a70AB815c96711a31Bc65')], true),
  ];
  const CHAINS = Object.fromEntries(CHAIN_LIST.map((c) => [c.id, c]));
  const DEFAULT_CHAIN = 56;
  // A network's name as every confirm and approval screen shows it: a test network says so.
  const networkLabel = (chain) => (!chain ? 'Unknown network' : chain.testnet && !/testnet/i.test(chain.name) ? `${chain.name} (Testnet)` : chain.name);

  // Read-only methods a site may send through the wallet's RPCs. Everything else is refused (4200).
  const READ_METHODS = ['eth_call', 'eth_getBalance', 'eth_estimateGas', 'eth_blockNumber', 'eth_getTransactionReceipt',
    'eth_getTransactionByHash', 'eth_gasPrice', 'eth_feeHistory', 'eth_getCode', 'eth_getLogs'];
  const MAX_LOG_BLOCKS = 5000n;
  const MAX_LOG_ADDRESSES = 20;

  // EIP-1193 / JSON-RPC error codes.
  const ERR = { rejected: 4001, unauthorized: 4100, unsupported: 4200, chain: 4901, unknownChain: 4902, params: -32602, internal: -32603 };
  function rpcError(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }

  const SEL = { transfer: '0xa9059cbb', approve: '0x095ea7b3', increaseAllowance: '0x39509351', setApprovalForAll: '0xa22cb465', symbol: '0x95d89b41', decimals: '0x313ce567', balanceOf: '0x70a08231' };
  // An allowance this large is "unlimited" in practice (MaxUint256, MaxInt256, MaxUint128 ...).
  const UNLIMITED = (1n << 128n) - 1n;

  const isAddress = (a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);
  const isQuantity = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{1,64}$/.test(v);
  const isData = (v) => typeof v === 'string' && /^0x([0-9a-fA-F]{2})*$/.test(v);
  const toHex = (n) => '0x' + BigInt(n).toString(16);
  const word = (hex) => String(hex).replace(/^0x/, '').padStart(64, '0');

  /** 56 / '0x38' / '56' → 56; anything else → NaN. */
  function parseChainId(v) {
    if (typeof v === 'number') return Number.isSafeInteger(v) ? v : NaN;
    if (typeof v === 'bigint') return Number(v);
    const s = String(v == null ? '' : v).trim();
    if (/^0x[0-9a-fA-F]{1,16}$/.test(s)) return parseInt(s, 16);
    if (/^[0-9]{1,16}$/.test(s)) return Number(s);
    return NaN;
  }

  function formatUnits(value, decimals, maxFraction = 6) {
    const v = BigInt(value);
    const neg = v < 0n;
    const abs = neg ? -v : v;
    const base = 10n ** BigInt(decimals);
    let frac = (abs % base).toString().padStart(Number(decimals), '0').slice(0, maxFraction).replace(/0+$/, '');
    const whole = (abs / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (!frac && abs > 0n && abs < base && maxFraction > 0) {
      // Too small to show: say so instead of "0".
      return (neg ? '-' : '') + '<0.' + '0'.repeat(maxFraction - 1) + '1';
    }
    return (neg ? '-' : '') + whole + (frac ? '.' + frac : '');
  }

  /** '1.5' with 18 decimals → 1500000000000000000n. Throws on anything but a plain positive decimal. */
  function parseUnits(text, decimals) {
    const s = String(text == null ? '' : text).trim();
    if (!/^\d+(\.\d+)?$/.test(s)) throw new Error('Enter an amount like 1.25');
    const [whole, frac = ''] = s.split('.');
    if (frac.length > decimals) throw new Error(`At most ${decimals} decimals`);
    return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0');
  }

  /* ── request checks (worker, before any window opens) ──────────────── */

  /** A site's eth_sendTransaction params[0], checked and reduced to the fields the wallet signs. */
  function checkTx(tx, account, chainId) {
    if (!tx || typeof tx !== 'object' || Array.isArray(tx)) throw rpcError(ERR.params, 'Missing transaction.');
    if (tx.from != null && String(tx.from).toLowerCase() !== String(account).toLowerCase()) {
      throw rpcError(ERR.unauthorized, 'The transaction is not from the connected account.');
    }
    if (tx.chainId != null && parseChainId(tx.chainId) !== chainId) {
      throw rpcError(ERR.chain, `The transaction is for chain ${tx.chainId}, but the wallet is on ${CHAINS[chainId].name}.`);
    }
    const data = tx.data != null ? tx.data : (tx.input != null ? tx.input : '0x');
    if (!isData(data)) throw rpcError(ERR.params, 'Invalid transaction data.');
    if (tx.to != null && !isAddress(tx.to)) throw rpcError(ERR.params, 'Invalid recipient address.');
    if (tx.to == null && data === '0x') throw rpcError(ERR.params, 'A transaction needs a recipient or contract code.');
    const out = { from: account, to: tx.to == null ? null : tx.to, value: '0x0', data };
    for (const k of ['value', 'gas', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas']) {
      const v = k === 'gas' && tx.gas == null ? tx.gasLimit : tx[k];
      if (v == null) continue;
      if (!isQuantity(v)) throw rpcError(ERR.params, `Invalid ${k}.`);
      out[k] = v;
    }
    return out;
  }

  /** Params of an allowed read method; eth_getLogs must name its blocks and span at most MAX_LOG_BLOCKS. */
  function checkRead(method, params) {
    if (!READ_METHODS.includes(method)) throw rpcError(ERR.unsupported, `ANET Core Wallet does not support ${method}.`);
    if (params != null && !Array.isArray(params)) throw rpcError(ERR.params, 'Params must be an array.');
    if (method === 'eth_getLogs') {
      const f = params && params[0];
      if (!f || typeof f !== 'object') throw rpcError(ERR.params, 'eth_getLogs needs a filter.');
      const addresses = Array.isArray(f.address) ? f.address : (f.address == null ? [] : [f.address]);
      if (addresses.length > MAX_LOG_ADDRESSES || !addresses.every(isAddress)) throw rpcError(ERR.params, 'eth_getLogs: invalid or too many addresses.');
      if (f.blockHash != null) {
        if (f.fromBlock != null || f.toBlock != null) throw rpcError(ERR.params, 'eth_getLogs: blockHash or a block range, not both.');
        return params;
      }
      if (!isQuantity(f.fromBlock) || !isQuantity(f.toBlock)) throw rpcError(ERR.params, 'eth_getLogs: fromBlock and toBlock must be block numbers.');
      const span = BigInt(f.toBlock) - BigInt(f.fromBlock);
      if (span < 0n || span >= MAX_LOG_BLOCKS) throw rpcError(ERR.params, `eth_getLogs: at most ${MAX_LOG_BLOCKS} blocks per request.`);
    }
    return params || [];
  }

  /* ── decoding (what the approval window shows) ───────────────────────── */

  /** ERC-20 transfer / approve calls, else a plain send, a contract call or a deployment. */
  function decodeCall(tx) {
    const data = String((tx && tx.data) || '0x').toLowerCase();
    if (!tx || tx.to == null) return { kind: 'deploy' };
    if (data === '0x') return { kind: 'send' };
    const sel = data.slice(0, 10);
    if ([SEL.transfer, SEL.approve, SEL.increaseAllowance, SEL.setApprovalForAll].includes(sel) && data.length === 138 && /^0{24}$/.test(data.slice(10, 34))) {
      const who = '0x' + data.slice(34, 74);
      const amount = BigInt('0x' + data.slice(74, 138));
      if (sel === SEL.transfer) return { kind: 'transfer', to: who, amount };
      if (sel === SEL.setApprovalForAll) return { kind: 'approveAll', operator: who, approved: amount !== 0n };
      return sel === SEL.increaseAllowance ? { kind: 'approve', spender: who, amount, increase: true } : { kind: 'approve', spender: who, amount };
    }
    return { kind: 'call', selector: sel };
  }

  const isUnlimited = (amount) => BigInt(amount) >= UNLIMITED;
  const encodeApprove = (spender, amount) => SEL.approve + word(spender.toLowerCase()) + word(BigInt(amount).toString(16));
  const encodeTransfer = (to, amount) => SEL.transfer + word(to.toLowerCase()) + word(BigInt(amount).toString(16));

  /** An ABI-encoded string (or a bytes32 symbol) → text; '' when it cannot be read. */
  function decodeString(hex) {
    const h = String(hex || '').replace(/^0x/, '');
    try {
      let bytes;
      if (h.length === 64) bytes = h.match(/../g).map((b) => parseInt(b, 16)).filter((b) => b !== 0);
      else {
        const len = parseInt(h.slice(64, 128), 16);
        if (!(len >= 0 && len <= 64)) return '';
        bytes = (h.slice(128, 128 + len * 2).match(/../g) || []).map((b) => parseInt(b, 16));
      }
      const text = String.fromCharCode.apply(null, bytes);
      return /^[\x20-\x7e]{1,32}$/.test(text) ? text : '';
    } catch (_) { return ''; }
  }

  /** An approval request as rows, warnings and (when it must not be signed) a reason. `addr` formats addresses (checksum). */
  // `spenderCode`: eth_getCode of an approval's spender or operator ('0x': a personal address), when it could be read.
  function describeTx({ tx, chainId, from, token, feeWei, balanceWei, estimateError, spenderCode, addr = (a) => a }) {
    const chain = CHAINS[chainId];
    if (!chain) return { title: 'Unsupported network', rows: [], warnings: [], blocked: 'ANET Core Wallet does not support this network.' };
    const call = decodeCall(tx);
    const value = BigInt(tx.value || '0x0');
    const sym = (token && token.symbol) || '';
    const amount = (v) => (token && token.decimals != null ? `${formatUnits(v, token.decimals)} ${sym}` : `${v.toString()} base units`);
    const rows = [['Network', networkLabel(chain)], ['From', from]];
    const warnings = [];
    let title = `Send ${chain.symbol}`;
    if (call.kind === 'deploy') {
      title = 'Deploy a contract';
      rows.push(['To', 'New contract']);
    } else if (call.kind === 'transfer') {
      title = `Send ${sym || 'tokens'}`;
      rows.push(['Token', `${sym || 'Unknown token'} · ${addr(tx.to)}`], ['To', addr(call.to)], ['Amount', amount(call.amount)]);
    } else if (call.kind === 'approve') {
      title = `Approve ${sym || 'token'} spending`;
      const unlimited = isUnlimited(call.amount);
      rows.push(['Token', `${sym || 'Unknown token'} · ${addr(tx.to)}`], ['Spender', addr(call.spender)], [call.increase ? 'Allowance increase' : 'Allowance', unlimited ? 'Unlimited' : amount(call.amount)]);
      if (unlimited) warnings.push(`Unlimited approval: the spender could move all your ${sym || 'tokens'}, now and later. Set an exact amount below.`);
      if (spenderCode === '0x') warnings.push('The spender is a personal address, not a contract. Approving a personal address is a common scam.');
    } else if (call.kind === 'approveAll') {
      title = call.approved ? 'Allow access to all your items' : 'Remove access to your items';
      rows.push(['Collection', addr(tx.to)], ['Operator', addr(call.operator)], ['Access', call.approved ? 'All items, now and later' : 'Removed']);
      if (call.approved) warnings.push('The operator could take every item of this collection you own, now and later. Scam sites ask for this. Approve only a marketplace you trust.');
      if (call.approved && spenderCode === '0x') warnings.push('The operator is a personal address, not a contract. This is almost always a scam.');
    } else if (call.kind === 'call') {
      title = 'Contract interaction';
      rows.push(['Contract', addr(tx.to)], ['Function', call.selector]);
    } else {
      rows.push(['To', addr(tx.to)]);
    }
    if (value > 0n || call.kind === 'send') rows.push(['Amount', `${formatUnits(value, 18, 8)} ${chain.symbol}`]);
    rows.push(['Network fee', feeWei == null ? 'Unknown' : `≈ ${formatUnits(feeWei, 18, 8)} ${chain.symbol} (max)`]);
    if ((call.kind === 'transfer' || call.kind === 'approve') && !(token && token.decimals != null)) {
      warnings.push('The token did not report its symbol or decimals. Check the contract address.');
    }
    if (estimateError) warnings.push(`This transaction is likely to fail: ${String(estimateError).slice(0, 160)}`);
    if (balanceWei != null && feeWei != null && BigInt(balanceWei) < value + BigInt(feeWei)) {
      warnings.push(`Not enough ${chain.symbol} for the amount and the network fee.`);
    }
    return { title, rows, warnings, blocked: '', call };
  }

  /** eth_signTypedData_v4: the domain must be for the chain the wallet is on. */
  function describeTypedData(raw, chainId) {
    const chain = CHAINS[chainId];
    let d = raw;
    if (typeof raw === 'string') {
      try { d = JSON.parse(raw); } catch (_) { return { title: 'Sign typed data', rows: [], warnings: [], blocked: 'The typed data is not valid JSON. Nothing will be signed.' }; }
    }
    if (!d || typeof d !== 'object' || !d.types || typeof d.types !== 'object' || !d.primaryType || !d.domain || typeof d.domain !== 'object' || !d.message) {
      return { title: 'Sign typed data', rows: [], warnings: [], blocked: 'The typed data is incomplete. Nothing will be signed.' };
    }
    const rows = [['Network', chain ? networkLabel(chain) : String(chainId)], ['Type', String(d.primaryType)]];
    for (const k of ['name', 'version', 'chainId', 'verifyingContract', 'salt']) {
      if (d.domain[k] != null) rows.push([k === 'verifyingContract' ? 'Contract' : k[0].toUpperCase() + k.slice(1), String(d.domain[k])]);
    }
    const warnings = [];
    let blocked = '';
    if (!chain) blocked = 'ANET Core Wallet does not support this network.';
    else if (d.domain.chainId != null) {
      const want = parseChainId(d.domain.chainId);
      if (want !== chainId) blocked = `This signature is for chain ${String(d.domain.chainId)}, but the wallet is on ${chain.name} (${chainId}). Nothing will be signed.`;
    } else warnings.push('The request names no chain, so the signature may also be valid on other chains.');
    if (/permit/i.test(String(d.primaryType))) warnings.push('Permit: this signature can let the spender move your tokens without another approval.');
    return { title: 'Sign typed data', rows, warnings, blocked, wrongChain: !!blocked && !!chain, message: JSON.stringify(d.message, null, 2), data: d };
  }

  /** personal_sign: hex that is readable UTF-8 is shown as text, anything else as hex. */
  function describePersonalMessage(msg) {
    const s = String(msg == null ? '' : msg);
    if (!isData(s)) return { text: s, hex: false };
    try {
      const bytes = new Uint8Array((s.slice(2).match(/../g) || []).map((b) => parseInt(b, 16)));
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (text && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) return { text, hex: false };
    } catch (_) {}
    return { text: s, hex: true };
  }

  /* ── RPC (fixed endpoints, in order) ─────────────────────────────────── */

  // Network trouble or a busy node moves on to the next endpoint; an answer from the chain (a revert, say) does not.
  const RETRY = /rate|limit|timeout|timed out|unavailable|busy|overload|header not found|internal error/i;

  async function rpc(chainId, method, params, fetchImpl) {
    const chain = CHAINS[chainId];
    if (!chain) throw rpcError(ERR.chain, 'Unsupported chain.');
    const f = fetchImpl || root.fetch;
    let last = null;
    for (const url of chain.rpcs) {
      let data;
      try {
        const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || [] }) };
        if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) init.signal = AbortSignal.timeout(12000);
        const res = await f(url, init);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
      } catch (e) { last = e; continue; }
      if (data && data.error) {
        const e = rpcError(Number(data.error.code) || ERR.internal, String(data.error.message || 'RPC error'));
        if (data.error.data !== undefined) e.data = data.error.data;
        if (RETRY.test(e.message) || e.code === -32005) { last = e; continue; }
        throw e;
      }
      return data ? data.result : null;
    }
    throw rpcError(ERR.internal, `${chain.name} RPC unavailable${last ? ': ' + last.message : ''}`);
  }

  /** symbol and decimals read on chain; nulls when the contract does not answer like an ERC-20. */
  async function tokenInfo(chainId, address, fetchImpl) {
    const known = CHAINS[chainId].tokens.find((t) => t.address.toLowerCase() === String(address).toLowerCase());
    const [sym, dec] = await Promise.all([
      rpc(chainId, 'eth_call', [{ to: address, data: SEL.symbol }, 'latest'], fetchImpl).catch(() => null),
      rpc(chainId, 'eth_call', [{ to: address, data: SEL.decimals }, 'latest'], fetchImpl).catch(() => null),
    ]);
    const decimals = isData(dec) && dec.length === 66 ? Number(BigInt(dec)) : null;
    const symbol = decodeString(sym) || (known ? known.symbol : '');
    return { symbol, decimals: decimals != null && decimals <= 36 ? decimals : (known ? known.decimals : null) };
  }

  async function tokenBalance(chainId, token, owner, fetchImpl) {
    return BigInt(await rpc(chainId, 'eth_call', [{ to: token, data: SEL.balanceOf + word(owner.toLowerCase()) }, 'latest'], fetchImpl) || '0x0');
  }

  /* ── Multicall3: a network's balances in one eth_call ──────────────────── */

  // Multicall3 (github.com/mds1/multicall) has the same address on every network that has it; the popup checks
  // eth_getCode once per network and keeps the answer.
  const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
  const SEL_AGGREGATE3 = '0x82ad56cb'; // aggregate3((address target, bool allowFailure, bytes callData)[])
  const SEL_ETH_BALANCE = '0x4d2301cc'; // getEthBalance(address)

  /** aggregate3 calldata for [{ target, data }], each call allowed to fail on its own. */
  function encodeAggregate3(calls) {
    const heads = [];
    const tails = [];
    let offset = calls.length * 32;
    for (const c of calls) {
      const data = String(c.data).replace(/^0x/, '');
      const tuple = word(String(c.target).toLowerCase()) + word('1') + word((96).toString(16)) + word((data.length / 2).toString(16))
        + data.padEnd(Math.ceil(data.length / 64) * 64, '0');
      heads.push(word(offset.toString(16)));
      tails.push(tuple);
      offset += tuple.length / 2;
    }
    return SEL_AGGREGATE3 + word('20') + word(calls.length.toString(16)) + heads.join('') + tails.join('');
  }

  /** aggregate3's answer, (bool success, bytes returnData)[], as [{ success, data }]; throws unless it has `count` of them. */
  function decodeAggregate3(hex, count) {
    const h = String(hex || '').replace(/^0x/, '');
    if (!/^[0-9a-fA-F]*$/.test(h)) throw new Error('Not a Multicall3 answer');
    const at = (byte) => {
      const w = h.slice(byte * 2, byte * 2 + 64);
      if (w.length !== 64) throw new Error('Short Multicall3 answer');
      const v = BigInt('0x' + w);
      if (v > BigInt(h.length)) throw new Error('Bad Multicall3 offset');
      return Number(v);
    };
    const base = at(0);
    const n = at(base);
    if (count != null && n !== count) throw new Error('Multicall3 answered another number of calls');
    const start = base + 32; // the offsets count from the first element
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = start + at(start + i * 32);
      const d = t + at(t + 32);
      const len = at(d);
      const data = h.slice((d + 32) * 2, (d + 32 + len) * 2);
      if (data.length !== len * 2) throw new Error('Short Multicall3 answer');
      out.push({ success: at(t) === 1, data: '0x' + data });
    }
    return out;
  }

  /** Whether Multicall3 is deployed on the network. */
  async function hasMulticall3(chainId, fetchImpl) {
    const code = await rpc(chainId, 'eth_getCode', [MULTICALL3, 'latest'], fetchImpl);
    return isData(code) && /[1-9a-f]/i.test(code.slice(2));
  }

  /**
   * The native balance and each token's balance of `owner` (bigint, or null when that read failed). With `multicall`:
   * one eth_call to Multicall3 (getEthBalance and every balanceOf); without it, or if that call fails, eth_getBalance
   * and one eth_call per token. `requests` counts the calls made.
   */
  async function readBalances(chainId, owner, tokens, { multicall = false, fetchImpl } = {}) {
    const list = tokens || [];
    const who = word(String(owner).toLowerCase());
    if (multicall) {
      const calls = [{ target: MULTICALL3, data: SEL_ETH_BALANCE + who }, ...list.map((t) => ({ target: t.address, data: SEL.balanceOf + who }))];
      try {
        const answer = await rpc(chainId, 'eth_call', [{ to: MULTICALL3, data: encodeAggregate3(calls) }, 'latest'], fetchImpl);
        const res = decodeAggregate3(answer, calls.length);
        const value = (r) => (r.success && r.data.length >= 66 ? BigInt(r.data.slice(0, 66)) : null);
        return { native: value(res[0]), tokens: res.slice(1).map(value), requests: 1, multicall: true };
      } catch (_) { /* one call each, below */ }
    }
    const [native, ...rest] = await Promise.all([
      rpc(chainId, 'eth_getBalance', [owner, 'latest'], fetchImpl).then((v) => BigInt(v)).catch(() => null),
      ...list.map((t) => tokenBalance(chainId, t.address, owner, fetchImpl).catch(() => null)),
    ]);
    return { native, tokens: rest, requests: (multicall ? 1 : 0) + 1 + list.length, multicall: false };
  }

  /**
   * The transaction the wallet will sign: the site's fields plus nonce, gas limit and fees read from the chain.
   * EIP-1559 fees (the median tip of the last 5 blocks, else the node's suggestion: 0 where tips are ignored),
   * or on BNB Smart Chain a legacy (EIP-155) gas price, unless the site set either.
   */
  async function prepareTx(chainId, tx, fetchImpl) {
    const chain = CHAINS[chainId];
    const call = (m, p) => rpc(chainId, m, p, fetchImpl);
    const probe = { from: tx.from, value: tx.value || '0x0', data: tx.data || '0x' };
    if (tx.to) probe.to = tx.to;
    const [nonceHex, balanceHex] = await Promise.all([call('eth_getTransactionCount', [tx.from, 'pending']), call('eth_getBalance', [tx.from, 'latest'])]);
    let gasLimit = tx.gas ? BigInt(tx.gas) : null;
    let estimateError = '';
    if (gasLimit == null) {
      try {
        const est = BigInt(await call('eth_estimateGas', [probe]));
        gasLimit = est === 21000n ? est : (est * 12n) / 10n;
      } catch (e) { estimateError = e.message || 'gas estimate failed'; }
    }
    const request = { chainId, nonce: Number(BigInt(nonceHex)), to: tx.to || null, value: BigInt(probe.value), data: probe.data, gasLimit };
    let perGas;
    if (tx.maxFeePerGas || tx.maxPriorityFeePerGas || (!tx.gasPrice && chain.eip1559)) {
      let tip = tx.maxPriorityFeePerGas ? BigInt(tx.maxPriorityFeePerGas) : null;
      let maxFee = tx.maxFeePerGas ? BigInt(tx.maxFeePerGas) : null;
      if (tip == null || maxFee == null) {
        const hist = await call('eth_feeHistory', ['0x5', 'latest', [50]]);
        const baseFee = BigInt(hist.baseFeePerGas[hist.baseFeePerGas.length - 1]);
        const tips = (hist.reward || []).map((r) => BigInt(r[0])).filter((x) => x > 0n).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        if (tip == null) tip = tips.length ? tips[tips.length >> 1] : await call('eth_maxPriorityFeePerGas', []).then((v) => BigInt(v)).catch(() => 1000000000n);
        if (maxFee == null) maxFee = baseFee * 2n + tip;
        if (maxFee < tip) maxFee = tip;
      }
      Object.assign(request, { type: 2, maxFeePerGas: maxFee, maxPriorityFeePerGas: tip });
      perGas = maxFee;
    } else {
      perGas = tx.gasPrice ? BigInt(tx.gasPrice) : BigInt(await call('eth_gasPrice', []));
      Object.assign(request, { type: 0, gasPrice: perGas });
    }
    return { request, feeWei: gasLimit == null ? null : gasLimit * perGas, balanceWei: BigInt(balanceHex), estimateError };
  }

  const explorerTx = (chainId, hash) => `${CHAINS[chainId].explorer}/tx/${hash}`;
  const explorerAddress = (chainId, address) => `${CHAINS[chainId].explorer}/address/${address}`;

  root.AnetEvmCore = {
    RELAY, CHAIN_LIST, CHAINS, DEFAULT_CHAIN, READ_METHODS, MAX_LOG_BLOCKS, ERR, UNLIMITED, MULTICALL3,
    rpcError, parseChainId, toHex, isAddress, isQuantity, isData, formatUnits, parseUnits, networkLabel,
    checkTx, checkRead, decodeCall, isUnlimited, encodeApprove, encodeTransfer, decodeString,
    describeTx, describeTypedData, describePersonalMessage,
    rpc, tokenInfo, tokenBalance, encodeAggregate3, decodeAggregate3, hasMulticall3, readBalances, prepareTx, explorerTx, explorerAddress,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
