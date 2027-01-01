# Website notes

Technical notes on the website pages and their scripts, moved verbatim from the previous `README.md` (December 2026). File paths in backticks are relative to the repository root.

## Website And Legal Pages

Public pages live in the repository root (served via GitHub Pages / CNAME). They share one design system,
derived from the NFT Identity portal: `assets/css/anet-ui.css` (tokens, app bar, hero, cards, buttons, inputs,
tables, (i) popovers, footer) with `assets/js/anet-ui.js` (popovers, the phone menu and `AnetUI.balances`, the
spendable and locked ANET of a wallet under AIP-2, tested in `tests/frontend/vesting.test.mjs`),
`assets/css/anet-doc.css` for policies and support pages, and `assets/js/anet-viewer.js`, the full-screen
zoom viewer used by the portal, the gallery and profiles. Explanations live behind (i) popovers rather than
in the page. Light and dark: `assets/js/theme-init.js`, loaded in every page's `<head>` (on the sealed
whitepaper pages by `anet-ui.js`), applies the saved or system theme to `<html data-theme>` and adds the switch
to the app bar; the dark tokens are in `anet-ui.css`, and the choice (`anet-theme`) is shared with the wallet
site (tests in `tests/frontend/theme.test.mjs`). On phones (checked at 320 to 430px and 768px, light and dark) no
visible text is under 13px and tap targets are at least 40px: `.tap-link` (anet-ui.css) gives a stand-alone text link
its 40px hit area without moving it, a link that is the whole content of a `.chips` item fills the chip, and wide
tables, code blocks and charts scroll sideways inside their card rather than shrinking their labels.

- `index.html` — Main website
- `dex.html` — DEX: on-chain **Trade** terminal (BNB Chain / Ethereum / Solana) + native Layer 1 AMM tabs; a **Cross-chain** tab (`assets/js/dex-rango.js`) embeds the Rango Exchange widget in a sandboxed frame with the 0.875% interface fee as Rango affiliate fee to the EVM Reserve Treasury, hidden until a production Rango API key and affiliate code are set (tests in `tests/frontend/dex-rango.test.mjs`)
- `domains.html` — `.ant` names on Layer 1: search, register, manage, trade and verify
- `identity/` — NFT Identity portal: "Continue with A Network" sign-in, payment by direct PI transfer on Pi Mainnet to A Network's wallet with the order's exact amount or 10-digit memo, confirmed automatically from Pi Mainnet records, then the design (official theme or own artwork) and wallet-signed claim (NFT Identity 20 PI one time; badges Blue 5 PI / Gold 10 PI per 30 days, no auto-renewal; purchases on the website only), status and badges, public Layer 1 authenticity check (`assets/js/identity-portal.js`, tests in `tests/frontend/identity-portal.test.mjs`)
- `nft.html` — NFT Identities gallery: every NFT Identity sealed on Layer 1 (`GET /nft-identity/gallery`), newest first, with zoomable artwork (shared full-screen viewer `assets/js/anet-viewer.js`), search by name, ID or wallet, Blue/Gold badges and Layer 1 verify links (`assets/js/nft-gallery.js`, tests in `tests/frontend/nft-gallery.test.mjs`). `nft-marketplace.html` (the old NFT Marketplace URL) redirects to the Marketplace
- `marketplace/` — Marketplace for Creator NFTs (anet-chain `docs/CREATOR_NFT_SPEC.md`, from Layer 1 block 45,000): listings with zoomable artwork, token details, My NFTs (owned and created), publishing (artwork upload to `api.a-network.net/creator-nft/artwork`, then a signed `cnft_mint`), listing, re-pricing, cancelling, sending and buying at the exact listed price. Every action is a signed `action-v1` envelope from the ANET Wallet extension or approved in the A Network app (ANET Auth client `anet-creators`); metadata is shown only when it hashes to the token's `metadata_hash` (`assets/js/marketplace.js`, tests in `tests/frontend/marketplace.test.mjs`). Terms: `marketplace-terms.html`
- `profile.html?wallet=ANET…` — public profile: the wallet's sealed NFT Identity (as profile picture and zoomable card), its Blue/Gold badge and, when public, its mining sessions, settlements, rank and colony code (`assets/js/profile.js`, tests in `tests/frontend/profile.test.mjs`)
- `nft-identity-terms.html` — NFT Identity Terms and Conditions (`nft-terms-2026-12-03`)
- `nft-payment-policy.html` — NFT Payment and Non-Refundable Policy (`nft-payment-2026-12-03`)
- `badge-policy.html` — Digital Identity and Profile Badge Policy (`badge-2026-12-03`)
- `whitepaper.html` — Official Whitepaper v4.9 (December 2026)
- `privacy.html` — Privacy Policy (`privacy-2026-12-03`)
- `terms.html` — Terms of Service
- `delete-account.html` — Account Deletion instructions
- `developers/` — Developer hub ([below](#developer-hub-developers))
- `app-ads.txt` — AdMob publisher verification

Public URLs:

- `https://a-network.net/`
- `https://a-network.net/dex.html`
- `https://a-network.net/domains.html`
- `https://a-network.net/identity/`
- `https://a-network.net/nft-identity-terms.html`
- `https://a-network.net/nft-payment-policy.html`
- `https://a-network.net/badge-policy.html`
- `https://a-network.net/whitepaper.html`
- `https://a-network.net/privacy.html`
- `https://a-network.net/terms.html`
- `https://a-network.net/delete-account.html`
- `https://a-network.net/developers/`
- `https://wallet.a-network.net/` (the official wallet website; also mirrored at `https://a-network.net/wallet/`)
- `https://testnet.a-network.net/` (the public Layer 1 testnet API, `anet-testnet-1`)

## Developer hub (developers/)

Six static pages for developers, in the site chrome (`anet-ui.css`, the shared app bar and footer, light and dark):
`index.html` (network facts and paths by level: First time, Beginner, Expert, Pro), `quickstart.html` (read a
balance, list blocks, watch a transaction, in curl and JavaScript), `api.html` (every public route of ANET Core
0.11.1 `src/rpc.rs`, with parameters, an example request and the live response, trimmed; the signed write routes in
one table), `sdk.html` (TypeScript SDK, signing format and test vector, ANET Core Wallet: `window.anet` and
EIP-1193 with EIP-6963), `tokens.html` (ANRC-20, `.ant` names) and `nodes.html` (follower node, exchange integration,
AIPs and the security model). `assets/css/developers.css` styles them; `assets/js/developers.js` adds a Copy button to
every code block. AnetScan's API link and every footer ("Developers") point here; `whitepaper.html` gets the footer
link with the next sealed version (`AFTER_WHITEPAPER_SEAL` in `tests/frontend/site-chrome.test.mjs`).

Two sentences are written once each (`tests/frontend/developers.test.mjs`):

- **CORS:** `#cors-rule` in `api.html`: since ANET Core 0.11.1 any website can call the public GET routes; signed POST
  routes keep the website-only rule. Its (i) tip lists the routes that stay website-only.
- **SDK install:** `#sdk-install` in `sdk.html` builds `@a-network/anet-sdk` from the repository. After the first npm
  release (tag `sdk-v*` in anet-chain), replace it with `npm i @a-network/anet-sdk` (the comment above it says how).

Responses on the pages were read from `https://explorer.a-network.net` on 21 December 2026 (blocks 50,712 to 50,746).

## Wallet website (wallet/)

The official wallet website: 23 static pages (Home, Download, Features, Supported Networks, Buy, Sell, Swap, Send, Receive, Portfolio, ANET Pay, Virtual Card, Digital Accounts, Merchant Services, Developer Portal, Security Center, Quantum Security, Fees, Supported Countries, Support, Legal Center, Release Notes, Status). Live at `https://wallet.a-network.net/` (Render static site `anet-wallet`) and also served at `https://a-network.net/wallet/` with the rest of the site using relative links.

- **Design and safety:** the tokens of `assets/css/anet-ui.css` plus a dark theme (`wallet/assets/css/wallet.css`), the official logo copied to `wallet/assets/img/`, and the (i) popovers of `assets/js/anet-ui.js` re-implemented in `wallet/assets/js/wallet-ui.js`. No third-party scripts, and no inline scripts, styles or event handlers: every page sends a meta Content-Security-Policy, and a page's `connect-src` lists exactly the hosts its script reads. Scripts write text with DOM APIs only.
- **Availability labels:** Live, Built, not live, Planned and Needs approval, with the reason behind an (i). A service is Live only when code in this repository or a released ANET Core does it today. Buy, Sell, ANET Pay, Virtual Card, Digital Accounts and Merchant Services are Needs approval and are not switched on.
- **Network registry:** `wallet/assets/networks.json` lists ANET (L1) and 34 other networks with chain IDs, native currencies, explorers, logos (source URL and license), a verification status and capability flags (`view`, `send`, `receive`, `swap`, `sign`). A flag is true only with `file:line` evidence in the record's `evidence` field; `wallet/assets/js/networks.js` renders the Supported Networks page from it. Logos are CC0 icons from `spothq/cryptocurrency-icons` at a pinned commit, the official A Network logo, or a neutral placeholder.
- **Status page:** two read-only GET checks from the browser (`https://explorer.a-network.net/health` and `https://anet-private-mainnet.onrender.com/node/status`), with "Data unavailable" on failure. Since ANET Core 0.11.1 the explorer answers `/health` to any origin, so the check also works on the subdomain.
- **Download page:** static links to the GitHub release pages, upgraded by `wallet/assets/js/download.js` to the assets of the latest `anet-chain` release (`api.github.com`).
- **Fees page:** only fees that exist, quoted word for word from `whitepaper.html` (v6.2) and found in the code.
- **Tests:** `tests/frontend/wallet-site.test.mjs` checks the registry schema and evidence lines, logos and SVG sanitising, that every link resolves, the CSP and the absence of inline handlers, the (i) popovers, the availability labels, that every quotation is word for word from a published document, and the status endpoints.

## On-Chain Trade Terminal (dex.html → Trade)

The Trade tab is a self-custody, exchange-style terminal. Nothing is custodial:
every swap is signed in the user's own wallet and settled on a public venue
(PancakeSwap V2 on BNB Chain, Uniswap V2 on Ethereum, Jupiter on Solana).
A Network's **only** revenue is an interface fee on the swap input, paid to the
treasury inside the same flow as the swap.

| Network | Venue | Interface fee | How it is collected |
|---|---|---|---|
| BNB Chain / Ethereum | PancakeSwap V2 / Uniswap V2 | 0.875 % of input | **Atomic** via `AnetFeeRouter` once deployed (fee → treasury and DEX swap → user in one tx; a failed swap pays no fee). Until then: the swap is simulated with `eth_call`, the fee transfer is sent and confirmed, then the swap is sent. |
| Solana | Jupiter | 0.87 % (Jupiter accepts whole bps) | In-swap via `platformFeeBps` + `feeAccount` = the treasury's token account for the output mint. If that account does not exist yet the fee is **waived and shown as waived** (Jupiter would otherwise fail the swap). |

Treasury wallets (hard-coded in `assets/js/dex-onchain.js` → `FEE`):

- EVM (every EVM chain): `0x4F7219FB43289DFB58CEe363DED15CeD19670A91`, the company revenue treasury. The BNB Chain
  AnetFeeRouter of 19 Dec 2026 keeps paying its immutable treasury `0x9C7C1058fdc9b710f688ECb7562924D9AE771417`
  (`ROUTER_TREASURY`), whose key holder sweeps the fees on to the company revenue treasury.
- Solana: `7j33RFPkNvaKsPuz2qJ5SzwiwXA4iL12ujqM4g2tRLEz`

Files:

- `assets/js/dex-terminal.js` — layout + market data (markets list, candlestick chart, on-chain
  trade tape from the ANET/WBNB pair's `Swap` events, exact constant-product depth ladder,
  Binance/CoinGecko reference data for majors). No wallet access.
- `assets/js/dex-onchain.js` — wallets, order ticket, quoting, fee engine, liquidity, Solana.
- `contracts/src/AnetFeeRouter.sol` — immutable, ownerless fee-on-top forwarder (no pause,
  no setters, no admin withdraw; `sweep()` can only pay the treasury).
- `tests/frontend/` — Node test harness for the browser modules (`node --test 'tests/frontend/*.test.mjs'`).
- `rpc-proxy/` — read-only JSON-RPC relay deployed as its own Render service (`cd rpc-proxy && npm test`).

## Wallet pages and their CSP (dex.html, domains.html)

Both pages hold the web keystore (`assets/js/anet-wallet.js`), so their Content Security Policy is strict:
`script-src 'self'` (no inline `<script>`, no `on*=` attributes, no `javascript:` URLs) and a `connect-src` that
names every host their scripts call (`tests/frontend/wallet-pages-csp.test.mjs` enforces both).

- `dex.html` wires clicks with `data-click="name"` (argument in `data-arg`); `assets/js/dex.js` runs the name from
  `CLICK_ACTIONS` through one delegated listener, also for markup it renders. Add a handler there, never an
  `onclick`. Input, change, submit and key handlers of the static markup are bound with `onElement(...)` in the
  same file.
- A new host (a `fetch`, an RPC fallback) needs its origin in `connect-src` of the page that loads the script,
  or the browser blocks it. Hosts today: the A Network node, API and relay; the BNB Chain, Ethereum and Solana
  RPC fallbacks of `anet-rpc.js`; Jupiter, DEX Screener, CoinGecko and Binance market data.
- The DEX's "Advanced: RPC endpoint" only accepts a node whose origin is listed in `connect-src` (the official
  node today); a stored override for any other host is ignored.

## Proof of Reserves (reserves.html)

Phase 4 first deliverable. `reserves.html` + `assets/js/reserves.js` read the published
addresses from public chains in the visitor's browser (no backend, no self-reported numbers):

- EVM reserve treasury `0x9C7C1058fdc9b710f688ECb7562924D9AE771417` on BNB Chain and Ethereum
- Company revenue treasury `0x4F7219FB43289DFB58CEe363DED15CeD19670A91` on BNB Chain (`REVENUE_TREASURY`)
- Solana treasury `7j33RFPkNvaKsPuz2qJ5SzwiwXA4iL12ujqM4g2tRLEz` (shows which Jupiter fee token
  accounts are initialized)
- Bitcoin reserve treasury `bc1qrqunzzv8dsr5dxdrlq5gcex93rh7w0tqawfhf4` via Blockstream Esplora
  (unfunded until a funding transaction is published; BTC market stays disabled)
- Bridge vault `0x3143…8B49`: balance + `totalReleased` against the published founder escrow,
  `Released` events, signer policy, caps, pause state
- Interface fee revenue ledger: every ERC-20 `Transfer` into the treasury since the vault deploy
  block, aggregated per sender (known fee origins labeled), valued at today's prices
- Supply invariants from the L1 API and the BEP-20 contract; SHA-256 of the live whitepaper

Invariant checks render green/red; an unreachable source renders as "unavailable", never as a
failure. Tests: `tests/frontend/reserves.test.mjs` (selectors verified against keccak256, decoding
against ethers-encoded logs, reconciliation semantics incl. the live mainnet figures).

### RPC failover (assets/js/anet-rpc.js) and the relay (rpc-proxy/)

`reserves.js` and `dex-onchain.js` read chains through the shared client `assets/js/anet-rpc.js`
instead of one hard-coded provider. Each chain has an ordered endpoint list:

| | 1 | 2 | 3 |
|---|---|---|---|
| reads (`eth_call`, balances, Solana) | Ankr (project key) | **relay** `rpc.a-network.net` | public CORS nodes (bsc-dataseed, publicnode, dRPC, 1rpc, …) |
| archive history (`eth_getLogs` over 32M blocks) | **relay** (cached, stale-while-error) | Ankr directly | — (public nodes cap ranges or refuse archive data) |

A node that cannot be reached from the visitor's network (regional TLS interception —
`ERR_CERT_COMMON_NAME_INVALID` on `rpc.ankr.com` was the November 2026 incident — DNS blocks, rate
limits, outages) is failed over and demoted for 60 s; nodes in cooldown are re-probed with a 5 s
budget so an outage costs seconds, not a minute per call. A genuine call error such as an
`eth_call` revert is surfaced at once. Solana falls back from the indexed `getTokenAccountsByOwner`
(blocked on public nodes) to `getMultipleAccounts` on the treasury's associated token accounts.

**The relay** (`rpc-proxy/server.js`, zero dependencies, its own Render web service without a disk,
see `rpc-proxy/README.md` and the root `render.yaml`) forwards the allow-listed read-only methods to
the provider from our own domain and TLS, fails over across its upstreams server-side, and caches
each immutable `eth_getLogs` range: fresh for 10 min, **served stale for up to 24 h when every
upstream is down**. The client cuts long scans at a 20,000-block boundary (~2.5 h on BNB Chain) so
every visitor shares one cache entry, and fetches the short live tail separately; if only the tail
fails, the page still shows the complete history up to the cut and says which recent blocks are not
scanned yet (`allowPartialTail`). The relay is never a dependency: when it is unreachable the page
behaves exactly as before it existed, and a relay whose upstream is down (HTTP 502) is kept in
rotation because it may still hold the cached history. Verified end to end in a browser with the
real relay: Ankr blocked → 9/9 checks via the relay; Ankr blocked *and* the provider dead behind the
relay → 9/9 checks with the ledger and release list from the stale cache plus the partial-tail note;
relay and Ankr both blocked → the pre-relay behaviour (7/7, history unavailable, nothing red).

The reserves page prints the node that answered each chain, and the history node, in its network
bar. Tests: `tests/frontend/anet-rpc.test.mjs` (client), `cd rpc-proxy && npm test` (relay, mock
upstreams, no network).

### App download links (assets/js/app-download.js)

Every public page carries the store listings — App Store
`https://apps.apple.com/us/app/a-network/id6770665448` and Google Play `com.anetwork.app` — in one
place: `assets/js/app-download.js`. A nav/CTA link marked `data-app-download="auto"` sends iPhone
and iPad visitors to the App Store and Android visitors to Google Play; other devices get both
links side by side. `data-app-open="anetwork://…"` tries the installed app first and falls back to
the right store. Footers carry the two badges, every page has the `apple-itunes-app` Smart App
Banner meta, and `site.webmanifest` lists the native apps as `related_applications`.

Operator follow-ups: publish the Bitcoin treasury on the L1 node as well (`/network/treasury`
currently returns `null` for it; see the env vars in `anet-chain/src/rpc.rs`
`get_treasury_configuration`: set `ANET_L1_BITCOIN_TREASURY_ADDRESS=bc1qrqunzzv8dsr5dxdrlq5gcex93rh7w0tqawfhf4` and, once funded, `ANET_L1_BITCOIN_PROOF_TXID`), and seal the whitepaper digest on L1 (see below).

## Bridge tab (export ANET L1 → wANET on BNB Chain)

`dex.html → Bridge` is wired to the production L1 export API (one-way policy, whitepaper v4.4):

- `POST /bridge/burn` with a wallet-signed `bridge_burn` action burns native ANET on L1;
  the live `AnetBridgeVault` (`0x31438362a7667ce5559500023D025c7c14168B49`) releases the same
  amount of wANET on BNB Chain through its M-of-N EIP-712 signer set.
- The page shows the real eligibility (1,000 sessions, vesting lock, 10,000 ANET per-tx cap,
  validator fee), live vault balance, release polling (`GET /bridge/burns/:id`) and the wallet's
  export history (`GET /bridge/burns/by-sender/:address`).
- The L1 endpoint sits behind the operator switch **`ANET_BRIDGE_BURN_ENABLED`** on the node.
  The tab probes it and renders **Live / Gated / Offline** honestly; the form unlocks by itself
  the moment the operator enables the switch — no front-end redeploy needed.
- Inbound bridging (any chain → L1) is permanently disabled; other spokes (Ethereum, Solana)
  need the audited mint-burn portal (`docs/PRODUCTION_LAUNCH.md`) and are not offered.

Operator go-live (per `contracts/AUDIT_BRIDGE_2026-05-24.md` §3.3): run the vault signer set and
relayer, complete one canary export, then set `ANET_BRIDGE_BURN_ENABLED=true` on the L1 node.
Code: `assets/js/dex-bridge.js`; tests: `tests/frontend/dex-bridge.test.mjs`.

### Go-live checklist for the fee engine

1. **Deploy the atomic fee router** (per chain, funded deployer key — see `contracts/hardhat.config.cjs`):
   ```bash
   cd contracts
   FEE_ROUTER_TREASURY=0x4F7219FB43289DFB58CEe363DED15CeD19670A91 FEE_ROUTER_NUMERATOR=875 npm run deploy:feerouter:bsc
   FEE_ROUTER_TREASURY=0x4F7219FB43289DFB58CEe363DED15CeD19670A91 FEE_ROUTER_NUMERATOR=875 npm run deploy:feerouter:eth
   ```
   No key on any machine, BNB Smart Chain only: from the repository root run
   `python3 -m http.server 8000 --bind 127.0.0.1`, open `http://127.0.0.1:8000/tools/deploy-fee-router.html`
   with MetaMask, **Connect wallet**, **Deploy**. The page fixes the arguments (PancakeSwap V2 router
   `0x10ED43C718714eb63d5aA57B78B54704E256024E`, the treasury above, 875), shows them ABI-encoded for
   BscScan verification (single file `contracts/src/AnetFeeRouter.sol`, `v0.8.20+commit.a1b79de6`,
   200 runs, EVM paris, MIT) and reads `router()`, `treasury()`, `feeNumerator()` back from the new contract.
   Paste the new addresses into `FEE_ROUTER` in `assets/js/dex-onchain.js`, bump the
   `?v=` cache-buster on the three DEX assets in `dex.html`, and redeploy. On boot the page
   reads `feeNumerator()` / `treasury()` from the router and refuses to use it if either
   differs from the UI config. A check that gets no answer is retried with back-off (3 attempts),
   and a swap checks again first; while a published router cannot be verified, swaps on its chain
   are blocked with a message (never the two-step flow) and the reason is logged.
   **Done on BNB Smart Chain (19 December 2026):** `0x3eb86b47c570773f55476432ac8fdf9ec9cc9774`
   (block 140,321,303, transaction `0xd96648baad3c772556f815b54825479f00357276db04bdbc66ec0ed7af89f553`),
   deployed from the treasury with the page, verified on BscScan, runtime code identical to the artifact,
   and published in `FEE_ROUTER[56]`. Ethereum has no router yet (two-step fee).
2. **Initialize the Solana treasury fee accounts** (one-time, ~0.002 SOL rent each; any payer):
   open `dex.html` → Trade → Solana, connect Phantom **with the treasury wallet** and click
   *Initialize fee accounts*, or run `AnetDexOnchain.setupSolanaFeeAccounts()` in the console
   while connected with any funded Phantom wallet. Expected accounts:
   wSOL `DNLFjU4yTt2W9HbEj2f5TsYLHGiVV5TCdxopw479AFhZ`, USDC `2cVCwf4beGya6KMJG4wMfp6ufdkdUYoFdrULqDAjwWax`,
   USDT `D9PEa91U4QhiBE72J4dnvoWNpMs8arCJVrtFHGbhws6Q`.
3. Tests: `cd contracts && npm test` (Hardhat, includes `AnetFeeRouter.test.cjs`) and
   `node --test 'tests/frontend/*.test.mjs'` from the repository root (needs `contracts/node_modules`
   and a compiled `contracts/artifacts` — run `cd contracts && npm ci && npx hardhat compile` once).
