# A Network White Paper: Version 6.1 Changelog

**Published:** 19 December 2026 · **Supersedes:** Version 6.0 (19 December 2026, sealed at Layer 1 block 50,073)
**Document:** <https://a-network.net/whitepaper.html> · Markdown source: [WHITEPAPER_v6.1.md](WHITEPAPER_v6.1.md) · PDF: [WHITEPAPER_v6.1.pdf](WHITEPAPER_v6.1.pdf)
**Layer 1 seal:** pending. The SHA-256 digest of the published page is recorded in a `ProtocolUpdate` record after publication and listed in [whitepaper-seal.json](../whitepaper-seal.json). Version 6.0 stays online byte for byte as [whitepaper-v6.0.html](../whitepaper-v6.0.html) (SHA-256 `26c33727fdfcb4b68892652c9ff84ce8388456cf2e2191149abe2d2899a240d3`).

Version 6.1, Platform Separation and Production Release, states which platform does what. The A Network app 1.0.142 (build 214) mines, holds the Mainnet Wallet and signs sign-ins and transfers; trading, purchases and payments are website services, signed with the ANET Wallet browser extension or ANET Core. Version 6.1 changes no consensus rule and followers need no update: the activation hold for unconfirmed wallets is a producer policy of ANET Core 0.10.1. AIP-3 (block 53,000), AIP-4 (block 58,000), and AIP-5 and AIP-7 (block 60,000) keep their heights.

## A. Structure

- New Section 3, A Network Ecosystem Architecture and Platform Responsibilities, between Network Vision and Philosophy (Section 2) and Layer 1 Architecture (now Section 4). Sections 3 to 33 of Version 6.0 are Sections 4 to 34 in Version 6.1; every cross-reference in the paper is renumbered.
- Anchors are unchanged, so links into the paper keep working (for example `#ants`, `#seal` and `#archive`). New anchors: `#platforms` (Section 3), `#contracts` (its table of contracts and addresses), `#activation-hold` (Section 15) and `#p2p-market` (Section 22).
- Contents: new entry "3. Ecosystem and Platform Responsibilities". Section 15 is now "Migration Wallet Retirement and Legacy Wallet Recovery" and Section 33 "Version 6.1 Changelog".
- At a glance: new rows Activation hold and Platforms. The P2P market row moves from Built, not live to Scheduled; the NFT Identity row states the price by registration time; the Mining rewards row adds the confirmed wallet and the first activation at block 49,996. The Scheduled label also covers a deployed service that depends on a released node version.
- The changelog inside the paper lists the changes of Version 6.1 only. The Version 6.0 changelog stays in [CHANGELOG_v6.0.md](CHANGELOG_v6.0.md) and in the archived page.
- Archive: Version 6.0 is added as `whitepaper-v6.0.html`, the exact bytes sealed at block 50,073.
- The four Version 6.0 charts are used unchanged. The caption of Figure 1 points to Section 3.

## B. Platform separation (Section 3)

- The A Network app for Android and iOS, version 1.0.142 (build 214): mining sessions; the Mainnet Wallet (Send and Receive of ANET (L1); spendable, vesting and restricted balances; history; recovery and the wallet repair guide); the phone node (ANET Core follower 0.10.0); sign-in approvals (ANET Auth wallet proof); approving the NFT Identity claim signature, which is free; ANRC-20, `.ant` name and Creator NFT transfers and `.ant` name settings.
- The app signs only eight kinds of website request: `anet_auth_wallet_proof`, `nft_identity_claim`, `anrc20_transfer`, `ant_register`, `ant_transfer`, `ant_set_resolver`, `ant_set_primary` and `cnft_transfer`. Any other is refused: "This app signs sign-ins and transfers. Trading, purchases and minting are signed with the ANET Wallet browser extension or ANET Core."
- The app has no trading, swap, bridge, P2P market, NFT purchase or minting, PI payments, DEX pages, web search or free address bar. Its in-app browser does not load the commercial pages of a-network.net (the DEX, NFT Identity, the Marketplace, the NFT gallery, names, PI orders, the fund and the Member Portal) or exchange and trading sites; it shows "Not available in the app".
- The website (a-network.net): the NFT Identity portal (Sign in → Pay → Create → Done) and profile badges, the DEX, the P2P market, PI payments, the explorer, the guide and the policies.
- ANET Core (the desktop and server node, and the phone node in the app) verifies every block. ANET Core and the ANET Wallet browser extension sign trading and purchase actions.
- Transfers and trading: sending ANET (L1) from wallet to wallet is a transfer, which the app performs; buying, selling, swapping and paying are website services.
- Two new tables: the contracts and addresses (wANET, AnetBridgeVault, AnetAtomicSwap v2, AnetFeeRouter, the EVM Reserve Treasury, the Pi Mainnet receiving wallet and the retired AnetAtomicSwap v1) and the fees by platform.
- Related updates: the wallet table and the app's "Confirm wallet" banner (Section 12), the phone node (Section 13), native transfers (Section 20), outside investors (Section 22), Creator NFTs and the list of applications (Section 27), known limitations (Section 29).

## C. Legacy wallet recovery and the activation hold (Sections 8, 15 and 28)

- An account is held when its Mainnet Wallet is not confirmed: the server cannot read the encrypted copy of its recovery phrase, the wallet is not a signing wallet, it is a legacy wallet held on the phone, or it is a migration wallet.
- While an account is held, Layer 1 does not activate its mining rewards and does not count it as a validator. Its sessions are kept and nothing is lost; activation follows when the wallet is confirmed with the app's wallet repair guide (confirming the phrase, a phone backup, a restore or a replacement wallet). The app shows a banner with "Confirm wallet".
- ANET Core 0.10.1 on the producer enforces the hold, as a producer policy; followers needed no update. The hold was applied on 19 December 2026 to 69,680 of the 160,200 accounts scanned.
- A held account may switch to a new wallet, and so may any account under 1,000 sessions. Once Layer 1 can credit an account, its wallet can no longer be re-pointed. This replaces the Version 6.0 wording that an account is never re-pointed once it has 1,000 counted sessions.
- The hold is stated wherever activation and validators are described: Sections 1, 5, 6, 8, 12, 13, 15, 28, 29 and 31, At a glance, the roadmap and the glossary.

## D. P2P market (Sections 3 and 22)

- On the P2P tab of the website DEX, ANET (L1) trades for USDT, USDC or wANET (BNB Chain) by atomic swap. The buyer locks the payment in AnetAtomicSwap v2 under sha256(secret); the seller locks the ANET on Layer 1 under the same hash (AIP-5); the buyer claims by revealing the secret; the seller is then paid, by the keeper or the website.
- The market opens at Layer 1 block 60,000, when AIP-5 activates. Before that block the backend refuses purchases and the website keeps the tab closed. Status: Scheduled (Version 6.0: Built, not live).
- Fee: 0.25% of the payment, paid by the buyer on top; the seller receives the full price. It is kept only when a trade completes, and a refund returns everything. It accrues in the contract, and anyone can send it to the EVM Reserve Treasury (`sweepFees`). The fee and the treasury are fixed in the contract, which has no owner and no administrator and allows at most 1%.
- AnetAtomicSwap v2: `0x674b4843193178e9b449aebdddd86b43eab763a5`. AnetAtomicSwap v1 (`0xe3a4898d6a0e92e9f3c1017ed8874e565340d3e5`, deployed on 19 December 2026, no fee) was never used and is superseded by v2.
- The keeper `0xf852f29af6b77effca774f33d31363e4d4dde775` pays the BNB gas for claims and refunds; it can only pay a lock's own recipient or sender. The website pays only into the published contract and checks its fee on-chain.

## E. DEX interface fee (Sections 3 and 23)

- 0.875% of the input on BNB Chain and Ethereum, paid to the EVM Reserve Treasury. On BNB Chain the fee is taken atomically inside the swap by AnetFeeRouter (`0x3eb86b47c570773f55476432ac8fdf9ec9cc9774`) and is never charged on a failed swap. 0.87% of the output on Solana (Jupiter). Pool fees go to liquidity providers.
- Version 6.0 said that AnetFeeRouter was not deployed and that the fee was collected before the swap on BNB Chain and Ethereum. That collection before the swap now applies to Ethereum only.

## F. NFT Identity (Section 26)

- One-time price: 20 PI for accounts registered before 1 January 2027, 00:00 UTC, and 40 PI for accounts registered from then on. The server sets it from the account's registration time and the portal shows it before payment; existing orders keep their amount. Badges are unchanged: Blue 5 PI and Gold 10 PI per 30 days.
- Policies: NFT Identity Terms `nft-terms-2026-12-19` and NFT Payment and Non-Refundable Policy `nft-payment-2026-12-19`.
- Sold on the website (Sign in → Pay → Create → Done), not inside the mobile apps. The app approves the claim signature, which is free.

## G. Limitations stated (Sections 3, 15, 29, 31 and 32)

- App store policies may require an organization developer account and licences in some countries. This is a matter for the owner and legal review.
- Five accounts whose recovery phrase exists only on the phone, with a legacy wallet, cannot clear the hold in app 1.0.142. A proof-of-key path is planned for the next app version.
- AnetAtomicSwap v2 and AnetFeeRouter are verified on BscScan and tested, but not externally audited.
- One account's legacy-address funds must be migrated before block 58,000 (AIP-4).

## H. Correction of record

1. The roadmap of Version 6.0 still listed fees paid from locked coins as an open question. The owner kept AIP-2's rule on 19 December 2026, as Section 16 of Version 6.0 (Section 17 of Version 6.1) states; the row is removed.

## I. What did not change

The 21,000,000 ANET (L1) maximum native supply; zero native premine and zero native founder allocation; 100% mining-based native issuance; the emission and halving schedule; six-hour sessions; the 1,000-session rule; the vesting schedule; the 25,000 ANTS network fee; the one-way bridge; the separation of ANET from wANET; the fixed wANET supply; the badge prices; the governance rules; every existing balance. No supply is created by bridging or by fees. Fees are service charges paid in other assets; they are not interest, dividends, profit shares or yield.

## J. Sources of the new facts

| Fact | Value | Source |
|---|---|---|
| App version and scope | 1.0.142 (build 214); eight website requests; the refusal message; the pages not loaded | anet-mobile-app `my_app/pubspec.yaml`, `my_app/lib/sign_request_page.dart`, `my_app/lib/commercial_links.dart` |
| Activation hold | Producer policy of ANET Core 0.10.1; followers need no update | anet-chain tag `v0.10.1` and its `FREEZE.md` entry of 19 December 2026 |
| Accounts held | 69,680 of 160,200 accounts scanned, 19 December 2026 | Backend flag `users.l1_activation_hold`, set on 19 December 2026 |
| P2P opening | Purchases refused before Layer 1 block 60,000 | Backend `/p2p`; AIP-5 height in anet-chain `src/htlc.rs` |
| P2P fee | 0.25% (`FEE_BPS` 25), at most 1% (`MAX_FEE_BPS` 100), fixed `TREASURY`, `sweepFees` | `contracts/src/AnetAtomicSwap.sol` (v2) |
| AnetAtomicSwap v2; AnetFeeRouter | `0x674b4843193178e9b449aebdddd86b43eab763a5`; `0x3eb86b47c570773f55476432ac8fdf9ec9cc9774` | BscScan (verified source) |
| AnetAtomicSwap v1 | `0xe3a4898d6a0e92e9f3c1017ed8874e565340d3e5`, BNB Chain block 140,305,941, no fee | `contracts/ATOMIC_SWAP.md` |
| NFT Identity price | 20 PI before 1 January 2027, 00:00 UTC; 40 PI from then on | `nft-identity-terms.html` (nft-terms-2026-12-19), `nft-payment-policy.html` (nft-payment-2026-12-19), `assets/js/identity-portal.js` |

Figures at a block are fixed in the paper. Live figures are on <https://a-network.net/tokenomics/> and <https://a-network.net/reserves.html>.
