# ANET Core Wallet — browser extension

A Network's own self-custody browser wallet for the **A Network Layer 1** (ANET / ANTS) and the EVM networks
**BNB Smart Chain**, **Ethereum**, Base, Arbitrum One, OP Mainnet, Polygon, Linea, Avalanche C-Chain, zkSync Era,
Monad and Sei (1.8.0), with their test networks. Until 1.2.4 it was "ANET Wallet" (ANET L1 only); 1.3.0 adds the
EVM account and an EIP-1193 provider, so the A Network DEX no longer needs MetaMask.
For ANET it reuses the exact key derivation and signing scheme the L1 verifies
(`assets/js/anet-wallet.js` + the vendored `@noble` crypto), so a wallet created
in the A Network app or this extension (or saved in the website by earlier DEX
versions) is the **same account**. The website itself never asks for a recovery
phrase or private key.

## What it does

- **All Networks** (1.12.0, the home for new and existing wallets) — ANET (Layer 1) and the coins and tokens of every
  EVM network turned on (`chain.tokens` and imported ones), in one list: each row has its logo with the network's badge,
  symbol, network, amount and verified US dollar value, or — where there is none. The total adds verified prices of
  mainnet assets only (`lib/assets.js` `total`): never ANET (L1), which has no verified market price and shows apart
  with its locked (vesting) ANET and the ANET in its open Layer 1 hash-locks (P2P, `GET /htlc?wallet=&status=open`),
  never an imported or ANRC-20 token (their symbol could copy a real token's), never a test network. **Show test
  networks** adds the test networks' assets apart ("Test networks · no value", with Get test tokens). The selector in
  the header: All Networks, the networks (pinned first), the test networks in their own group, Manage networks; a
  network picked there shows alone, with the total of its verified prices, as before (`net`), and one tap (the grid
  button) brings All Networks back. The view is kept in `acw:view` (`'all'` unless a network was picked alone).
- **Balances kept and read once per network** (1.12.0) — per network and address in memory and in
  `chrome.storage.local` `acw:balances` (the newest 120), shown at once when the wallet opens and read again after 90
  seconds (Refresh reads them all), three networks at a time, only networks turned on, and again after a transaction
  from that network. An EVM network is read in one `eth_call` to Multicall3 (`0xcA11…CA11`: `aggregate3` with
  `allowFailure`, `getEthBalance` and every `balanceOf`; `lib/evm-core.js` `readBalances`), else one call each; whether
  Multicall3 is there is asked once per network (`eth_getCode`, `acw:multicall3`). A full refresh of the 11 EVM mainnets
  takes 11 requests to A Network's relay, where reading them one by one took 28.
- **Manage assets** (1.12.0; `acw:asset-prefs`, checked when read) — search, show or hide an asset (a hidden asset is
  not counted), pin assets (first in the list), Hide zero balances (`acw:hide-zero`), sort by value, balance, name or
  network, and on the Networks screen pin networks (first in the selector) and turn networks off (neither shown nor
  read; ANET Mainnet stays on); Restore defaults (imported tokens stay).
- **Actions take their network from what is picked** (1.12.0) — from All Networks, Send asks which asset, Receive,
  Swap and Import tokens which network, and that is the network (`net`) they run on: never one left open before, and
  the chain connected sites use does not change. Every send and swap confirm screen names the network, the asset and
  the fee, says Testnet on a test network ("Testnet · test assets have no value"), and so does the approval window.
- **Create / import** a wallet, encrypted on this device with your password (PBKDF2 +
  AES‑256‑GCM). A new wallet is a 12-word BIP-39 recovery phrase; import takes a phrase or a
  private key, as before. The keys never leave the browser.
- **BNB Smart Chain and Ethereum** — one EVM address for both: `m/44'/60'/0'/0/0` of the
  recovery phrase (the address other wallets show for the same phrase), or, for a wallet that
  has only a private key (every wallet made or imported from a key by 1.2.x), the EVM address of
  that same secp256k1 key; an (i) tip says which. Balances (BNB / ETH, and wANET, USDT and USDC on BNB Smart
  Chain), Send (fee shown first, then the hash with a BscScan / Etherscan link) and Receive.
- **EVM networks** (1.8.0) — BNB Smart Chain, Ethereum, Base, Arbitrum One, OP Mainnet, Polygon, Linea, Avalanche
  C-Chain, zkSync Era, Monad and Sei; behind Show test networks also Sepolia, Base Sepolia, BNB Smart Chain Testnet,
  Arbitrum Sepolia, OP Sepolia, Polygon Amoy, Monad Testnet and Avalanche Fuji (`lib/evm-core.js` `CHAIN_LIST`, one
  EVM address for all). Every network reads and sends through A Network's RPC relay first
  (`https://rpc.a-network.net/rpc/<chainId>`, which holds the RPC provider's key), then its public endpoint(s).
  Tokens: wANET on BNB Smart Chain, and USDC (Circle) and USDT (Tether) only from their official contracts; any
  other token by Import tokens. A network without its own logo (`icons/chain-<id>.svg`) shows `icons/chain.svg`.
- **Swap on BNB Smart Chain** (1.4.0) — BNB, wANET, USDT and USDC through A Network's AnetFeeRouter
  (`0x3eb86b47c570773f55476432ac8fdf9ec9cc9774`, no owner) on PancakeSwap V2, the DEX page's rules: the
  router is used only when `treasury()` and `feeNumerator()` read back as pinned, 0.875 % of the input goes
  to the A Network treasury inside the swap, 2 % slippage, a 20-minute deadline. Quotes are on-chain reads
  through the fixed RPCs. A token is first approved for exactly the amount (step 1 of 2, never unlimited);
  a confirm screen shows what will be signed.
- **Swap on the KyberSwap networks** (1.8.0) — Ethereum, Arbitrum One, OP Mainnet, Polygon, Base, Linea,
  Avalanche C-Chain and Monad through the KyberSwap aggregator (`lib/kyber.js`, `aggregator-api.kyberswap.com`,
  `x-client-id: anet-core-wallet`), with the same fee as MetaMask: 0.875 % of the input to A Network's company revenue
  treasury `0x4F7219FB43289DFB58CEe363DED15CeD19670A91` inside the swap (`feeAmount` = amountIn × 875 / 100,000,
  `chargeFeeBy=currency_in`). A quote is used only when its `extraFee` names exactly that fee and treasury; a built
  transaction only when it goes to KyberSwap's MetaAggregationRouterV2 `0x6131B5fae19EA4f9D964eAc0408E4408b66337b5`
  with the quoted value and names the wallet (recipient) and the treasury. 1 % slippage, a 20-minute deadline; a token
  is first approved for exactly the amount (step 1 of 2, never unlimited). The confirm screen shows pay, receive,
  minimum, the fee and where it goes, the route and router, the network fee and the total. KyberSwap does not serve
  zkSync Era any more (its API answers 404), so zkSync Era, Sei and the test networks have no Swap.
- **Import tokens** (1.6.0) — on BNB Smart Chain and Ethereum, any ERC-20 / BEP-20 token by its contract
  address (`lib/user-tokens.js`): the wallet checks there is a contract, reads its symbol and decimals from the
  chain, then lists its balance and offers it under Send. Up to 50 per network, kept in `chrome.storage.local`
  (`acw:tokens`); Remove on the same screen.
- **ANRC-20 tokens** (1.7.0) — on ANET Layer 1, import any token by its symbol (`GET /tokens/anrc20/:symbol`
  names it; kept under the chain id in `acw:tokens`) and send it: a signed `anrc20_transfer`
  (`lib/anet-l1.js`, the DEX page's shape, with `network_fee_ants`), then the ANET Core Wallet fee as its own
  transfer once Layer 1 accepted it. Fees in ANET: 0.00075 ANET in all. CJ, CJC and DG, the 2026 live tests,
  show as archived test tokens.
- **Swap on Layer 1** (1.7.0) — ANET for an ANRC-20 token or back through the native DEX pools: `POST
  /dex/swap/quote`, then a signed `dex_swap` with `min_amount_out` = the node's 1 % minimum, then the wallet fee.
  Every wallet from block 60,000 (AIP-5, the node's `unlocked_anet_trades_freely`); before it the wallet says
  so and signs nothing for a wallet below 1,000 sessions.
- **Trade** (1.7.0, replaces Buy) — Swap in the wallet, the DEX P2P market (`a-network.net/dex.html#p2p`), the
  DEX and the wANET chart (GeckoTerminal), as links: nothing is read from them.
- **P2P market in the Android and iOS app** (app 1.6.0; `p2p.js`, `lib/p2p.js`; hidden in the extension, which keeps
  the link above) — Buy, Sell, My trades and Recover with the DEX page's rules (`assets/js/dex-p2p.js`, tested side by
  side): pinned AnetAtomicSwap and tokens, quotes checked against the public offer, a Layer 1 lock only for a payment
  to the wallet's own BNB Chain address, the secret revealed only for the saved payment's lock that a follower shows
  the same, the ANET Core Wallet fee after an accepted lock. Records in `localStorage` `anet:p2p:trades:v1`, the
  buyer's secret sealed with the password-derived key (`lib/keyring.js` `sealText`). Its words are in 20 languages
  (`lib/p2p-i18n.js`, English in the code, and one `lib/p2p-i18n-<code>.js` per language, shared with the DEX page's
  P2P tab): the 🌐 picker in the P2P header, the phone's language by default, the choice in `localStorage`
  `anet:p2p:lang`; Arabic and Urdu right to left; a safety message keeps its English original under it.
  **Mainnet / Testnet** switch (choice in `localStorage` `anet:p2p:net`): the testnet (`AnetP2P.testnet`) runs the
  same trades with test tokens of no value on `anet-testnet-1` and BNB Chain testnet (97), against
  `api.a-network.net/p2p-testnet`, the AnetAtomicSwap `0x0313…251C` and tUSDT `0xd87C…5575` pinned like mainnet's; its
  own sign-in, records (`anet:p2p:testnet:trades:v1`) and Recover; a banner on every P2P screen; **Get test tokens**
  asks the Layer 1 faucet (`/faucet/testnet`) and the BNB Chain testnet faucet (`/p2p-testnet/faucet`).
- **Activity** — Layer 1 transfers, token transfers and swaps from `/accounts/:address/activity`, each linked
  to AnetScan (its testnet pages on the testnet). On the EVM networks (1.8.0) the account's history from A Network's
  RPC (`POST https://rpc.a-network.net/rpc/multichain`: the Ankr Advanced API's `ankr_getTransactionsByAddress` and
  `ankr_getTokenTransfers`, 50 each, newest first; only the public address is sent) merged with the transactions this
  wallet sent (Send, Swap, approvals, site requests: `lib/evm-history.js`, `acw:evm-history`, 50 per network, on this
  device), one row per hash, what the network does not list yet first as Pending; each row opens the network's
  explorer. Only transfers of the wallet's tokens (its list and imported ones) and of non-zero amounts are shown, so
  look-alike tokens and address-poisoning dust stay out. Networks Ankr does not index (zkSync Era, Monad, Sei, BNB
  Smart Chain Testnet, Arbitrum Sepolia, Monad Testnet) show this device's list only.
- **Testnet faucet** (1.8.0) — on ANET Testnet, Get test ANET: 1 test ANET per address once a year
  (`https://api.a-network.net/faucet/testnet`), for the wallet's address or any ANET address pasted in; the result
  links the transfer on AnetScan (testnet), and a refusal says why (next claim date, daily cap, not available).
- **Menu** (1.8.0) — the menu button in the header: Activity, Networks (the list, with Show test networks), Connected
  sites, Settings, About ANET Core Wallet, Request a feature, Contact support and Lock; Coming soon: Card, Bank
  account, Buy & sell with fiat, Earn and Social trading (they need licensed partners and identity checks).
- **Test networks** (1.7.0) — Settings → Show test networks (`acw:testnets`) adds ANET Testnet
  (`anet-testnet-1`, `https://testnet.a-network.net`) with a Testnet label, and (1.8.0) the EVM test networks. Each
  Layer 1 network is pinned to its own chain id; the same account signs on both (every signature names its chain).
  Layer 1 requests from websites (`window.anet`) stay on mainnet.
- **Coming soon** — Solana, a disabled choice in the network switcher.
- **Network switcher** — in the account header, built from `lib/evm-core.js`: All Networks (1.12.0), ANET Mainnet and
  the EVM networks, then the test networks in their own group when shown, and Manage networks. An EVM network picked
  there is also the one connected sites use (they get `chainChanged`).
- **View balance** — live ANET / ANTS balance from the L1 explorer API (no US dollar value: native
  ANET has no price of its own, and the wallet does not borrow wANET's). Once AIP-2 is active (block
  48,000) the balance shown is the spendable part, with a `Locked: X ANET` line and an (i) note when
  some ANET is still vesting.
- **Send / receive** native ANET (signs locally, broadcasts to `POST /transactions`).
  The recipient may be an ANET address or a `.ant` name: the wallet resolves the name,
  shows the name, resolved address, amount, fees and network on its confirm screen, re-checks
  the name just before signing, and signs the transfer to the address. Your primary
  `.ant` name is shown on the dashboard and the Receive screen.
- **ANET Core Wallet fee** (1.5.0) — an ANET send from the Send screen pays 25,000 ANTS (0.00025 ANET)
  to A Network's wallet-fee address `ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52` (`lib/wallet-fee.js`).
  Layer 1 takes exactly one fixed network fee per transfer (to the miners), so the wallet fee is a second
  transfer, nonce + 1, signed and posted only after Layer 1 accepted yours, with its own network fee:
  0.00075 ANET of fees per send. Send moves spendable ANET only and the fees come from it (the fee address
  has no 1,000 sessions, so vesting ANET cannot reach it, AIP-2). Its memo names the transfer it paid for.
  Requests from websites (`window.anet`) pay no wallet fee; the DEX P2P page asks for one with a seller's
  lock itself. The fee wallet sending from this wallet pays none.
- **Network fee** — transfers and approval windows show the fixed network fee
  (`Network fee: 0.00025 ANET (25,000 ANTS)`) once it is active on the L1
  (`GET /network/fee`); before activation the legacy 1,000 ANTS transfer fee applies.
- **Connect to dapps** — `window.anet` for the L1, and an EIP-1193 provider for BNB Smart Chain /
  Ethereum announced with EIP-6963. Every connection, signature and transaction needs approval in
  the wallet's own window. **Connected sites** lists both kinds, each revocable.
- **Settings** — auto-lock time, light / dark theme, Show test networks, Hide zero balances
  (`acw:hide-zero`: a network shown alone keeps its coin, All Networks keeps ANET), export of the public addresses (never a key),
  Back up (the phrase, else the key, after the password), Reset activity (clears `acw:evm-history` on this device,
  after a confirm), Lock.

## Install (developer / unpacked)

1. Open `chrome://extensions` (or `edge://extensions`, or Brave equivalent).
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select this `anet-extension/` folder.
4. Pin **ANET Core Wallet** and open it to create or import a wallet.

Chrome 111 or later (the provider runs in the page's own world at `document_start`).

Firefox: use `about:debugging` → **This Firefox** → **Load Temporary Add‑on** and
pick `manifest.json` (MV3 support required).

## For dapp developers

### BNB Smart Chain and Ethereum (EIP-1193 / EIP-6963)

The provider is announced with EIP-6963: `info.name` "ANET Core Wallet", `info.rdns`
`net.a-network.wallet`, `info.icon` the official logo (data URI). It becomes `window.ethereum` only
when no other wallet set that; it carries `isAnetCoreWallet: true` and never `isMetaMask`.

```js
let core = null;
window.addEventListener('eip6963:announceProvider', (e) => {
  if (e.detail.info.rdns === 'net.a-network.wallet') core = e.detail.provider;
});
window.dispatchEvent(new Event('eip6963:requestProvider'));
const [account] = await core.request({ method: 'eth_requestAccounts' }); // approval window
```

| Method | Rule |
|---|---|
| `eth_requestAccounts` | Approval window; afterwards the site is connected (revocable in the popup) |
| `eth_accounts` | `[address]` for a connected site, else `[]` |
| `eth_chainId`, `net_version` | The active network: `0x38` / `56`, `0x1` / `1`, `0x2105` / `8453`, … |
| `wallet_switchEthereumChain` | Connected sites; any network of the wallet (`lib/evm-core.js`, test networks too), else 4902 |
| `wallet_addEthereumChain` | Switches for a network of the wallet; any other chain is refused (4200) |
| `wallet_revokePermissions` | Disconnects the site |
| `eth_sendTransaction` | Connected site, its account; a `chainId` other than the active chain is refused (4901). The window shows chain, from, to, value, a decoded ERC-20 `transfer` / `approve` (symbol and decimals read on chain), the fee estimate, and flags an unlimited approval with an exact-amount field. EIP-1559 everywhere but BNB Smart Chain and its testnet, which use EIP-155 legacy (unless the site set its fee fields); sent through the fixed RPCs; returns the hash |
| `personal_sign` | Connected site, its account; the message shown as text (or hex) |
| `eth_signTypedData_v4` | Connected site, its account; domain and message shown; a domain `chainId` other than the active chain is refused (4901) |
| Reads | `eth_call`, `eth_getBalance`, `eth_estimateGas`, `eth_blockNumber`, `eth_getTransactionReceipt`, `eth_getTransactionByHash`, `eth_gasPrice`, `eth_feeHistory`, `eth_getCode`, `eth_getLogs` (explicit block range of at most 5,000 blocks, or a block hash) through the fixed RPCs |
| Anything else | 4200 (unsupported) |

Events: `accountsChanged`, `chainChanged`, `connect` — only to connected sites. Errors carry EIP-1193
codes (4001 rejected, 4100 not connected / other account, 4200, 4901, 4902, -32602).

Fixed RPCs, in order: A Network's relay `rpc.a-network.net/rpc/<chainId>` on every network, then BNB Smart Chain
`bsc-dataseed.binance.org`, `bsc-rpc.publicnode.com`, `bsc-dataseed1.defibit.io`, `bsc-dataseed1.ninicoin.io`,
`1rpc.io/bnb`; Ethereum `ethereum-rpc.publicnode.com`, `eth.drpc.org`, `1rpc.io/eth`,
`eth-mainnet.public.blastapi.io`, `eth.meowrpc.com`; one official public endpoint on each other network
(`mainnet.base.org`, `arb1.arbitrum.io/rpc`, `mainnet.optimism.io`, `polygon-bor-rpc.publicnode.com`,
`rpc.linea.build`, `api.avax.network`, `mainnet.era.zksync.io`, `rpc.monad.xyz`, `evm-rpc.sei-apis.com`, and the test
networks' own). EIP-1559 tips: the median of the last five blocks, else the node's `eth_maxPriorityFeePerGas`
(0 where tips are ignored, as on Arbitrum and zkSync Era), else 1 gwei.

### ANET Layer 1 (`window.anet`)

```js
// Detect
if (window.anet) { /* ANET Core Wallet is installed */ }

// Connect (prompts the user)
const { address } = await window.anet.connect();

// Read
const bal = await window.anet.getBalance();      // { address, ants, anet, assets }
// Once AIP-2 is active (block 48,000), ants/anet are the spendable ANET and
// bal.locked_ants holds the ANTS still vesting (absent before activation).

// Ask the wallet to sign an L1 action (DEX swap, liquidity, etc.). The payload is
// signed exactly as given: on fee routes add "network_fee_ants": 25000 yourself
// once GET /network/fee reports active (and omit it before activation).
// The type is the route name in lowercase snake_case (a-z, 0-9, _; at most 48 characters), as
// the L1 expects it; any other type is refused.
const auth = await window.anet.signAction('dex_swap', { /* payload */ });
// For the public testnet (test ANET, no value), name its chain; the approval window shows it, reads the testnet
// node, and refuses any chain other than anet-private-mainnet-1 and anet-testnet-1. The same works for signTransfer.
const test = await window.anet.request({ method: 'signAction', params: { actionType: 'htlc_lock', payload: { /* … */ }, chainId: 'anet-testnet-1' } });

// Native transfer (signs + broadcasts, returns the signed tx incl. tx_hash).
// feeAnts is optional: 25000 once the network fee is active, else 1000.
const tx = await window.anet.signTransfer({ to: 'ANET…', amountAnts: 100000000 });
// Optional `nonce` (a whole number, not below the account's next nonce), `payload` (an object that is
// signed with the transfer) and `broadcast: false` (sign only: the signed tx comes back to the page and
// the wallet does not send it). The approval window shows every one of them before the user signs.

window.anet.on('accountsChanged', (accts) => { /* … */ });
```

## Changes in 1.12.0

- **All Networks** is the home, also for existing wallets (`acw:view` absent: All Networks; no stored setting is
  changed or cleared): every enabled network's assets in one list under the total of verified prices on mainnets, ANET
  (L1) apart with its vesting and P2P-locked ANET, test networks apart and never counted. A network picked in the
  selector shows alone as before; the grid button brings All Networks back.
- **Manage assets** and a **Networks** screen to pin and turn off networks (`lib/assets.js`, `acw:asset-prefs`).
- **Balances** kept per network and address (`acw:balances`, 90 seconds) and read three networks at a time; each EVM
  network in one `eth_call` through Multicall3 (`acw:multicall3`), else one call each. Portfolio reads the same way and
  skips networks turned off.
- **Safety**: actions from All Networks take the network of the asset or network picked; confirm screens and the
  approval window say Testnet on a test network (`AnetEvmCore.networkLabel`); an EVM send's confirm shows the asset
  (the token's contract); imported and ANRC-20 tokens never take a price by their symbol.
- Activity on All Networks: ANET Mainnet's history and what this wallet sent on the EVM mainnets (kept on this device),
  newest first, each naming its network; a network alone shows its full history as before.
- Smaller fixes: text of 13 px and up everywhere (pills, tags, the (i) glyph), the Testnet label no longer covers the
  privacy button, and a token without a logo shows its letters under its network's badge.

## Changes in 1.9.0

- **Accounts** (MetaMask-style, `lib/keyring.js`): the wallet is Account 1, unchanged. **Add account** derives the next
  key of its recovery phrase (`m/44'/60'/0'/0/1`, `/2`, …; the same key signs on ANET Layer 1 and the EVM networks), so
  the phrase restores it; **Import account** keeps another wallet's recovery phrase or private key, encrypted with the
  wallet's password (`anet:web:accounts:v1`, AES-256-GCM under the keystore's password-derived key). Rename, switch,
  show an account's private key or phrase (password) and remove accounts; the header shows the open account. An account
  record that does not open as recorded is never used: Account 1 opens instead.
- **Sites per account**: a site keeps the accounts it was connected for and sees the open account only if it is one
  of them (`accountsChanged` with no account otherwise, until the user connects it too). Sites connected before 1.9.0
  stand for Account 1. Activity's list of what this wallet sent is per account.
- **Token logos** on every token: POL, AVAX, SEI and MON added (web3icons, MIT), tokens without a logo get their
  letters on a color of their own, and the Swap and Send pickers show the chosen token's logo.
- Checked on the A Network testnet from the popup in Chrome: Get test ANET sealed 1 test ANET (100,000,000 ANTS); a
  Send of 0.1 test ANET cost 0.10075 (two network fees of 25,000 ANTS and the 25,000 ANTS ANET Core Wallet fee, which
  the fee wallet received).

## Changes in 1.8.0

- **Networks**: Base, Arbitrum One, OP Mainnet, Polygon, Linea, Avalanche C-Chain, zkSync Era, Monad and Sei, and eight
  EVM test networks behind Show test networks, all through A Network's RPC relay first; the network switcher and the
  new Networks list are built from `lib/evm-core.js`. Sites may switch to any of them (`wallet_switchEthereumChain`).
- **Full history** in Activity on the EVM networks (above), with an (i) tip on where it comes from.
- **Swap** on the KyberSwap networks with the 0.875 % A Network fee (above); the Swap tile and Trade → Swap show
  wherever a swap is offered (Layer 1 pools, BNB Smart Chain, the KyberSwap networks) and nowhere else.
- **Get test ANET** on ANET Testnet (the faucet, above).
- **Network logos** for every added network (`icons/chain-<id>.svg`, from web3icons, MIT: `icons/LICENSE-web3icons.txt`); a test
  network shows its network's logo.
- **Menu** with Networks, About, Request a feature, Contact support and the Coming soon rows; the menu button
  replaces the settings button in the header. Settings: Hide tokens without balance, Reset activity.
- New host permissions: `https://rpc.a-network.net/*` (the RPC relay and the history), `https://api.a-network.net/faucet/*`
  (the testnet faucet) and `https://aggregator-api.kyberswap.com/*` (KyberSwap quotes and swap transactions). The
  content scripts' https match already covers them, so Chrome asks for nothing new.

## Changes in 1.7.0

- **ANRC-20 tokens** on Layer 1: import by symbol and send, with the ANET Core Wallet fee (above).
- **Swap on Layer 1** through the native pools, replacing the "coming soon" row (above).
- **Trade** replaces the Buy tile; **Activity** links every transaction, on BNB Smart Chain and Ethereum too.
- **Test networks**: ANET Testnet behind Settings → Show test networks; host permission
  `https://testnet.a-network.net/*` (already covered by the content scripts' https match, so no new prompt).

## Changes in 1.6.0

- **Import tokens** on BNB Smart Chain and Ethereum (above).
- **Coming soon** rows: buy and sell ANET with ANRC-20 tokens (Layer 1), and Solana in the network switcher.
- Activity names the fee transfer **Wallet fee** and no longer wraps long addresses.
- Checked end to end on the A Network testnet (`anet-testnet-1`): a Send from the popup sealed the payment and the
  ANET Core Wallet fee (nonce + 1); the sender paid the amount plus 75,000 ANTS and the fee wallet received 25,000.
- The same wallet runs as the ANET Core Wallet app for Android and iOS (`../anet-wallet-app`).

## Changes in 1.5.0

- **A new home and setup**, on the layout people know from established wallets (studied in MetaMask's own extension,
  drawn in A Network's design, no code or artwork copied): action tiles (Buy, Swap, Send, Receive), Tokens and
  Activity tabs, the official token logos (A Network's own, and BNB, ETH, USDT and USDC as the DEX shows them, from
  `assets/img/tokens`; a token carries its network's badge) and the ANET Layer 1 transfers from
  `GET /accounts/:address/activity` (BNB Smart Chain and Ethereum link to their explorer). Setup: Create a new wallet /
  I already have a wallet; the password typed twice, with show / hide and the acknowledgment that A Network cannot
  reset it; the recovery phrase hidden until Reveal; three of its words to confirm before a new wallet opens; then
  Your wallet is ready. Settings → Back up shows the phrase hidden until Reveal as well.
- **Send confirm screen** on every network, instead of the browser's own dialog: the amount, the network, the
  recipient (with its `.ant` name), the network fee(s), on ANET L1 the ANET Core Wallet fee and the total.
  Nothing is signed before Confirm & Send; errors stay under the form. Amounts are read as exact decimals
  (at most 8 places for ANET), never through floating point.
- **ANET Core Wallet fee** on ANET Layer 1 sends (above). Before signing, the wallet reads the account again
  and stops when spendable ANET does not cover the amount and every fee; MAX leaves the fees. The result shows
  both transactions with AnetScan links. If Layer 1 refuses the transfer, nothing else is signed or sent.
- The approval window titles a transfer to the fee address **Approve ANET Core Wallet fee** (the DEX P2P lock
  asks for it sign-only and sends it once the lock is accepted), groups ANTS with thousands separators, and
  keeps Approve disabled until the request is on screen.
- Native ANET no longer shows a US dollar estimate taken from the DexScreener price of wANET (BNB Chain):
  that is another token's price. The `https://api.dexscreener.com/*` host permission is removed.
- Larger type for every amount, label, row and tip (13–15 px; balances 34 px), checked at the popup's
  360 px width in light and dark.

## Changes in 1.4.0

- **Swap on BNB Smart Chain**: a Swap action next to Send and Receive, shown only on BNB Smart Chain. From
  (BNB, wANET, USDT or USDC, an amount, MAX) and To; then You receive, Minimum received, Price impact,
  A Network fee 0.875 % and Network fee (gas), each explained behind an (i) tip. Every swap goes through
  the AnetFeeRouter `0x3eb86b47c570773f55476432ac8fdf9ec9cc9774` on PancakeSwap V2 (`lib/swap.js`, the
  rules of `assets/js/dex-onchain.js`): it is refused unless the router reports fee 875 / 100,000 and the
  treasury `0x9C7C1058fdc9b710f688ECb7562924D9AE771417` fixed in it (its key holder sweeps the fees to the company
  revenue treasury); amountOutMin is the estimate less 2 %; the deadline
  is 20 minutes. A token whose allowance to the router is short is first approved for exactly the amount
  (step 1 of 2). A confirm screen shows what will be signed; the unlocked wallet signs it for chain 56,
  sends it through the fixed RPCs and shows the hash with a BscScan link, then the balances refresh.
  Price impact comes from the pool (a quote for a thousandth of the amount), not from a price service.
- USDT and USDC (BNB Smart Chain) join wANET in the BNB Smart Chain token list: balances, Send and Swap.
- **Buy ANET** on the ANET L1 view opens the DEX P2P market for mined ANET (`a-network.net/dex.html#p2p`),
  with an (i) tip. The DEX page now opens the tab a link names (`dex.html#<tab>`).
- No new permissions or hosts: quotes and swaps use the same fixed BNB Smart Chain RPCs.

## Changes in 1.3.0 — ANET Core Wallet

- Renamed **ANET Core Wallet**. BNB Smart Chain and Ethereum next to ANET L1, with the network
  switcher, balances (BNB / ETH, wANET), Send / Receive, connected sites and settings described above,
  in the wallet site's light and dark design and the official round "A" logo.
- **Existing wallets are unchanged.** The ANET keystore (`anet:web:keystore:v1`), its encryption and the
  ANET address derivation are exactly 1.2.x's; nothing is rewritten. A 1.2.x wallet (it holds a private
  key) gets the EVM address of that same key. New in storage, additive: `anet:web:phrase:v1`, the BIP-39
  phrase of a wallet created or imported from one, encrypted with the same password-derived key, and the
  public `evmAddress`, `evmSites`, `evmChainId`, `autoLockMin` and `popupNet` in `chrome.storage.local`.
- **Unlocked session until auto-lock** (default 15 minutes, 1 to 60 in Settings): unlocking in the popup
  or an approval window keeps the password-derived key in `chrome.storage.session` (memory only,
  extension pages only); the worker ends it with an alarm, and Lock ends it at once. While unlocked,
  approvals need no password.
- The provider script runs in the page's world at `document_start` (manifest `world: "MAIN"`), so
  there is no `web_accessible_resources` any more.
- Signing uses the vendored **ethers 6.17.0** (`vendor/`, the version `contracts/package-lock.json` pins;
  no remote code).
- New permission `alarms` (auto-lock) and host permissions for the fixed RPCs above.

## Changes in 1.2.4

Security fixes from the December 2026 audit.

- The approval window shows what a transfer request will sign: the recipient, the amount in ANET and
  ANTS, the fee, the **nonce**, the chain, and the **whole payload** as pretty JSON. The button reads
  **Sign & Send**, or **Sign only (not sent)** when the page asked for `broadcast: false`. A nonce the
  page chose that is below the account's next nonce is refused; one ahead of it, or one that cannot be
  checked, is shown as a warning. Malformed values (a recipient that is not an ANET address, an amount
  that is not a positive whole number of ANTS, a nonce that is not a whole number) are refused.
- The signing chain id is pinned to `anet-private-mainnet-1`, or `anet-testnet-1` when the site names it in the request
  (`chainId`; the DEX P2P tab's Testnet), read against `testnet.a-network.net`; any other chain id is refused. If
  `GET /sync/head` reports another one, signing is blocked (before, the window signed whatever chain id the node answered). Send in the
  popup does the same: it asks the node again before it confirms or signs anything, and a node on
  another chain stops it.
- The service worker takes a page's origin from the connection (`port.sender`), not from the message
  the page's side sends, and accepts `GET_PENDING`, `APPROVE` and `REJECT` only from the extension's own
  `approve.html`. Request ids are random UUIDs (`crypto.randomUUID()`).
- `accountsChanged` (when you unlock, create, import or remove a wallet in the popup) goes only to the
  sites you connected. Before, any page that had made a request, even `getAddress()` on a site you
  never connected, was sent your address.
- `signAction` accepts only action types of lowercase letters, digits and underscores (1 to 48
  characters, no `|`). The signed message joins its fields with `|`, so a page could shift them with a
  type that carried one. The service worker, the approval window and the wallet library each refuse
  other types; every route the L1 knows already fits.

## Changes in 1.2.3

- AIP-2 (from Layer 1 block 48,000): part of a wallet's ANET can be locked while it
  vests. The popup shows the spendable ANET as the balance, and Send's **Available**
  and **MAX** use it; when some ANET is locked, a `Locked: X ANET` line appears with
  an (i) note: locked ANET moves only by transfer to a wallet with at least 1,000
  sessions and keeps its unlock dates there, can pay network fees, and the next
  unlock date and amount. `getBalance()` reports the spendable amount as `ants` /
  `anet` and adds `locked_ants`. Before block 48,000 nothing changes.

## Changes in 1.2.2

- Importing a recovery phrase with capital letters or extra spaces no longer opens an
  empty wallet by surprise. The address comes from the phrase exactly as typed, so each
  version opens a different wallet; the extension now shows both addresses and lets you
  choose (OK = the standard lowercase, single-spaced form that the A Network app creates).
  Private keys are never changed.

## Changes in 1.2.1

- Approvals survive a service-worker restart. Chrome stops an idle extension worker
  after about 30 seconds; a request approved after that used to be lost (a signed
  transfer was still broadcast, but the site never got the result). The reply now
  reaches the requesting tab, and only while it is still on the site that asked.
- Proper 16/32/48/128 px icons instead of one 1.2 MB image.
- The popup showed every screen at once (create, import, backup, unlock, dashboard,
  send…): views set `display`, which overrode the `hidden` attribute. Hidden views
  now stay hidden.
- Narrower permissions: no host access to `a-network.net` (it was only linked).
- Privacy policy: https://a-network.net/wallet-extension-privacy.html

## Changes in 1.2.0

- Approval window shows `Network fee: 0.00025 ANET (25,000 ANTS)` for signed actions
  whose payload carries `network_fee_ants`, and the fee of every transfer.
- Transfers default to the fixed 25,000 ANTS fee when `GET /network/fee` reports it
  active, else the legacy 1,000 ANTS (an old node answering 404 counts as inactive).
  The fee stays a signed field; a page may still pass `feeAnts` explicitly. The
  popup's Send screen uses the same rule.
- `signAction` signs the payload exactly as the page passed it (pages add
  `network_fee_ants` on fee routes).
- Action nonces are strictly increasing per wallet (`max(now, last + 1)`, persisted
  in extension storage). Transfers requested without a nonce use the account's
  `next_nonce` from the L1, as the L1 requires sequential transfer nonces.

## Files

| File | Role |
|------|------|
| `manifest.json` | MV3 manifest |
| `popup.html/.js/.css` | Wallet UI (create/import/unlock, networks, balances, send/receive, swap, sites, settings) |
| `theme.js` | Light / dark theme before the page paints |
| `background.js` | Service worker: routes dapp requests (ANET and EVM), opens approval windows, auto-lock |
| `content.js` | Relays page ↔ worker |
| `inpage.js` | `window.anet` and the EIP-1193 / EIP-6963 provider (page world) |
| `approve.html/.js` | Approval window; ANET requests (signing happens here) |
| `approve-evm.js` | Approval window for BNB Smart Chain / Ethereum requests |
| `lib/anet-wallet.js` | ANET key derivation + signing (shared with the site) |
| `lib/keyring.js` | The EVM account, the encrypted phrase and the unlocked session |
| `lib/evm-core.js` | Chains, fixed RPCs, method allowlist, request checks, decoding |
| `lib/swap.js` | Swap on BNB Smart Chain: the pinned fee router, quotes, paths, calldata, exact approvals |
| `lib/kyber.js` | Swap on the KyberSwap networks: quotes with the A Network fee, built transactions checked against the pinned router, exact approvals |
| `p2p.js` | P2P market screens (the app only): Buy, Sell, My trades, Recover, the confirm screen |
| `lib/p2p.js` | P2P rules (the DEX page's `dex-p2p.js` checks) and the trade records of Recover |
| `lib/p2p-i18n.js`, `lib/p2p-i18n-<code>.js` | The P2P words: the engine and English catalog, and one file per language (also loaded by the DEX page's P2P tab) |
| `lib/evm-history.js` | The EVM transactions this wallet sent (on this device) and the network's history from A Network's RPC, merged for Activity |
| `lib/assets.js` | All Networks: Manage assets' choices (checked when read), values from verified prices on mainnets only, the list's order, the balances kept |
| `icons/all-networks.svg` | The All Networks mark of the selector |
| `icons/chain-<id>.svg`, `icons/chain.svg` | Network logos (BNB Smart Chain, Ethereum), and the generic one for the others |
| `vendor/ethers-6.17.0.umd.min.js` | Vendored ethers (MIT, `vendor/LICENSE-ethers.md`) |
| `store/`, `STORE_LISTING.md` | Chrome Web Store images and listing text (not in the package) |
| `lib/network-fee.js` | Reads `GET /network/fee` and formats the fixed network fee |
| `lib/wallet-fee.js` | The ANET Core Wallet fee: its address, amount, the cost of a send and the fee memo |
| `icons/tokens/` | Official BNB, ETH, USDT and USDC logos (copies of the DEX's `assets/img/tokens`) |
| `lib/vesting.js` | Spendable and locked ANET of an account (AIP-2) |
| `vendor/anet-crypto.bundle.js` | Vendored `@noble` secp256k1 / sha256 / ripemd160 |

## Security

- Private keys and the recovery phrase are encrypted at rest and only decrypted in
  memory to sign. While unlocked, the password-derived key stays in
  `chrome.storage.session` (memory only, not readable by web pages or content scripts)
  until auto-lock or Lock.
- The background service worker never uses a key; signing happens in the popup
  or the approval window, which own the encrypted vault.
- Only the **public addresses** are mirrored into extension storage so the worker
  can answer read requests. Sites see an address only after you connect them.
- The balances kept for All Networks (`acw:balances`) are public on-chain data of the wallet's own addresses; they are
  cleared with the wallet (Remove wallet). Reading them sends only public addresses, to A Network's relay and node.
- Update `lib/anet-wallet.js` / `vendor/` by re‑copying from the website whenever
  they change, so the derivation stays in lockstep with the L1.
