<!-- Version-controlled source of https://a-network.net/whitepaper.html, White Paper Version 6.4 (2 January 2027). The web page is the sealed document; this file carries the same text. Charts: ../whitepaper-v6.0-*.svg. -->

# A Network White Paper, Version 6.4

A mobile mining network with its own Layer 1 coin, ANET (L1). Native ANET is issued only by mining, mining rewards stay restricted until they are earned and vested, and unlocked ANET can be held and sent by anyone. From block 66,000 (AIP-8) any wallet can burn its own unlocked ANET, and a burn never makes room for new issuance. The app mines and holds the wallet; trading and purchases are website services. This paper states the rules in force, the status of every feature and how to check each claim.

- **Version**: 6.4 (supersedes 6.3)
- **Published**: 2 January 2027
- **Figures as of**: Layer 1 block 49,912 (19 December 2026, 07:27 UTC) and BNB Chain block 140,220,799, unless stated
- **Chain**: `anet-private-mainnet-1`
- **Native coin**: ANET (L1), 21,000,000 maximum; 1 ANET = 100,000,000 ANTS
- **Separate asset**: wANET (BNB Chain), BEP-20 `0x791055A7d52AA392eaE8De04250497f33807E46A`
- **Live supply figures**: [Tokenomics](https://a-network.net/tokenomics/) and [Proof of Reserves](https://a-network.net/reserves.html)
- **Layer 1 seal**: recorded after publication ([check this page](#the-seal-of-this-paper))

## At a glance

The rules in force on 2 January 2027 and the status of each feature. In this paper **ANET** means **ANET (L1)**, the native coin of A Network Layer 1, unless another label is given. **wANET (L1)** is ANET wrapped one for one on the native DEX, and **wANET (BNB Chain)** is the separate BEP-20 token. The two 21,000,000 figures, for ANET (L1) and for wANET (BNB Chain), are never added together.

| Topic and status | Rule today |
| --- | --- |
| Native supply<br>**Live** | At most 21,000,000 ANET (2,100,000,000,000,000 ANTS), created only by the mining and activation schedule. No founder, developer, private-sale, exchange or administrative allocation and no administrative mint. The 251.89 ANET recorded before the issuance checkpoint of 28 June 2026 is itemized in [Section 30](#30-proof-of-reserves-and-supply-verification). [Section 9](#9-native-anet-tokenomics) |
| Emission<br>**Live** | First 500,000 network sessions: 4,882,812 ANTS each (completed). Then 262,144 ANTS per session, halving every 4,000,000,000 network sessions until 0 at stage 19: at most 20,995,894.06 ANET in total. Stage 0 at block 49,912. [Section 11](#11-mining-emission-and-halving-schedule) |
| Mining sessions<br>**Live** | Six hours by the server clock; one open session per account; at most 4 sessions a day; one phone mines for at most 2 accounts at a time. [Section 7](#7-six-hour-mining-sessions) |
| Mining rewards<br>**Live** first activation at block 49,996 | Pending entitlements in the mining ledger until the account has 1,000 credited sessions; then activated on Layer 1 automatically (Genesis Unlock) once its Mainnet Wallet is confirmed, never more than the rewards recorded on credited sessions. [Section 8](#8-verified-mining-eligibility) |
| Activation hold<br>**Live** 19 December 2026, ANET Core 0.10.1 on the producer | Accounts whose Mainnet Wallet is not confirmed are held: Layer 1 does not activate their mining rewards or count them as validators until the wallet is confirmed with the app's wallet repair guide. Sessions are kept and nothing is lost; 69,680 accounts were held on 19 December 2026. [Section 15](#legacy-wallet-recovery-and-the-activation-hold) |
| Vesting<br>**Live** AIP-2, block 48,000 | Activated coins are locked: 25% unlocks 6 months after the wallet's first activation, then 25% every 3 months (100% at 15 months). Locked coins move only to wallets with 1,000 sessions and keep their unlock dates. [Section 18](#18-genesis-unlock-and-vesting) |
| Circulating ANET<br>**Live** AIP-2, block 48,000 | Any wallet, including one with zero sessions, can receive, hold and send *unlocked* ANET. Receiving ANET grants no sessions, mining rewards, validator seat or vote. [Section 19](#19-circulating-anet-ownership) |
| Network fee<br>**Live** block 44,650 | Exactly 25,000 ANTS (0.00025 ANET) per signed transfer and per signed DEX, bridge, ANRC-20, `.ant` and Creator NFT action, and from block 66,000 per signed native burn. [Section 20](#20-native-p2p-transactions) |
| Block production<br>**Live** signatures required from block 44,677 | One operator-run producer signs every block; ANET Core followers verify every block. Validators receive fees but do not produce blocks. This is not decentralized consensus. [Section 5](#5-actual-consensus-and-block-production-model) |
| Followers derive the fee recipients<br>**Live** block 53,000 | Every node computes the fee-recipient validator set from sealed blocks (AIP-3). On 2 January 2027, 18 wallets were eligible: the 2 bootstrap seats and 16 public ones. [Section 28](#28-governance-and-validator-eligibility) |
| Followers attribute every balance change<br>**Scheduled** block 58,000 | Every balance change must come from a signed, sealed operation; on-chain legacy wallet migrations close (AIP-4). [Section 15](#15-migration-wallet-retirement-and-legacy-wallet-recovery) |
| Atomic swaps and an open native DEX<br>**Scheduled** ANET Core 0.10.0, block 60,000 | Hash time-locked ANET for cross-chain atomic swaps (AIP-5); any wallet may lock its *unlocked* ANET in a swap and trade it on the native DEX (AIP-7). Coins still vesting stay out of the DEX. [Section 23](#23-native-dex-and-liquidity) |
| P2P market<br>**Scheduled** readiness approved 30 December 2026; opens at block 60,000 | Any wallet sells its ANET (L1) for USDT or wANET (BNB Chain) on the website DEX or in the ANET Core Wallet app, settled as an atomic swap with AnetAtomicSwap v2 on BNB Chain. USDC, which the contract also accepts, is not offered for new trades because its issuer can upgrade it. The buyer pays a 0.25% fee on top, kept only when a trade completes. Coins still vesting sell only to buyers with 1,000 sessions. The P2P Testnet lets anyone practise the same steps with test tokens. [Section 22](#22-outside-investor-accessibility) |
| Retired bootstrap seats<br>**Scheduled** AIP-8, ANET Core 0.11.0, block 66,000 | From block 66,000 the network-fee shares of the two bootstrap seats are paid to the owner's signing wallet `ANET467D…9CAA`; the seats stay in the validator list but take no new activation credit. Once, in block 66,000, the seat of the owner's own key is burned and the seat of another member's key is moved whole to that member's signing wallet. [Section 28](#aip-8-retired-bootstrap-seats-and-native-burns) |
| Native burns<br>**Scheduled** AIP-8, block 66,000 | Any wallet can burn its own unlocked ANET with a signed request that pays the network fee. A burn is permanent, and coins still vesting cannot be burned. Cumulative issuance, burns included, never exceeds 21,000,000 ANET, so a burn never makes room for new issuance. [Sections 9](#burns-and-the-issuance-cap) and [30](#burn-records-from-block-66000) |
| Upgrade to ANET Core 0.11.0<br>Required before block 66,000 | AIP-8 is not a soft fork. ANET Core 0.11.0 was released on 20 December 2026; the producer, the standby and the public testnet run 0.12.3, whose changes after 0.11.0 touch only what the producer seals and shows. Every other node must run 0.11.0 or later before block 66,000, expected around early February 2027; the block height, not the date, is what counts. A node on 0.10.x stops at block 65,999 until it is upgraded. The phone node runs ANET Core 0.11.0 from A Network app 1.0.143: Android has 1.0.146, while the App Store serves 1.0.127 until Apple approves 1.0.145. [Section 13](#13-anet-core) |
| Bridge<br>**Live** policy; exports closed | One-way: ANET can leave Layer 1 as wANET (BNB Chain); wANET never becomes native ANET. Exports are closed and the vault is paused. [Section 25](#25-one-way-bridge-policy) |
| Reversible bridge for miners<br>**Draft** research, no height | A miner could bring back up to what that wallet exported (AIP-6). [Section 25](#25-one-way-bridge-policy) |
| wANET (BNB Chain)<br>**Live** | BEP-20 `0x7910…E46A`: 21,000,000 fixed, 18 decimals, owner renounced; a separate asset. [Section 24](#24-native-anet-and-wanet-separation) |
| Platforms<br>**Live** Android app 1.0.146; iPhone app 1.0.145 in Apple's review | The A Network app mines, holds the Mainnet Wallet, runs the phone node and approves sign-ins and transfers; it has no trading, purchases or minting. The DEX, the P2P market, NFT Identity and PI payments are on the website, signed with ANET Core Wallet or ANET Core. [Section 3](#3-a-network-ecosystem-architecture-and-platform-responsibilities) |
| Wallets<br>**Live** **Migration Wallet retired** | One Mainnet Wallet per account. App wallets are made on the phone from app 1.0.137 and are hosted only while A Network holds a copy of their phrase; ANET Core Wallet and ANET Core are self-custody. The Migration Wallet feature is retired; records are kept read-only and nothing was moved. [Sections 14](#14-self-custody-and-hosted-wallets) and [15](#15-migration-wallet-retirement-and-legacy-wallet-recovery) |
| ANET Core Wallet<br>**Live** extension 1.11.0 on the Chrome Web Store, 1.12.0 in review; app 1.5.0 on Google Play, 1.7.0 in review; iPhone in App Store review | A Network's self-custody wallet for ANET (L1) and 11 EVM networks, with the public testnet and 8 EVM test networks when test networks are shown, as a browser extension and an app for Android and iOS: several accounts, sends, swaps, ANRC-20 tokens, full history and P2P trading. From extension 1.12.0 and app 1.7.0 it opens on All Networks: every network's assets in one list, valued only with verified prices. It signs the website's trading, purchases and minting. [Section 3](#anet-core-wallet) |
| Company service fees<br>**Live** 26 December 2026; A Network app from 1.0.145 | A Network LLC's website and wallets charge service fees from spendable ANET: the ANET Core Wallet fee of 25,000 ANTS per send, token transfer, Layer 1 swap, P2P lock, `.ant` registration, Creator NFT publication and ANRC-20 creation or mint, and 0.875% of the input on swaps in ANET Core Wallet. From version 1.0.145, sends in the A Network app pay the same 25,000 ANTS fee. They are rules of the website and the wallets, not consensus rules. [Section 3](#fees) |
| Public testnet<br>**Live** | `anet-testnet-1` runs the mainnet rules and fees on its own chain id at `testnet.a-network.net`; its faucet gives 1 test ANET (100,000,000 test ANTS) per address once every 365 days and 1,000 TUSDT, a test ANRC-20 token, per claim. Its blocks also carry post-quantum signatures (AIP-9), and the P2P Testnet practice market pairs it with BNB Smart Chain's testnet. Test assets have no value. [Section 3](#infrastructure) |
| Account identity<br>**Live** | The email address is the permanent identity of an A Network account and cannot be changed. [Section 16](#16-mainnet-wallet-integration) |
| NFT Identity<br>**Live** | Optional, one per wallet, non-transferable. Paid once on the website: 20 PI for accounts registered before 1 January 2027, 00:00 UTC, and 40 PI for accounts registered from then on; not sold in the mobile apps. Never required to mine or to send, receive or export ANET. [Section 26](#26-nft-identity) |
| Governance<br>**Live** | One qualified account, one vote (verified email, 100 credited sessions, not banned). Protocol rules change only through an AIP and a new node release. [Section 28](#28-governance-and-validator-eligibility) |
| This paper<br>Seal pending | Its SHA-256 digest is recorded on Layer 1 after publication; earlier versions stay online byte for byte. [Section 30](#the-seal-of-this-paper) |

### Status labels used in this paper

| Label | Meaning |
| --- | --- |
| **Live** | Running on mainnet. For a consensus rule, the block height from which every node applies it is given. |
| **Scheduled** | In a released node version (ANET Core 0.9.0, 0.10.0 or 0.11.0), or a deployed service that depends on one, and active from a published future block height approved by the owner. |
| **Built, not live** | Software exists but is not deployed or open to users. |
| **Draft** | A written proposal or research. Not implemented and without an activation height. |
| **Planned** | Intended, not yet specified or built. No date is promised. |
| **Retired** | Withdrawn from active use; its records are kept. |

## 1. Executive Summary

A Network is built from three parts. **Ant Work** is time-based mining in the A Network app: a participant runs six-hour sessions from a phone, with no special hardware and no capital. **A Network Layer 1** is a fixed-function blockchain whose native coin is ANET (L1). **ANET Core** is the node and wallet software with which anyone can verify that chain and hold ANET without an A Network account. A separate token on BNB Chain, **wANET (BNB Chain)**, serves external markets and is accounted for separately.

Native ANET has a hard cap of 21,000,000 and is created only by the mining and activation schedule. There is no founder, developer, private-sale, exchange or administrative allocation and no administrative mint. From block 66,000 (AIP-8) the cap counts every ANET ever issued, burned coins included, so a burn never makes room for new issuance. Mining rewards accrue in the mining ledger as pending entitlements. They reach Layer 1 when the account has 1,000 credited sessions and a confirmed Mainnet Wallet, and then unlock over 15 months.

### What Version 6.4 establishes

- **P2P readiness approved.** On 30 December 2026 the owner approved the readiness of the P2P market. Trading opens by itself once the producer and a follower both report block 60,000, and then stays open; refunds are automatic. ANET Core Wallet users trade without an A Network account, on the website and in the wallet app (Section 22).
- **A practice market.** The P2P Testnet lets anyone rehearse a trade on `anet-testnet-1` and BNB Smart Chain's testnet, with its own keeper, records and sessions and with test tokens from faucets. Nothing on it has value (Sections 3 and 22).
- **All Networks.** ANET Core Wallet 1.12.0 (extension) and 1.7.0 (app) open on one list of every enabled network's assets, valued only with verified prices; test networks stay apart and are never counted (Section 3).
- **The wallet fee in the A Network app.** From app version 1.0.145 a send in the A Network app pays the same 25,000 ANTS fee as ANET Core Wallet, from spendable ANET only. Version 6.3 said that sends in the app paid none (Section 3).
- **Post-quantum blocks on the testnet.** Since 27 December 2026 the public testnet requires every block to carry both its ECDSA signature and an SLH-DSA-SHA2-128s (FIPS 205) signature (AIP-9). Mainnet blocks are unchanged (Section 29).
- **Fee recipients derived by every node.** Since block 53,000 (AIP-3) every node computes the fee-recipient validator set from sealed blocks; on 2 January 2027, 18 wallets were eligible (Section 28).
- **Corrections.** The P2P keeper is `0x6e4429608626ed21d84bf968e530e235a379a780` since its rotation of 19 and 20 December 2026. Since 30 December 2026 the fees set in A Network's own code are paid to the company treasury `0x4F7219FB43289DFB58CEe363DED15CeD19670A91`; the fees fixed in AnetFeeRouter and AnetAtomicSwap v2 still go to the EVM Reserve Treasury (Sections 3 and 22).
- **A company project with company fees.** A Network LLC operates the website and ANET Core Wallet and charges their service fees in spendable ANET: the ANET Core Wallet fee of 25,000 ANTS (0.00025 ANET) on sends, token transfers, Layer 1 swaps, the P2P lock, `.ant` registration, Creator NFT publication and ANRC-20 creation and minting, paid to `ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52` (from app version 1.0.145 also on sends in the A Network app), and 0.875% of the input on swaps in the wallet, the rate MetaMask charges. These are rules of the website and the wallets, not consensus rules: Layer 1 sees ordinary transfers, and no rule of the chain changes (Section 3).
- **Spendable ANET by default.** The website and ANET Core Wallet operate with spendable (unlocked) ANET. Vesting ANET moves only by transfer to a wallet with 1,000 sessions, in the A Network app or ANET Core (AIP-2, Section 18), so it never pays a company fee (Section 3).
- **ANET Core Wallet.** A Network's self-custody wallet runs as a browser extension and as an app for Android and iOS: ANET (L1) and 11 EVM networks, with the public testnet and 8 EVM test networks when test networks are shown, several accounts as in MetaMask, swaps, ANRC-20 tokens, P2P trading and the full history of each network (Sections 3 and 12).
- **Infrastructure.** A read-only RPC relay, `rpc.a-network.net`, serves the wallet's EVM networks through a paid provider; the public testnet `anet-testnet-1` runs the mainnet rules and fees, and its faucet gives 1 test ANET per address once a year and 1,000 TUSDT per claim; the P2P Testnet has faucets for BNB Smart Chain test tokens (Section 3).
- **Retired bootstrap seats.** The two bootstrap validator seats are legacy addresses that can never sign. From block 66,000 (AIP-8, approved by the owner on 20 December 2026) their network-fee shares are paid to the owner's signing wallet. In that block, once, the seat of the owner's own key is burned and the seat of another member's key is moved whole to that member's signing wallet, in records that every node rebuilds and requires (Section 28).
- **Native burns, and a cap that burns never reopen.** From block 66,000 any wallet can burn its own unlocked ANET with a signed request that pays the network fee. Burned ANET never returns, and cumulative issuance, burns included, never exceeds 21,000,000 ANET (Sections 9 and 30).
- **A mandatory upgrade.** AIP-8 is not a soft fork: every node, the phone node in the A Network app included, must run ANET Core 0.11.0 before block 66,000. The release came out on 20 December 2026, and the producer has run it since that day. Android phones have it from A Network app 1.0.143; iPhones get it with 1.0.145, which awaits Apple's review (Section 13).
- **What AIP-8 cannot burn.** AIP-8 burns only what the owner's own key controls. The 251.89021715 ANET of legacy-era issuance stays in the fixed history, and the coins of it held under keys the owner does not hold cannot be burned by the protocol. After block 66,000 the owner commits to burn the 102.29924836 ANET of the owner's signing wallet, whose wANET (L1) was swapped back to ANET on 21 December 2026, with signed native burns (Section 30).
- **Each platform has one role.** The A Network app mines, holds the Mainnet Wallet, runs the phone node and approves sign-ins and transfers. Buying, selling, swapping, paying and minting are website services, signed with ANET Core Wallet or ANET Core (Section 3).
- **Wallets are confirmed before activation.** Accounts whose Mainnet Wallet is not confirmed are held: Layer 1 does not activate their mining rewards or count them as validators until the wallet is confirmed in the app. Sessions are kept and nothing is lost (Section 15).
- **Mining restrictions apply to mining rewards, not to ownership.** Since block 48,000 (AIP-2) any wallet, including a wallet with no mining sessions such as a new ANET Core wallet, can receive, hold and send unlocked ANET. Nobody can bypass the restrictions on their own mining rewards: the 1,000-session activation rule and the vesting schedule apply to every miner, and owning more wallets gives no extra mining rights.
- **One Mainnet Wallet per account.** The separate Migration Wallet feature is retired. Its records are kept read-only, no funds were moved and no keys were deleted. The email address is the permanent identity of an account.
- **Custody stated exactly.** From app 1.0.137 new app wallets are made on the phone, and any account can remove A Network's copies of its phrase; an app wallet is hosted only while such a copy exists. ANET Core and ANET Core Wallet are self-custody. Importing an app recovery phrase into ANET Core does not create exclusive self-custody; Section 14 gives the path that does.
- **Transfers and trading kept apart.** A native P2P transfer is a signed Layer 1 transaction and is live. P2P trading is an exchange between two parties: hash time-locked ANET for atomic swaps (AIP-5) and a native DEX open to the unlocked ANET of any wallet (AIP-7) are scheduled for block 60,000 (ANET Core 0.10.0), the P2P market that uses them opens at that block (its readiness was approved on 30 December 2026), and off-chain fiat payments are never trustless.
- **Tokenomics in the open.** Vector charts of the native allocation, the separate wANET allocation and the emission schedule, with supply categories that add up to the cap.
- **Consensus as it is.** One operator-run producer signs every block and independent followers verify every block. A Network is not yet decentralized at the consensus layer, and this paper says so.

### What does not change

The 21,000,000 ANET cap, no native premine and no native founder allocation, issuance only by mining, 1 ANET = 100,000,000 ANTS, the issuance and halving schedule, six-hour sessions, the 1,000-session rule, the Genesis Unlock, the vesting schedule, the 25,000 ANTS network fee, the one-way bridge, the separation of ANET from wANET, the activation heights 48,000, 53,000, 58,000 and 60,000, and every existing balance except the two bootstrap seats that AIP-8 retires at block 66,000. Bridging and fees create no ANET, and burns make no room for new issuance.

> **Today: Little native ANET exists yet.** At block 54,868 (2 January 2027) 98.84 ANET of mining rewards had been activated on Layer 1, all of it still vesting, next to the 251.89021715 ANET that entered before the issuance checkpoint and is itemized in [Section 30](#30-proof-of-reserves-and-supply-verification). Mined coins unlock no earlier than six months after a wallet's first activation, so unlocked mined ANET cannot exist before mid-June 2027. Outside buyers can only buy from willing holders. Nothing in this paper is an offer to sell ANET or a forecast of its price.

## 2. Network Vision and Philosophy

Most large online platforms treat the time and attention of their users as platform-owned output. Public blockchains made ownership visible, but early access to new coins often goes to holders of capital or specialized hardware. A Network starts from a different entry rule: a coin earned by committed time on an ordinary phone, recorded in a ledger that its holders can verify themselves.

### Principles

- **Scarcity.** The native supply is capped at 21,000,000 ANET. The reward per session halves as network activity grows and reaches zero at stage 19; after that the network runs on fees alone.
- **Participation before capital.** The work unit is a verified six-hour session on a smartphone. Buying any asset, including wANET (BNB Chain), never creates native ANET or mining rights.
- **Fair entry.** Native ANET is issued only by mining: there is no founder, developer, sale, exchange or administrative allocation. Ant Codes organize colonies and never pay rewards.
- **Verify, do not trust.** Consensus rules are code that every node runs. Claims in this paper point to public data, and each version of the paper is sealed on Layer 1.
- **Honest status.** Every feature carries its status. Operator-run parts are named as operator-run, and nothing is called decentralized, audited or live before it is.
- **Continuity.** Upgrades keep balances, keys, mining progress and history. Retiring a feature never moves or confiscates funds. The one exception is AIP-8's retirement of the two bootstrap seats at block 66,000, approved by the owner: it burns only the seat of the owner's own key and moves the other seat whole to the signing wallet of the same key (Section 28).
- **Precision.** Every consensus amount is an integer number of ANTS; no floating-point arithmetic is used for balances.

### A Bitcoin-inspired boundary

A Network borrows ideas from Bitcoin: a fixed supply, a halving schedule, a small consensus-defined transaction surface and the habit of checking rather than trusting. It does not claim Bitcoin's proof-of-work security, its decentralization or its operating history. ANET Core is inspired by Bitcoin Core but is different software with a different consensus model ([Section 5](#5-actual-consensus-and-block-production-model)).

### Names used in earlier versions

Earlier versions described the project in phases. This paper uses the plain names of the parts.

| Earlier name | Name in this paper |
| --- | --- |
| Web2 phase, Ant Work, Time-Based Proof-of-Work (TPoW) | Ant Work mining in the A Network app and the mining backend (Sections 6 to 8) |
| Web3 phase, ANET BEP-20, utility token | wANET (BNB Chain), a separate BEP-20 asset (Section 24) |
| Web4 phase, ANTS Mainnet | A Network Layer 1, chain `anet-private-mainnet-1` (Section 4) |
| Web5, ANET Core as a future identity and AI layer | ANET Core, the node and wallet software (Section 13). The identity and AI ideas of earlier versions remain research and are not part of the protocol |

## 3. A Network Ecosystem Architecture and Platform Responsibilities

A Network runs on five platforms: the A Network app, the website `a-network.net`, ANET Core Wallet, ANET Core and a set of contracts on BNB Chain. A Network LLC operates the website and ANET Core Wallet. From Version 6.1 each has a fixed role. The app mines and holds the account's Mainnet Wallet. The website offers the markets, the purchases and the payments. ANET Core verifies the chain. Trading and purchases are signed with ANET Core Wallet or ANET Core, not in the app. Figure 1 in Section 4 shows how the parts connect to Layer 1.

| Platform | Responsibilities |
| --- | --- |
| A Network app for Android and iOS (version 1.0.142, build 214) | Mining sessions; the Mainnet Wallet; the phone node; approving sign-ins, the NFT Identity claim, transfers of ANRC-20 tokens, `.ant` names and Creator NFTs, and `.ant` name settings |
| Website (`a-network.net`) | The NFT Identity portal and profile badges; the DEX; the P2P market; PI payments; the explorer; the guide; the policies |
| ANET Core Wallet (browser extension 1.9.0; app for Android and iOS 1.4.0, in testing) | Self-custody wallet for ANET (L1), the public testnet and 19 EVM networks: accounts, sends, swaps, ANRC-20 tokens and history; signs the website's trading, purchases and minting; charges the ANET Core Wallet fee and the swap fee |
| ANET Core (desktop and server node; the phone node in the app) | Verifies every block. ANET Core and ANET Core Wallet sign trading and purchase actions |
| Contracts on BNB Chain | wANET, the bridge vault, the atomic swap of the P2P market and the collection of the DEX interface fee (addresses below) |

### The A Network app

The A Network app for Android and iOS, version 1.0.142 (build 214), is a mining and wallet app. It reaches phones after Google Play and App Store review; until a phone runs it, an earlier version keeps signing the website requests it signed before.

- **Mining.** Six-hour mining sessions (Sections 6 and 7).
- **Mainnet Wallet.** Send and Receive of ANET (L1); balances in three classes, spendable, vesting and restricted (Section 12); history; recovery and the wallet repair guide (Section 15).
- **Phone node.** An ANET Core follower, version 0.10.0, that verifies every block. Before block 66,000 phones need app 1.0.143 (build 216), which is built with the ANET Core 0.11.0 phone node and awaits store submission (Section 13).
- **Sign-in approvals.** The ANET Auth wallet proof with which a website signs the account in (Section 16).
- **NFT Identity claim.** Approving the claim signature, which is free. The NFT Identity itself is paid for on the website (Section 26).
- **Tokens, names and NFTs.** ANRC-20, `.ant` name and Creator NFT transfers, and `.ant` name settings (Section 27).

### What the app signs for websites

A website can ask the app to sign a request. The app signs these eight kinds and no others:

| Request | What the app signs |
| --- | --- |
| `anet_auth_wallet_proof` | A sign-in with ANET Auth |
| `nft_identity_claim` | The NFT Identity claim (free) |
| `anrc20_transfer` | An ANRC-20 token transfer |
| `ant_register` | The registration of a `.ant` name |
| `ant_transfer` | A `.ant` name transfer |
| `ant_set_resolver` | A `.ant` name setting: the address the name points to |
| `ant_set_primary` | A `.ant` name setting: the wallet's primary name |
| `cnft_transfer` | A Creator NFT transfer |

Any other request is refused with the message "This app signs sign-ins and transfers. Trading, purchases and minting are signed with the ANET Wallet browser extension or ANET Core."

### What the app does not do

The app has no trading, swap, bridge, P2P market, NFT purchase or minting, PI payments, DEX pages, web search or free address bar. Its in-app browser does not load the commercial pages of `a-network.net`, which are the DEX, NFT Identity, the Marketplace, the NFT gallery, names, PI orders, the fund and the Member Portal, nor exchange or trading sites; it shows "Not available in the app" instead.

### Transfers and trading

Sending ANET (L1) from one wallet to another is a **transfer**: a signed Layer 1 transaction, which the app performs (Section 20). Buying, selling, swapping and paying are **trading and purchases**: website services on the DEX (Section 23), the P2P market (Section 22) and the NFT Identity portal (Section 26), signed with ANET Core Wallet or ANET Core. A transfer moves ANET; a trade exchanges it for another asset.

### ANET Core Wallet

ANET Core Wallet is A Network's self-custody wallet, offered by A Network LLC as a browser extension on the Chrome Web Store and as an app for Android and iOS (`com.anetwork.wallet`) that runs the same wallet. Keys are created or imported on the device and stored there encrypted (Section 12); A Network never receives them.

- **Networks.** ANET (L1); the public testnet `anet-testnet-1` when test networks are shown; and 19 EVM networks: BNB Smart Chain, Ethereum, Base, Arbitrum One, OP Mainnet, Polygon, Linea, Avalanche C-Chain, zkSync Era, Monad and Sei, and eight of their test networks. One recovery phrase gives the ANET address and one EVM address for all of them.
- **All Networks.** From extension 1.12.0 and app 1.7.0 the wallet opens on one list of every enabled network's assets, with each network's name, the quantity and a US dollar value only where a verified price exists; ANET has none yet. Test networks are listed apart and never counted in the total. Assets and networks can be searched, hidden, pinned, sorted and turned off, and zero balances are hidden by default. Balances are kept for 90 seconds and read with one request per EVM network.
- **Accounts.** The wallet is Account 1. More accounts are derived from its recovery phrase (`m/44'/60'/0'/0/1`, `/2` and so on, one key for ANET and the EVM networks) or imported by another recovery phrase or private key, encrypted with the wallet's password. A website sees only the accounts the user connected it with.
- **Swaps.** On Layer 1 through the native DEX pools; on BNB Smart Chain through AnetFeeRouter; on Ethereum, Base, Arbitrum One, OP Mainnet, Polygon, Linea, Avalanche C-Chain and Monad through KyberSwap, whose quote is used only when it pays exactly the 0.875% fee to A Network's company treasury inside the swap. A failed swap pays no fee.
- **History.** The history of each EVM network is read through A Network's RPC relay with the public address only; Layer 1 history comes from the node.
- **Company fees.** The ANET Core Wallet fee is a second Layer 1 transfer of 25,000 ANTS to `ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52`, with its own network fee and a memo naming what it paid for, signed only after Layer 1 accepts the action it pays for and paid from spendable ANET. A wallet whose spendable ANET does not cover it and both network fees acts without it. From version 1.0.145, sends in the A Network app pay the same fee, from spendable ANET only; ANET Core, the node's command-line wallet, charges none.

### Infrastructure

| Service | Role |
| --- | --- |
| RPC relay (`rpc.a-network.net`) | Serves BNB Smart Chain, Ethereum, Solana and the wallet's EVM networks through a paid provider, Ankr, whose key stays on the relay, works only from the relay's servers and is rate limited. Read-only methods and the transactions a wallet signed itself; requests are not logged. Wallets fall back to public endpoints |
| Public testnet (`testnet.a-network.net`) | `anet-testnet-1`: the mainnet rules, the network fee and the wallet fee on a separate chain id, explored on AnetScan. Its faucet, also in ANET Core Wallet, gives 1 test ANET (100,000,000 test ANTS) per address once every 365 days and 1,000 TUSDT, a test ANRC-20 token, per claim. Since 27 December 2026 its blocks also carry SLH-DSA signatures (AIP-9). Test assets have no value, and every signature names its chain, so nothing signed on one network is valid on the other |
| P2P Testnet (`api.a-network.net/p2p-testnet`) | The P2P practice market on `anet-testnet-1` and BNB Smart Chain's testnet (chain 97), with its own keeper, records and sign-in sessions and a minimum of 0.01 tUSDT. Its faucet sends 1,000 tUSDT and 100 twANET per claim, and 0.002 tBNB for gas only to a wallet holding less than 0.001, once a day per wallet. Test tokens have no value |
| Swap routing (KyberSwap API) | Quotes and builds the swaps of ANET Core Wallet on eight EVM networks; the wallet checks the fee, the router and the amounts before anything is signed |

### Contracts and addresses

| Contract or wallet | Address | Role |
| --- | --- | --- |
| wANET, BEP-20 (BNB Chain) | `0x791055A7d52AA392eaE8De04250497f33807E46A` | The separate wANET (BNB Chain) token, fixed at 21,000,000 (Section 24) |
| AnetBridgeVault (BNB Chain) | `0x31438362a7667ce5559500023D025c7c14168B49` | Releases wANET only against ANET burned on Layer 1; paused (Section 25) |
| AnetAtomicSwap v2 (BNB Chain) | `0x674b4843193178e9b449aebdddd86b43eab763a5` | Holds the buyer's payment in a P2P trade until the swap is claimed or refunded; takes the 0.25% P2P fee (Section 22) |
| AnetFeeRouter (BNB Chain) | `0x3eb86b47c570773f55476432ac8fdf9ec9cc9774` | Takes the DEX interface fee inside the swap transaction (Section 23) |
| EVM Reserve Treasury | `0x9C7C1058fdc9b710f688ECb7562924D9AE771417` | Receives the fees fixed in AnetFeeRouter (the DEX fee on BNB Chain) and in AnetAtomicSwap v2 (the P2P fee) |
| Company treasury (EVM networks) | `0x4F7219FB43289DFB58CEe363DED15CeD19670A91` | A Network LLC's revenue address since 30 December 2026: receives the fees set in A Network's own code, the swap fee of ANET Core Wallet through KyberSwap, the DEX fee on Ethereum and on Rango routes |
| Pi Mainnet receiving wallet | `GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5` | Receives NFT Identity and badge payments in PI |
| AnetAtomicSwap v1 (BNB Chain) | `0xe3a4898d6a0e92e9f3c1017ed8874e565340d3e5` | **Retired** Deployed on 19 December 2026 without a fee and never used; superseded by v2 |

### Fees

| Fee | Where | Amount | Paid to |
| --- | --- | --- | --- |
| Network fee | Layer 1: every signed transfer and action, from any wallet | 25,000 ANTS (0.00025 ANET) | The block's fee-recipient validators (Section 20) |
| DEX interface fee | Website DEX, Trade tab | 0.875% of the input on BNB Chain and Ethereum; 0.87% of the output on Solana | BNB Chain: the EVM Reserve Treasury, through AnetFeeRouter; Ethereum: the company treasury; Solana: the Solana treasury (Section 23) |
| ANET Core Wallet fee | ANET Core Wallet: ANET sends, ANRC-20 transfers and Layer 1 swaps. Website, signed with it: the P2P lock, `.ant` registration, Creator NFT publication, ANRC-20 creation and mint. A Network app, from version 1.0.145: sends | 25,000 ANTS (0.00025 ANET) per action, from spendable ANET, as its own transfer with its own network fee | A Network's wallet-fee address `ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52` (Section 3) |
| Swap fee in ANET Core Wallet | ANET Core Wallet, Swap on BNB Smart Chain, Ethereum, Base, Arbitrum One, OP Mainnet, Polygon, Linea, Avalanche C-Chain and Monad | 0.875% of the input, inside the swap | BNB Smart Chain: the EVM Reserve Treasury, through AnetFeeRouter; the other networks: the company treasury (Section 3) |
| P2P fee | Website DEX, P2P tab, and the ANET Core Wallet app | 0.25% of the payment, paid by the buyer on top of the price | EVM Reserve Treasury, through AnetAtomicSwap v2 (Section 22) |
| NFT Identity | Website, NFT Identity portal | 20 or 40 PI, once (Section 26) | Pi Mainnet receiving wallet |
| Profile badges | Website, NFT Identity portal | Blue 5 PI and Gold 10 PI per 30 days | Pi Mainnet receiving wallet |

> **Unchanged: The monetary rules are the same on every platform.** At most 21,000,000 ANET (L1); no native premine and no native founder allocation; all native issuance by mining; the same mining and halving schedule; no supply created by bridging or by fees. The fees of the website and the wallets are service charges of A Network LLC. The ANET Core Wallet fee is an ordinary Layer 1 transfer of spendable ANET; the other fees are paid in other assets. None creates ANET, and none is interest, a dividend, a profit share or yield.

### Limits

- The separation is a rule of the app and the website, not of Layer 1: consensus rules do not depend on which wallet or platform signs a transaction (Section 17).
- App store policies may require an organization developer account and licences in some countries. That is a matter for the owner and legal review (Section 31).
- AnetAtomicSwap v2 and AnetFeeRouter are verified on BscScan and tested, but not externally audited (Section 29).
- The company fees are rules of the website and the wallets, enforced by their code, not by Layer 1. Each fee is a public transfer on its network, so anyone can check it.

## 4. Layer 1 Architecture

A Network Layer 1 is a **fixed-function** blockchain. Its node software implements a defined set of operations and nothing else: there is no virtual machine, no EVM and no deployment of user code. Ethereum and BNB Chain contracts do not run on it. A small execution surface is easier to specify, test and audit.

![Figure 1. How the parts fit together. Wallets sign; one producer seals and signs blocks; ANET Core followers verify every block; the mining backend supplies activation credits; on BNB Chain, wANET is a separate asset and the bridge is one-way. The roles of the app, the website, ANET Core and the BNB Chain contracts are in Section 3](../whitepaper-v6.0-architecture.svg)

*Figure 1. How the parts fit together. Wallets sign; one producer seals and signs blocks; ANET Core followers verify every block; the mining backend supplies activation credits; on BNB Chain, wANET is a separate asset and the bridge is one-way. The roles of the app, the website, ANET Core and the BNB Chain contracts are in Section 3. File: [whitepaper-v6.0-architecture.svg](../whitepaper-v6.0-architecture.svg).*

### Chain

| Item | Value |
| --- | --- |
| Chain ID | `anet-private-mainnet-1` |
| Genesis block | Height 0, hash `24f8723fe1ea0b186d28b5574979fdd91236328e6c1c733ae93989389bb9d49b`, sealed on 21 April 2026 |
| Block production | On demand: a block is sealed only when there is work (a transaction, an action or a record), at most one per 2-second epoch |
| Block hash | SHA-256 over sorted-key canonical JSON (hash version 4); each block links the previous hash. State and proof roots are Bitcoin-style double-SHA-256 Merkle roots |
| Signatures | secp256k1 ECDSA, low-s, bound to the chain ID; every block from height 44,677 is signed by the producer (Section 5) |
| Amounts | Unsigned 64-bit integers of ANTS with checked arithmetic: an overflow rejects the block instead of wrapping |
| Value range | In every transaction, amount plus fee is at most 21,000,000 ANET (amendment 5.2, the lesson of Bitcoin block 74,638) |
| Height on 19 December 2026 | 49,912 at 07:27 UTC |

### Accounts and addresses

An address is `ANET` followed by the first 36 hexadecimal characters, in capitals, of RIPEMD-160 of the compressed secp256k1 public key, for example `ANET42B8FE58FF57D3F095B5C26294DCD785C2B0`. A secret of 64 hexadecimal characters is the private key itself; any other secret is a recovery phrase, and the private key is the SHA-256 of its text. The A Network app, ANET Core Wallet, ANET Core and the SDKs derive keys the same way, so one recovery phrase gives the same address everywhere. Older app accounts used a different, legacy derivation; Section 15 explains how those addresses are retired.

Each account on Layer 1 has a balance in ANTS, a session count sealed from the mining ledger, a transfer nonce and, from block 48,000, a list of locked installments with their unlock times. `GET /accounts/<address>` on any node returns them.

### Operations

| Operation | What it does | Status |
| --- | --- | --- |
| Native transfer | Moves ANET between addresses; signed, sequential nonce, fixed fee | **Live** |
| Session activation | Credits a wallet's mining rewards at 1,000 credited sessions (`SessionActivation` record); the only way native ANET is issued | **Live** |
| Session commitments | A Merkle root over every miner's session count (`SessionProgressRoot`) and once-per-miner milestones; moves no ANET | **Live** |
| Native DEX | Constant-product pools, swaps, liquidity, and wrapping ANET into wANET (L1) one for one | **Live** |
| ANRC-20 tokens | Native token registry: create, mint (if mintable), transfer | **Live** |
| `.ant` names | Registration, resolution, transfer and a name market with on-chain escrow | **Live** |
| NFT Identity | One non-transferable identity record per wallet | **Live** from block 44,650 |
| Creator NFTs | 1/1 tokens with royalties and fixed-price sales | **Live** from block 45,000 |
| Bridge export | Burns ANET on Layer 1 for a wANET release on BNB Chain (one way) | **Live** in the node; closed (Section 25) |
| Protocol update | Records the SHA-256 of a published document, such as this paper; moves no ANET | **Live** |
| Hash time-locked transfer | Locks ANET under a SHA-256 hashlock until a block height, for atomic swaps (AIP-5); any wallet may lock its unlocked ANET (AIP-7) | **Scheduled** block 60,000 |

### Future execution upgrade gate

A general-purpose virtual machine is not part of the protocol and would not open automatically. It would need a written specification, a threat model, a deterministic implementation, a public test network, state-transition tests, an independent security audit, a review of node compatibility, an upgrade and rollback procedure and an explicit activation decision. No user funds may depend on a future execution engine before that review.

## 5. Actual Consensus and Block Production Model

This section describes how blocks are made today, not how they might be made later.

### One block producer

A single node operated by A Network, the **block producer**, orders transactions and seals every block. From block height 44,677 (chain position 44,684) every block must carry the signature of the producer key `ANET42B8FE58FF57D3F095B5C26294DCD785C2B0` (amendment 5.3, node 0.6.0), and every node checks it. A standby node, itself a read-only follower that verifies every block, can be turned into the producer by the operator with the producer key, following a published recovery procedure; two producers never run at once. A **designated successor** key, `ANET6B2ADC37F70C51AB3943CBDEF2BB85E31D8E`, is published and kept offline. It has no authority unless nodes install a recovery release that hands authority to it from a stated position, after the last valid producer block.

An automatic take-over after a period of silence was considered and rejected: a node cannot tell a stopped producer from a quiet or unreachable one, so two chains could form. Every block is published daily in the [chain archive](https://github.com/A-Network-2026/A-Network-2026/releases/tag/chain-archive), so a lost server can be rebuilt from public data with the producer key.

### Followers verify every block

Anyone can run **ANET Core** as a follower. A follower downloads every block from its peers and checks, independently of the producer: the hash links and roots, the producer's signature, every transaction signature and nonce, the value range, the network fee, the supply cap and that native ANET is created only by sealed activation credits, the ANRC-20, `.ant`, NFT Identity and Creator NFT rules, and the vesting locks of AIP-2. A follower refuses a block that breaks a rule and reports a peer that serves one. A follower cannot produce blocks and has no path to create ANET.

| From block | What followers check in addition | Status |
| --- | --- | --- |
| 48,000 (AIP-2) | Locked coins move only to wallets with 1,000 sessions and keep their unlock dates; every other debit uses unlocked coins | **Live** |
| 53,000 (AIP-3) | Followers derive the fee-recipient validator set from sealed blocks instead of accepting the producer's list | **Scheduled** |
| 58,000 (AIP-4) | Every balance change must be attributed to a signed, sealed operation; DEX, wrap, unwrap and export records carry the wallet's signed request; wallet migrations are refused | **Scheduled** |
| 60,000 (AIP-5 and AIP-7) | Hash time-locked transfers from any wallet; the native DEX takes the unlocked ANET of any wallet. AIP-5 is not a soft fork: every follower must run 0.10.0 before that block | **Scheduled** |
| 66,000 (AIP-8) | The bootstrap seats' fee shares go to the owner's signing wallet; block 66,000 starts with one `SeatRetired` record per seat, which every node rebuilds from its own state; signed native burns (`AnetBurned`); cumulative issuance, burns included, at most 21,000,000 ANET. AIP-8 is not a soft fork: every node must run 0.11.0 before that block (Section 28) | **Scheduled** |

### Seed nodes and validators

**Seed nodes** (`GET /network/seeds`) help a new node find peers. They do not validate anything on behalf of others, and every public seed is operated by the founders today. **Validators** are wallets with at least 1,000 sealed sessions, at most 2,100, chosen deterministically by sessions and then address, with organic wallets ahead of the operator's bootstrap seats until 21 organic validators exist. They receive equal shares of the network fees of each block. They do not produce, sign or vote on blocks. Accounts held for an unconfirmed wallet are not counted as validators (Section 15). In every block from 49,000 to 49,842 the fee recipients were the two founder-operated bootstrap seats, because no organic wallet had reached 1,000 sessions. Both seats are legacy addresses whose coins no signature can move; from block 66,000 (AIP-8) their shares are paid to the owner's signing wallet (Section 28).

### What this means

> **Limits: Verification is independent; production is not.** The producer can order, delay or refuse transactions, and if it stops, the chain stops until it is restored. It cannot forge a signature, create ANET outside the rules or change a sealed block without every follower rejecting it. Activation credits come from the mining ledger that the producer reads from the A Network backend: followers bound them (1,000 sessions, at most 4,882,812 ANTS per session and, from block 58,000, running totals that must match the credits) but cannot see the rewards recorded in that ledger. A Network is **not** a decentralized consensus network today, and running followers, peer-to-peer connectivity or open source code do not by themselves make it one.

### What is planned

The transition proposal in `docs/CONSENSUS_TRANSITION_PROPOSAL.md` sets out a path in phases. None of it is implemented, no test network for it exists yet, and no date is promised.

| Phase | Content | Status |
| --- | --- | --- |
| 0 | More independent followers and seeds run by people other than the founders; followers that relay transactions to the producer; signed, reproducible builds | **Planned** CI-built releases with checksums exist |
| 1 | Finality attestations: independent operators sign each block they verified (a soft fork, test network first) | **Draft** |
| 2 | Byzantine-fault-tolerant block production by at least four independent validators (a hard fork, after a test network and an independent review) | **Draft** |
| 3 | Decentralized issuance inputs, such as device-signed session receipts attested by several parties | **Draft** research |

Founder independence comparable to Bitcoin should not be claimed until phases 2 and 3 are live and the network has been shown to continue without any founder-operated service.

## 6. Ant Work Mining Mechanism

**Ant Work** is how native ANET comes into existence. A participant opens a six-hour session in the A Network app. The A Network mining backend records when the session starts and ends, checks it, and credits its reward in ANTS to the account's mining ledger. The phone does no hashing, proof-of-work or background computation: the work unit is committed time, verified by the server clock.

| Step | Where | Result |
| --- | --- | --- |
| 1. Run sessions | A Network app and mining backend | Each credited session adds its reward, in ANTS, to the account's **pending entitlements** |
| 2. Reach 1,000 credited sessions | Mining backend and block producer | The **Genesis Unlock**: the producer seals a `SessionActivation` record that credits the rewards to the account's Mainnet Wallet on Layer 1. This is the only way native ANET is issued. An account whose Mainnet Wallet is not confirmed is held until it is (Section 15) |
| 3. Vest | Layer 1, every node | Activated coins unlock 25% at 6, 9, 12 and 15 months after the wallet's first activation (Section 18) |
| 4. Use | Layer 1 | Unlocked ANET can be sent to any address, traded and spent (Sections 19 to 23) |

The reward of a session is set by the network-wide schedule of Section 11. An account's own session count, the size of its colony, its wallet balance or any purchase never change it. At block 49,912 the network had completed 28,244,407 sessions and paid 262,144 ANTS (0.00262144 ANET) per session.

### What mining does not include

- **No referral issuance.** Ant Codes link a miner to one colony, one level deep, for coordination. They pay no coins, session credits, percentages or multipliers, and there are no multi-level chains. Colony Points are participation metrics, not claims to coins.
- **No purchased mining.** Buying ANET, wANET or anything else never adds sessions or creates native ANET.
- **Advertising and notifications** help deliver the app. They never mint ANET, change the schedule or bypass the 1,000-session rule.

### Research: signed on-device proofs

Earlier versions described "Phase 5": miners producing signed SHA-256 time-proofs that any validator could check. The node contains a verifier for such proofs, but production mining does not use it and no issuance depends on it. It remains **Draft** research.

## 7. Six-Hour Mining Sessions

A session is a fixed window of 21,600 seconds measured by the server clock. It cannot be shortened, and completing it early is refused.

1. **Before the first session** the account has a verified email address, its Mainnet Wallet and a registered phone.
2. **Start.** The server records the start time. An account has one open session at a time.
3. **During the session** the app shows a countdown and reports heartbeats; a notification is scheduled for the end.
4. **End.** After six full hours the session closes. Anti-abuse checks run at this point: a session that scores 10 points or more is blocked, earns nothing and does not count.
5. **Credit.** The reward is computed from the network schedule and credited in ANTS. A session counts toward the 1,000 once it is credited with its reward.

| Rule | Value | Since |
| --- | --- | --- |
| Session length | 6 hours (21,600 seconds) by the server clock | Launch |
| Open sessions per account | 1 | Launch |
| Sessions per account per day | At most 4 | Launch |
| Accounts mining on one phone at the same time | At most 2; another account on that phone can start once one of those sessions has ended | 7 December 2026 (Version 5.8) |
| Accounts per phone | Up to 10 can be created; each keeps everything it mined | Version 5.8 |
| What counts toward 1,000 | Sessions credited with their reward. Sessions closed without a reward, blocked sessions and account counters do not count | 7 December 2026 (Version 5.7) |

> **Limit: Time cannot be bought, but accounts can multiply.** Each account must run its own sessions, so nobody can speed up time. Sessions of different accounts run side by side, however, so one person with many accounts on many phones earns more. The app identifies the phone, and a modified app could claim to be another phone. Device attestation, in which the phone proves that it is a real phone running the official app, closes that gap; it is **Planned**.

## 8. Verified Mining Eligibility

One rule decides whether mining rewards reach Layer 1: an account needs **1,000 credited sessions**. The same threshold, `MIN_SESSIONS_FOR_ANET = 1,000` in `src/activation.rs`, decides validator seats (Section 28).

### The Genesis Unlock

- **Automatic.** Every account with 1,000 credited sessions that is not deleted or banned, and whose Mainnet Wallet is confirmed, is activated within minutes. There is nothing to claim and no review. An account held for an unconfirmed wallet is activated after the wallet is confirmed (Section 15).
- **Amount.** The account's mining-ledger balance, but never more than the rewards recorded on its credited sessions (Version 5.9), never more than 4,882,812 ANTS per session and never beyond the 21,000,000 ANET cap.
- **Record.** A `SessionActivation` record in a block credits the wallet and starts its vesting schedule (Section 18).
- **Status at block 49,912.** No wallet had reached 1,000 credited sessions; the most active accounts were a few sessions short of it.

### What every node checks

A follower rejects a block that credits activation to a wallet with fewer than 1,000 sealed sessions, credits more than 4,882,812 ANTS per session or pushes native ANET above the cap. From block 58,000 (AIP-4) the running totals stated in activation records must also equal the credits, and from block 66,000 (AIP-8) no block may raise cumulative issuance, burned ANET included, above the cap (Section 9). Session counts are committed on-chain: each mining-ledger sync seals a Merkle root over every miner's session count (`SessionProgressRoot`, 43,921 roots by block 49,842) and once-per-miner milestones, and `GET /sessions/proof/<wallet>` returns an inclusion proof anyone can check.

> **Limit: Followers bound activation; they cannot see the mining ledger.** The producer reads activation credits from the mining ledger of the A Network backend. Followers enforce the bounds above, but cannot verify the rewards recorded in that ledger. That input remains operator-run (Section 5, phase 3).

### Objective anti-abuse rules

Since Version 5.7 every rule between a session and Layer 1 is objective and automatic. Checks run at sign-up, sign-in and the end of every session. A session that scores 10 points or more at its end is blocked; points are kept for monitoring and never flag an account. A ban is recorded on the account and refuses mining, activation, validator status and voting. Bans are made by people and can be reviewed.

### More wallets do not mean more mining

Sessions belong to an account and its phone, not to addresses. Creating more wallets, importing a wallet into ANET Core or the browser extension, or receiving ANET from others adds no sessions and no mining rewards. A miner with 500 sessions who imports a wallet into ANET Core still has 500 sessions, its rewards stay pending in the mining ledger, and nothing is activated early; any ANET it separately receives and that is unlocked can be spent (Scenario B, Section 17).

## 9. Native ANET Tokenomics

Native ANET (L1) has one source: mining. All of the 21,000,000 ANET maximum supply is reserved for mining issuance, and no other allocation exists. The only native ANET that did not come from mining is 251.89021715 ANET recorded before the issuance checkpoint of 28 June 2026, mostly wANET (BNB Chain) converted one for one through the old AnetSwap bridge before the one-way policy, including 102.30797006 ANET credited to a founder-operated validator wallet and a 10 ANET operator pool reserve; it is itemized in [Section 30](#30-proof-of-reserves-and-supply-verification), and every block since the checkpoint is held to the rule.

![Figure 2. Native ANET (L1) allocation. 100% describes how native ANET is issued, not the share already circulating](../whitepaper-v6.0-allocation.svg)

*Figure 2. Native ANET (L1) allocation. 100% describes how native ANET is issued, not the share already circulating. File: [whitepaper-v6.0-allocation.svg](../whitepaper-v6.0-allocation.svg).*

| Allocation | Share | ANET | Notes |
| --- | ---: | ---: | --- |
| **Mining issuance** | **100%** | **21,000,000** | Issued only by the Genesis Unlock activation of mined rewards; the schedule can issue at most 20,995,894.06 |
| Founder | 0% | 0 | None |
| Developer | 0% | 0 | None |
| Private sale | 0% | 0 | None; A Network does not sell native ANET |
| Exchange | 0% | 0 | None |
| Administrative | 0% | 0 | None; there is no administrative mint (`admin_mint_path: none_removed` in `/network/consensus`) |

The 100% describes the issuance model, not the share already circulating: at block 49,912 almost all of the supply was still unissued.

### Supply categories

The supply is split into four categories that never overlap and always add up to 21,000,000 ANET. Pending mining entitlements are shown separately because they are not native supply.

| Category | Definition |
| --- | --- |
| Remaining unissued | The maximum supply minus every ANET ever issued on Layer 1 (by activation, and the itemized legacy-era issuance), which is the cumulative issuance: no burn lowers it |
| Issued and locked | Activated coins still vesting, in wallets and in swap escrow |
| Issued and spendable | Issued coins that are not locked, wherever they are held: wallets, native DEX pools and the ANET that backs wANET (L1). This is the circulating supply |
| Burned | ANET destroyed by sealed bridge exports and clawbacks, and from block 66,000 (AIP-8) by signed native burns and the burned bootstrap seat. Burned ANET still counts as issued and never returns |
| *Pending mining entitlements (separate)* | *Rewards recorded in the mining ledger for accounts below 1,000 credited sessions. They are not native supply, may never be activated (for example if an account never reaches 1,000 sessions), and are never counted in the categories above* |

### Burns and the issuance cap

From block 66,000 (AIP-8) any wallet can burn its own unlocked ANET with a signed `native_burn` request that pays the 25,000 ANTS network fee. A burn is permanent: the coins leave the outstanding supply and never return. Coins still vesting cannot be burned, and a burn is never an export, so no wANET (BNB Chain) is released for it.

Burned ANET never makes room for new issuance. The cap applies to **cumulative issuance**, the outstanding supply plus everything ever burned, which no burn lowers; the remaining unissued supply is 21,000,000 ANET minus cumulative issuance. From block 66,000 every follower rejects a block that would raise cumulative issuance above 21,000,000 ANET, and the block producer, which has run ANET Core 0.11.0 since 20 December 2026, already applies the same limit whenever it credits activation. The emission schedule, the halving, the 1,000-session rule, the Genesis Unlock and vesting do not change. Every node reports the burn records and their totals (Section 30).

### Supply status at block 49,912

| Figure | ANET | Source |
| --- | ---: | --- |
| Maximum supply | 21,000,000.00000000 | `max_supply_ants` |
| Issued by Genesis Unlock activation | 0 | Follower ledger `activation_credited_ants`; no `SessionActivation` record in the chain archive |
| Issued before the issuance checkpoint (legacy era, itemized in Section 30) | 251.89021715 | Follower ledger `legacy_issuance_ants` |
| Burned | 0 | No `NativeBurned` record in any block |
| **Outstanding native ANET** | **251.89021715** | Explorer `native_supply_ants` 25,189,021,715 |
| of which issued and locked | 0.00001000 | 1,000 ANTS of test coins in a founder-operated validator wallet (`/accounts`) |
| of which issued and spendable (circulating) | 251.89020715 | Outstanding minus locked |
| **Remaining unissued** | **20,999,748.10978285** | Maximum minus issued |
| *Pending mining entitlements (separate, not native supply)* | *97,640.39425350* | Explorer `total_accumulated_ants` at 07:27 UTC |

The four categories add up exactly: 20,999,748.10978285 unissued + 0.00001 locked + 251.89020715 spendable + 0 burned = 21,000,000 ANET. Of the outstanding ANET, 137.30232939 was in wallets, 103.58788776 in the ANET–wANET (L1) pool, 10.00000000 in the bootstrap ANET–USDC pool (an operator reserve that is not counted as liquidity, Section 23) and 1.00000000 backed wANET (L1).

> **Data: Live figures are on the Tokenomics page.** The [Tokenomics](https://a-network.net/tokenomics/) page reads these figures from public ANET Core followers: `GET /supply` from ANET Core 0.10.0, otherwise the ledger report of `GET /node/status`, otherwise the explorer's `/stats/investor`. It shows the block height and time of its source and "Data unavailable" for any figure a source does not report, and it lists the burn records that followers running ANET Core 0.11.0 report at `GET /burns`. The figures above are fixed at block 49,912 and will change: at block 49,996 the first Genesis Unlock activated 6.96486819 ANET, all of it locked (Section 18).

## 10. ANTS Atomic Denomination

**ANTS** is the smallest unit of ANET, as the satoshi is of bitcoin. Every balance, reward, fee and price on Layer 1 is an integer number of ANTS. The denomination is a unit rule, not a statement about value.

```
1 ANET  = 100,000,000 ANTS
1 ANTS  = 0.00000001 ANET
Maximum = 21,000,000 ANET = 2,100,000,000,000,000 ANTS
```

| Amount | ANTS | ANET |
| --- | ---: | ---: |
| Reward per session, launch tranche (completed) | 4,882,812 | 0.04882812 |
| Reward per session, stage 0 (current) | 262,144 | 0.00262144 |
| Reward per session, stage 1 | 131,072 | 0.00131072 |
| Network fee | 25,000 | 0.00025000 |
| Lowest Creator NFT price; lowest domain-auction bid | 10,000 | 0.00010000 |
| Smallest amount | 1 | 0.00000001 |

Amounts are unsigned 64-bit integers with checked arithmetic, and no consensus balance uses floating-point numbers. Wallets show ANET with eight decimals. wANET (BNB Chain) is a separate token with 18 decimals, as is usual on BNB Chain.

## 11. Mining Emission and Halving Schedule

The reward per session halves as the **whole network** completes sessions, not by block height or date: blocks on A Network are produced only when there is work, so height is not a clock, while sessions are the unit of work. The schedule is defined once in `src/activation.rs` and mirrored by the mining backend.

```
if total_sessions < 500,000:
    reward = 4,882,812 ANTS                          # launch tranche
else:
    stage  = min(floor((total_sessions - 500,000) / 4,000,000,000), 19)
    reward = 262,144 >> stage ANTS                   # halves each stage; 0 at stage 19
```

![Figure 3. Emission schedule. Top: reward per session (logarithmic scale). Bottom: cumulative issuance capacity of the schedule. The current position is from the explorer's /stats/investor at block 49,912](../whitepaper-v6.0-emission.svg)

*Figure 3. Emission schedule. Top: reward per session (logarithmic scale). Bottom: cumulative issuance capacity of the schedule. The current position is from the explorer's /stats/investor at block 49,912. File: [whitepaper-v6.0-emission.svg](../whitepaper-v6.0-emission.svg).*

| Stage | Starts at network session | Reward (ANTS per session) | Stage issuance (ANET) | Cumulative capacity (ANET) |
| --- | ---: | ---: | ---: | ---: |
| Launch tranche (completed) | 0 | 4,882,812 | 24,414.06 | 24,414.06 |
| 0 (current) | 500,000 | 262,144 | 10,485,760.00 | 10,510,174.06 |
| 1 | 4,000,500,000 | 131,072 | 5,242,880.00 | 15,753,054.06 |
| 2 | 8,000,500,000 | 65,536 | 2,621,440.00 | 18,374,494.06 |
| 3 | 12,000,500,000 | 32,768 | 1,310,720.00 | 19,685,214.06 |
| 4 | 16,000,500,000 | 16,384 | 655,360.00 | 20,340,574.06 |
| 5 | 20,000,500,000 | 8,192 | 327,680.00 | 20,668,254.06 |
| 6 | 24,000,500,000 | 4,096 | 163,840.00 | 20,832,094.06 |
| 7 | 28,000,500,000 | 2,048 | 81,920.00 | 20,914,014.06 |
| 8 | 32,000,500,000 | 1,024 | 40,960.00 | 20,954,974.06 |
| 9 | 36,000,500,000 | 512 | 20,480.00 | 20,975,454.06 |
| 10 | 40,000,500,000 | 256 | 10,240.00 | 20,985,694.06 |
| 11 | 44,000,500,000 | 128 | 5,120.00 | 20,990,814.06 |
| 12 | 48,000,500,000 | 64 | 2,560.00 | 20,993,374.06 |
| 13 | 52,000,500,000 | 32 | 1,280.00 | 20,994,654.06 |
| 14 | 56,000,500,000 | 16 | 640.00 | 20,995,294.06 |
| 15 | 60,000,500,000 | 8 | 320.00 | 20,995,614.06 |
| 16 | 64,000,500,000 | 4 | 160.00 | 20,995,774.06 |
| 17 | 68,000,500,000 | 2 | 80.00 | 20,995,854.06 |
| 18 | 72,000,500,000 | 1 | 40.00 | 20,995,894.06 |
| 19 (issuance ends) | 76,000,500,000 | 0 | 0 | 20,995,894.06 |

The schedule can issue at most 20,995,894.06 ANET, below the 21,000,000 cap, which every node enforces independently. Remaining issuance capacity of the schedule at any moment is 20,995,894.06 ANET minus the rewards already credited; native supply grows only when credited rewards are activated (Section 8).

### Where the network is

At block 49,912 (19 December 2026, 07:27 UTC) the network had completed **28,244,407** sessions: stage 0, 262,144 ANTS per session, with 3,972,255,593 sessions to go before the first halving at 4,000,500,000 (explorer `/stats/investor`). The next reward will be 131,072 ANTS.

> **Projection: Dates depend on participation.** Halvings happen at session counts, never on dates. Between 7 December 2026 (about 26.8 million sessions, Version 5.5) and 19 December 2026 the network completed roughly 120,000 sessions a day. At that pace the first halving would be about 90 years away; the pace would have to grow many times over for it to come within a few years. This is a projection, not a commitment, and any calendar date for a halving is one.

### Correction of record

The v1.0.6 schedule text of April 2026 (a halving every 3,800,000,000 sessions, ending at stage 9) has not been in force since 15 June 2026, as Version 5.5 recorded. No halving has happened, so every reward paid so far is the same under both texts. The schedule above is the one in force.

## 12. Wallet Architecture

Every wallet holds a secp256k1 key and signs for one Layer 1 address. The A Network app, ANET Core Wallet, ANET Core and the SDKs derive keys and addresses in the same way (Section 4), so a recovery phrase opens the same address in each of them, and any of them can send to any other.

| Wallet | Custody | Keys | Typical use |
| --- | --- | --- | --- |
| A Network app | Hosted (Section 14) | Recovery phrase generated by A Network's server, with encrypted server copies; actions approved with the wallet PIN | Mining; the account's Mainnet Wallet; approving website sign-ins and transfers (Section 3) |
| ANET Core Wallet (browser extension; app for Android and iOS) | Self-custody | Created or imported in the wallet, encrypted on the device (PBKDF2 and AES-256-GCM; on phones in the iOS Keychain or Android Keystore-protected storage), never sent to A Network. Several accounts: Account 1, accounts derived from its recovery phrase and imported accounts | Sends and swaps on ANET (L1), the testnet and 19 EVM networks; trading, purchases and minting on the website: the DEX, the P2P market, names and the Marketplace |
| ANET Core | Self-custody | Created or restored on the computer; keystore encrypted with AES-256-GCM under an Argon2id key; works only through the user's own verified node | Holding ANET without an account; verifying the chain; signing trading and purchases |
| Watch-only (ANET Core) | No keys | Address only | Following a balance |

MetaMask, Phantom and other EVM or Solana wallets cannot hold native ANET, because Layer 1 is not EVM-compatible. They can hold wANET (BNB Chain), which is a different asset (Section 24). ANET Core Wallet holds both: native ANET on Layer 1 and EVM assets on its EVM networks, from one recovery phrase.

### Balance classification

A wallet's total balance is not the same as what it can spend. Wallets and the explorer separate:

| Balance | Meaning | Where it is reported |
| --- | --- | --- |
| Spendable | Unlocked ANET minus transfers already waiting for a block; can be sent to any address, traded and spent | `spendable_ants` and `unlocked_ants` of `GET /accounts/<address>` |
| Vesting | Activated mining rewards still locked, each installment with its unlock date | `locked_ants` and `unlocks` |
| Mining rewards (restricted) | Pending entitlements in the mining ledger for an account below 1,000 credited sessions; not on Layer 1 yet | The A Network app |
| Pending | Transfers signed and queued, not yet sealed in a block | Wallets and the explorer |

From version 1.0.141 the A Network app shows Spendable, Vesting, Mining rewards (restricted) and Pending separately, each with an explanation, and opens Send for any wallet that has unlocked ANET. From version 1.0.142 it shows a banner with "Confirm wallet" while the account is held for an unconfirmed wallet (Section 15). `GET /accounts/<address>/unlock-status` states in plain words which actions a wallet can use and why.

## 13. ANET Core

**ANET Core** is the node and wallet software of A Network Layer 1. It is open source under the MIT licence at [github.com/A-Network-2026/anet-chain](https://github.com/A-Network-2026/anet-chain), written in Rust, and runs on macOS, Linux and Windows. The A Network app carries it as the phone node, a follower (Section 3). It follows the example of Bitcoin Core: one download that verifies the whole chain and holds a wallet. It is not Bitcoin Core and does not share its consensus model.

| Release | Content | Status |
| --- | --- | --- |
| 0.7.0 and 0.7.1 | Command-line wallet (0.7.0); AIP-2 at block 48,000 (0.7.1) | **Live** |
| 0.9.0 (14 December 2026) | AIP-3 at block 53,000 and AIP-4 at block 58,000; the release that runs the producer and public followers | **Live** AIP-3 and AIP-4 scheduled |
| 0.10.0 (19 December 2026) | AIP-5 (hash time-locked ANET) and AIP-7 (circulating ANET for every wallet) at block 60,000; the `GET /supply` report; followers readable by any website | **Live** AIP-5 and AIP-7 scheduled |
| 0.10.1 (19 December 2026) | A producer policy, not a consensus rule: the activation hold for accounts whose Mainnet Wallet is not confirmed (Section 15). Followers need no update | **Live** on the producer |
| 0.11.0 (20 December 2026) | AIP-8 at block 66,000: the bootstrap seats' fee shares to the owner's signing wallet, their one-time retirement, signed native burns (`POST /native/burn`) and an issuance cap that counts burns; `GET /burns` on every node and new `GET /supply` fields, also served by the producer; a supply and burns section in the explorer. Released as tag `v0.11.0` with `SHA256SUMS`, a software bill of materials and build provenance. The standby follower has run it since about 01:41 UTC and the producer since about 01:50 UTC on 20 December 2026; block 50,180, the first block of the 0.11.0 producer, was accepted by every follower. The Mac follower runs it too. Every other node, the Windows follower and the phone node included, must run it before block 66,000; a node on 0.10.x stops at block 65,999 and resumes once upgraded. The phone node comes with A Network app 1.0.143 (build 216), which awaits store submission (Section 28) | **Live** on the producer; AIP-8 scheduled for block 66,000 |

### What it does

- **Verifies.** Started without arguments, it downloads and checks every block from block 0 (Section 5), keeps following the network and shows a dashboard at `http://127.0.0.1:9090/`. It serves a read-only API: health, head, blocks, accounts, tokens, node status and its own ledger report.
- **Holds wallets.** Create, restore from a recovery phrase or private key, back up, receive, send, sign offline, broadcast and follow addresses, with locked and unlocked balances and the vesting schedule.
- **Needs no account.** Creating a wallet, receiving and sending ANET need no email, no A Network account and no mining.

| Task | Command |
| --- | --- |
| Create a wallet | `anet-cli wallet new NAME` |
| Restore from a phrase or private key | `anet-cli wallet restore NAME` |
| Back up | `anet-cli wallet export NAME --show-secret` |
| Balance, locked and unlocked, vesting | `anet-cli balance NAME-OR-ADDRESS` |
| Send | `anet-cli send --from NAME --to ADDRESS --amount 1.5` |
| Sign offline, then broadcast | `anet-cli tx sign … --out tx.json`, `anet-cli tx broadcast tx.json` |
| Watch an address | `anet-cli watch add NAME ADDRESS` |

### What it does not do

ANET Core creates no ANET. Installing it, generating wallets and sending transactions never issue coins: follower software has no block-production or credit path, and a block that adds native ANET outside sealed activation credits is rejected by every follower. Wallet balances and confirmations come only from blocks the user's own node verified.

> **Limit: Settlement still needs the producer.** Keys, signatures, verified balances and wallet recovery depend on no one. A transfer settles, however, only when the single block producer seals it, and today only the producer accepts new transactions (Section 21).

### Checking a download

Every release from 0.7.0 is built by GitHub from the tagged source, with `SHA256SUMS`, a software bill of materials and build provenance. Compare the checksum (`shasum -a 256 -c SHA256SUMS --ignore-missing`) and verify the provenance (`gh attestation verify <file> --repo A-Network-2026/anet-chain`), or build from source with `cargo build --release --locked`.

## 14. Self-Custody and Hosted Wallets

### App wallets: made on the phone, hosted while a server copy exists

Wallets created in A Network app version 1.0.137 or later are created on the phone: A Network receives the wallet address and a signature from it, never the recovery phrase. When an earlier app version created a wallet, A Network's server generated the recovery phrase, showed it to the user and kept encrypted copies: one under a server key, used to restore the wallet and recognize its addresses, and one under a key derived from the wallet PIN. While such copies exist, A Network can technically sign for the wallet after the user enters the wallet PIN in the app, so that wallet is a convenient hosted wallet, not an exclusively self-custodied one. The App Store serves app 1.0.127 until Apple approves 1.0.145, so a wallet created on an iPhone today is still made the earlier way.

**Remove server copy.** In the app (More, then Remove server copy), after confirming words from its recovery phrase, an account can have A Network delete every copy of the phrase it holds. This cannot be undone: A Network can no longer show or recover the phrase, and only the user's devices and written phrase restore the wallet. No ANET moves. Database backups made before the removal keep the encrypted copies until the hosting provider's backup schedule deletes them.

### ANET Core and the extension are self-custody

Keys created in ANET Core or ANET Core Wallet are generated on the user's device, encrypted there and never sent to A Network.

> **Important: Importing an app phrase is not self-custody.** Importing the app's recovery phrase into ANET Core or the extension makes a second copy of the same key. While A Network still holds an encrypted copy of that phrase, the wallet is not exclusively under the user's control.

### How to reach exclusive self-custody

1. In the A Network app 1.0.137 or later: write the recovery phrase down offline, then use Remove server copy. Or, for a separate wallet:
2. Install ANET Core and check the download (Section 13), or install ANET Core Wallet.
3. Create a **new** wallet there and write its recovery phrase down offline.
4. In the A Network app, send **unlocked** ANET to the new address. Coins still vesting can move only to a wallet with 1,000 sessions, so a new wallet receives them after they unlock.
5. Keep the app wallet for mining: mining rewards are credited only to the account's Mainnet Wallet, and the new wallet carries no sessions or mining rights.

Self-custody inside the app is **Live**: wallets are created on the phone from app 1.0.137, and Remove server copy deletes A Network's copies after the user confirms a backup.

A Network never asks for a recovery phrase, private key, password or PIN. Store a recovery phrase offline in at least two places.

## 15. Migration Wallet Retirement and Legacy Wallet Recovery

Earlier versions let an account save a separate "migration wallet" address for a future Layer 1 migration. With the account's own wallet, the app showed two addresses, which many users read as two wallets. Layer 1 credited the account's wallet and used a saved migration address only for an account without one.

### Retired on 19 December 2026

| Item | Rule |
| --- | --- |
| New migration wallets | Cannot be set: `POST /wallet/migration-address` answers 410 Gone. The A Network app from version 1.0.140 no longer shows the screen |
| Existing records | Kept read-only as history. No funds were moved, no keys deleted and no balance changed; every address keeps what it holds and stays valid on Layer 1 |
| Where rewards go | Only to the account's Mainnet Wallet (Section 16) |
| Validators and voting | Validator candidates no longer need a migration wallet; voting does not require one |
| New users | Never asked for a migration wallet |

### Legacy addresses

Older app versions gave some accounts a wallet address derived from a hash of the private key. No signature recovers to such a **legacy** address, so ANET credited to it could not be moved by an ordinary signed transfer. On 19 December 2026, about 89,700 accounts whose wallet was a legacy address were re-pointed to the **signing address** of the same recovery phrase, ahead of the first Genesis Unlock credits. The old address stays on record. Addresses that hold anything on Layer 1 are not re-pointed automatically, accounts whose server copy cannot be read are held until the user confirms the wallet in the app (below), and once Layer 1 can credit an account, its wallet can no longer be re-pointed, because Layer 1 credits rewards per address. Nothing is re-pointed to an address of a different phrase.

> **Deadline: On-chain legacy migration closes at block 58,000.** A wallet migration moves a legacy address's coins to its signing address by revealing the legacy key. From block 58,000 (AIP-4) every node refuses wallet migrations, because no follower can check that the two addresses belong to the same person. Anyone holding ANET at a legacy address must move it with the app before that block. No wallet migration had been recorded on Layer 1 by block 49,842. A census of every funded Layer 1 address at block 50,133 found that the only legacy addresses holding coins are the two bootstrap seats, which AIP-8 retires at block 66,000 (Section 28).

**Scenario D (existing migration wallet).** An address that already holds settled assets keeps them. Its keys remain valid, the retirement moves and confiscates nothing, and the holder can send its spendable ANET with any compatible wallet that holds its key.

### Legacy wallet recovery and the activation hold

An account is **held** when its Mainnet Wallet is not confirmed. While it is held, Layer 1 does not activate its mining rewards and does not count it as a validator. Its sessions are kept and nothing is lost; activation follows confirmation.

| Item | Rule |
| --- | --- |
| Who is held | Accounts whose Mainnet Wallet is not confirmed: A Network's server cannot read the encrypted copy of the recovery phrase, the wallet is not a signing wallet, it is a legacy wallet held on the phone, or it is a migration wallet |
| Effect | No activation of mining rewards and no validator seat until the wallet is confirmed. Sessions are kept and nothing is lost |
| How to confirm | The wallet repair guide in the app: confirming the recovery phrase, a phone backup, a restore or a replacement wallet. The app shows a banner with "Confirm wallet" |
| After confirmation | Activation follows (Section 8) |
| Changing the wallet | A held account may switch to a new wallet, and so may any account under 1,000 sessions. Once Layer 1 can credit an account, its wallet can no longer be re-pointed |
| Enforcement | ANET Core 0.10.1 on the block producer, a producer policy and not a consensus rule; followers needed no update |
| Applied | 19 December 2026, to 69,680 of the 160,200 accounts scanned |

> **Limit: Five accounts cannot confirm yet.** Five accounts whose recovery phrase exists only on the phone, with a legacy wallet, cannot clear the hold in app 1.0.142. A proof-of-key path is planned for the next app version.

## 16. Mainnet Wallet Integration

Each A Network account has exactly **one Mainnet Wallet**: the signing address of the account's recovery phrase. It is the address the app shows as the wallet and the address Layer 1 credits at the Genesis Unlock. Mining rewards cannot be redirected to an address typed into the app.

### Getting started

| To mine | To hold and send ANET without mining |
| --- | --- |
| 1. Create an account in the A Network app and verify the email address. The email is the account's permanent identity and cannot be changed (`POST /change-email` answers 403).<br> 2. The app creates the Mainnet Wallet and shows its recovery phrase.<br> 3. Back the phrase up offline and set a wallet PIN.<br> 4. Start the first six-hour session. | 1. Install ANET Core or ANET Core Wallet.<br> 2. Create a wallet and back up its phrase. No email, account or mining is needed.<br> 3. Receive unlocked ANET from anyone.<br> 4. Send it to any address. |

### Signing in is not custody

Websites that need an account, such as the Member Portal, the DEX and NFT Identity, sign in with one A Network account through ANET Auth (OAuth 2.0 with PKCE). The methods are approval in the A Network app with number matching, the account's email and password, and a linked EVM wallet that signs a Sign-In with Ethereum message; Pi sign-in is supported and shown once enabled. No method asks for or uses a recovery phrase or private key. Linking a sign-in method requires a recent email-and-password sign-in and, for a wallet, that wallet's own signature, and the account's email is told about every new method.

### Interoperability

The app, the extension and ANET Core send to each other in every direction; a `.ant` name can stand for an address, and the wallet resolves it again just before signing. Every transfer is an ordinary signed Layer 1 transaction (Section 20).

## 17. Restricted Mining Rewards

Mining rewards are restricted in two stages, and the restrictions follow the coins, not the account or the app.

| Stage | Where the rewards are | What they can do |
| --- | --- | --- |
| Pending entitlements | Mining ledger, before the account has 1,000 credited sessions | Nothing on Layer 1: they cannot be sent, traded, bridged or spent. They become native ANET only at the Genesis Unlock |
| Locked (vesting) | On Layer 1, in the Mainnet Wallet, after activation | Can move only by transfer to a wallet with 1,000 sessions, keeping their unlock dates |
| Unlocked | On Layer 1 | Circulating ANET: any use (Section 19) |

### What locked coins cannot pay for

| Operation | Locked coins |
| --- | --- |
| Transfer to a wallet with 1,000 sessions | Allowed; the coins keep their unlock dates |
| Transfer to any other wallet | Refused |
| Native DEX: swaps, liquidity, pools, wrapping | Refused |
| Bridge export | Refused |
| `.ant` names, Creator NFTs, ANRC-20 operations | Refused |
| Hash time-locked swap (AIP-5, from block 60,000) | Only for a recipient with 1,000 sessions; unlock dates kept through escrow, claim and refund |
| Native burn (AIP-8, from block 66,000) | Refused: a wallet can burn only its unlocked coins |
| Network fee | Paid from unlocked coins first. A wallet with no unlocked coins may pay the fee from locked coins; those coins stay locked, with their original unlock dates, in the fee recipients' wallets, so nothing unlocks early |

These rules are consensus rules in `src/vesting.rs`, applied by the producer and by every follower to every block. They do not depend on the app, a website or an API: a modified app or a compromised website cannot make an invalid transaction valid.

### The required scenarios

| Scenario | Result under the rules in force |
| --- | --- |
| A. An outside investor installs ANET Core, creates a wallet and receives 100 circulating ANET | Sessions stay 0; the ANET is spendable and can be sent on, paying the network fee; nothing is minted; no validator seat or mining right is granted |
| B. A miner with 500 sessions imports its wallet into ANET Core | Sessions stay 500; rewards stay pending and nothing is activated early; ANET it receives separately stays spendable; the 1,000-session rule cannot be bypassed |
| C. A miner reaches 1,000 sessions | Activated once; vests on the published schedule; only released coins become spendable, and they can go to miners and non-miners; no second activation for the same sessions |
| D. An existing migration wallet holds settled assets | Assets stay accessible with the same keys; the retirement moves nothing; a forged signature is rejected |
| E. An outside investor buys 100 wANET on BNB Chain | Can hold and trade it on BNB Chain; it cannot become native ANET; nothing is minted on Layer 1; native supply is unchanged |
| F. A wallet holds locked rewards and 100 ANET received by transfer | The locked rewards stay locked; the 100 ANET is spendable; the fee is paid from it first; no operation spends more than the spendable balance (see the fee row above for a wallet with only locked coins) |

Each scenario is an automated test on the producer's block building and a verifying follower (`state::tests::v6_scenarios` in ANET Core 0.10.0). All six passed on 19 December 2026. On the same day the owner kept AIP-2's fee rule (AIP-7): a wallet holding only locked coins may pay the network fee from them, and those coins stay locked, with their unlock dates, in the fee recipients' wallets, so nothing unlocks early.

## 18. Genesis Unlock and Vesting

The Genesis Unlock (Section 8) credits a wallet's mining rewards on Layer 1 as **locked** coins. They unlock in four equal installments:

| Time after the wallet's first activation | Unlocked |
| --- | ---: |
| At activation | 0% |
| 6 months (180 days) | 25% |
| 9 months (270 days) | 50% |
| 12 months (360 days) | 75% |
| 15 months (450 days) | 100% |

> **Live: The first Genesis Unlock.** At block 49,996 (19 December 2026, 13:06 UTC) the first wallet reached 1,000 verified sessions and Layer 1 activated its recorded rewards: 6.96486819 ANET to `ANET799255073DA8C2138CD62AF53FFE1E88D29E`, verified by every follower. All of it is locked; a quarter unlocks on 18 June 2027, 16 September 2027, 15 December 2027 and 14 March 2028.

- **Anchor.** The schedule starts at the wallet's first activation, recorded in its `SessionActivation` record (`vesting_anchor_ms`). The anchor never moves.
- **Months and days.** A month is 30 days, and each unlock time is rounded up to the next 00:00 UTC.
- **Installments.** Each credit is split into four installments of ⌊credit/4⌋ ANTS; the last also takes the remainder.
- **Later credits.** Rewards activated later for the same wallet use the same four dates; an installment whose date has already passed is unlocked at once.
- **Moving locked coins.** A transfer to a wallet with 1,000 sessions carries its installments, earliest first, with their unlock dates.
- **Clock.** Unlocks are judged on the time of the block that seals an operation. A node waits for a block dated more than two hours ahead of its own clock, as in Bitcoin, so no block can be dated ahead to unlock coins early.

### Example

A hypothetical wallet is first activated on 21 December 2026 at 10:00 UTC with 2.62144 ANET (1,000 sessions at 262,144 ANTS). It unlocks 0.65536 ANET at 00:00 UTC on each of 20 June 2027, 18 September 2027, 17 December 2027 and 16 March 2028. Because no wallet had been activated by block 49,912, no mined ANET can unlock before 18 June 2027.

### History of the rule

Version 4.3 introduced the schedule for moving mined coins out of Layer 1 only, and said peer-to-peer transfers were never gated. AIP-2 (Version 5.10, block 48,000) made the lock travel with the coins and made every node check it; the Version 4.3 statement is superseded. Coins credited through the bridge before the one-way policy were never mined and carry no lock. To check a wallet, read `locked_ants`, `unlocked_ants` and `unlocks` at `GET /accounts/<address>` on any node; a node that enforces AIP-2 reports `"aip2_height": 48000` in `/node/status`.

## 19. Circulating ANET Ownership

The 1,000-session rule restricts **mining rewards**. It does not restrict who may own circulating ANET.

> **Rule: Any wallet can hold and send unlocked ANET.** Since block 48,000 (AIP-2), a wallet with fewer than 1,000 sessions, even zero, such as an ANET Core wallet that belongs to no mining account, can receive, hold and send circulating (unlocked) native ANET, paying the normal network fee. Nobody can bypass the restrictions on their own mining rewards: activation still needs 1,000 credited sessions, activated coins still vest, locked coins move only to wallets with 1,000 sessions, and every other debit uses only unlocked coins.

Before block 48,000 both the sender and the recipient of a native transfer needed 1,000 sessions. That universal recipient restriction is retired. Spendability is decided by consensus, from the coins' unlock state, never by a purchase label or a database flag.

**Example on the chain.** At block 49,912 the wallet `ANETB7D253831AFBB32891FB29F9A18860F5C508` held 137.27231652 ANET, all unlocked, with 0 sessions: coins credited one for one for wANET (BNB Chain) deposited to the old AnetSwap bridge before the one-way policy, which it can send to any address.

### What receiving ANET does not grant

Receiving or holding ANET never grants sessions, mining rewards, activation, a validator seat or a vote. Owning several wallets grants no extra mining rights: sessions belong to accounts and phones, not to addresses (Section 8).

### What a wallet with no sessions can do

| Action | Wallet with fewer than 1,000 sessions | Status |
| --- | --- | --- |
| Receive, hold and send unlocked ANET | Yes | **Live** block 48,000 |
| Receive locked (vesting) coins | No: locked coins go only to wallets with 1,000 sessions | **Live** |
| Trade unlocked ANET on the native DEX | Until block 60,000 only with 1,000 sessions or a historical bridge-funded wallet; any wallet from block 60,000 (AIP-7) | **Scheduled** |
| Lock unlocked ANET in an atomic swap | From block 60,000 (AIP-5 and AIP-7) | **Scheduled** |
| Burn its own unlocked ANET | From block 66,000 (AIP-8), with a signed request that pays the network fee | **Scheduled** |
| Register, buy or receive `.ant` names; buy Creator NFTs | No: 1,000 sessions and an earlier sealed settlement (Versions 4.8 and 5.1); unchanged | **Live** |
| Create ANRC-20 tokens | No: 1,000 sessions, not a bootstrap seat (Version 4.5); unchanged | **Live** |
| Export to wANET (BNB Chain) | No, unless it is a historical bridge-funded wallet: exports need 1,000 sessions, and they are closed for everyone | **Live** closed |
| Hold an NFT Identity | Yes; it has no session minimum | **Live** |
| Validator seat; vote | No: 1,000 and 100 credited sessions | **Live** |

## 20. Native P2P Transactions

A **native P2P transfer** moves ANET from one Layer 1 address to another. It is a blockchain transaction, signed by the sender's key and checked by every node. It is different from a P2P *trade*, which exchanges ANET for another asset (Section 22).

### What a transfer contains

`from`, `to`, `amount_ants`, `fee_ants`, `nonce`, `timestamp`, `chain_id`, an optional `memo` and the sender's `signature`.

### What every node checks

| Check | Rule |
| --- | --- |
| Signature | A low-s secp256k1 signature that recovers to `from`, over a message bound to the chain ID |
| Addresses and network | `ANET` plus 36 capital hexadecimal characters; the chain ID must be `anet-private-mainnet-1` |
| Replay protection | The nonce must be the next one for the sender: a repeated, stale or skipped nonce is refused, and a duplicate cannot be queued twice |
| Fee | Exactly 25,000 ANTS from block 44,650 (amendment 4.9) |
| Value range | Amount plus fee at most 21,000,000 ANET (amendment 5.2) |
| Balance | Amount plus fee covered by the sender's balance after its queued transfers; unlocked coins are used first, and any locked part may go only to a wallet with 1,000 sessions (AIP-2) |
| Arithmetic and supply | Checked 64-bit integer arithmetic: overflow or underflow rejects the block. A transfer moves ANET and never creates it |

Transfers work in every direction: miner to miner, miner to non-miner, non-miner to miner and non-miner to non-miner, and between the A Network app, ANET Core Wallet and ANET Core. The only condition is that the coins sent are unlocked, or that the recipient has 1,000 sessions for locked coins. In the A Network app, Send makes such a transfer; the app does no trading (Section 3).

### Settlement and fees

The producer seals an accepted transfer in its next block, usually within seconds. With a single producer there are no competing forks, so a sealed transfer is final and cannot be reversed. The fees of each block are split equally among the block's fee-recipient validators (`fee_per_miner`); the remainder goes to the fee reserve. Since block 44,650 this is the only payment to validators, and it creates no ANET. The same fixed fee is paid by 25 kinds of signed action: DEX (6), bridge export, portal lock, ANRC-20 (3), `.ant` (9) and Creator NFTs (5), and from block 66,000 by the native burn (AIP-8). Mining sessions, activation, sign-in, read-only requests, NFT Identity issuance and failed actions pay no fee.

**Use to date.** Ten native transfers had been sealed in the whole history of mainnet by block 49,842, all before block 44,650. Transfers sealed since then, the wallet fee transfers included, are counted day by day at `GET /stats/daily`. Little ANET has circulated so far, because the mined coins activated so far are still vesting.

## 21. P2P Networking and Node Participation

Peer-to-peer *transfers* (Section 20) and peer-to-peer *node networking* are different things. This section is about nodes.

### How a follower joins and stays in sync

- **Discovery.** A node starts from its configured peers and the seed list at `GET /network/seeds`. On 19 December 2026 the list named three seeds, all operated by the founders.
- **Compatibility.** A peer must serve the same chain ID and genesis hash; incompatible peers are rejected.
- **Sync.** Blocks are downloaded in pages of at most 256 from one or more peers, verified one by one (Section 5) and stored in an embedded database. On restart a node re-verifies its store; corrupted data is dropped and downloaded again.
- **Peer states.** Each peer is classified as in sync, behind, ahead, divergent, incompatible, unreachable or rejected. A node follows the furthest-ahead peer whose data verifies. A conflicting block is reported as divergent and never adopted.
- **Independent audit.** `anet-private-mainnet --verify-peer <node_url> --expect-chain-id anet-private-mainnet-1 --verify-once` re-checks a peer's whole history without a database or keys.

Public followers run ANET Core and publish their ledger report at `/node/status`: `https://follower.a-network.net` (a cloud follower, ANET Core 0.12.1, since 28 December 2026) and `https://anet-private-mainnet.onrender.com` (the standby, ANET Core 0.12.3). On 2 January 2027 both reported the producer's tip. The Windows follower `https://anet-i5.tailaadc35.ts.net` did not answer; it ran 0.10.0 on 20 December 2026 and must run 0.11.0 or later before block 66,000 (Section 13).

### Limits

Only the producer accepts new transactions today (`POST /transactions`); followers are read-only. Followers that relay transactions to the producer are planned (Section 5, phase 0). Seed nodes help discovery and have no authority over transactions or blocks. Peer-to-peer connectivity does not make consensus decentralized. Anyone can run a node: see the [Run a node](https://a-network.net/node/) page and the [Guide](https://a-network.net/guide/).

## 22. Outside Investor Accessibility

This section is about what a person who does not mine can actually do. It is not an offer or a recommendation (Section 31).

| Possible today | Not possible |
| --- | --- |
| Create an ANET Core wallet without an account.<br> Receive unlocked ANET from a willing holder by native transfer, then hold or send it.<br> Buy and sell wANET (BNB Chain) on PancakeSwap: a different asset (Section 24).<br> Practise a P2P trade on the P2P Testnet with free test tokens, which have no value. | Buying native ANET from A Network: A Network does not sell native ANET.<br> Getting sessions, mining rewards, validator seats or votes by buying anything.<br> Turning wANET into native ANET.<br> Using the native DEX without 1,000 sessions, until AIP-7 is active.<br> Buying on the P2P market before block 60,000.<br> Trading or buying in the A Network app (Section 3). |

> **Supply: Very little native ANET can be bought.** A buyer can only buy from a willing seller. At block 54,868 (2 January 2027) the unlocked native ANET on Layer 1 was the 251.89 ANET of legacy-era issuance, most of it in one wallet and the native DEX pool. The 98.84 ANET of mining rewards activated by then were all still vesting, and mined coins cannot unlock before 18 June 2027 at the earliest. Until then, unlocked native supply stays very small, and no one can promise that native ANET will be available in any amount or at any price.

### P2P trading

A P2P trade exchanges ANET (L1) for another asset. It is trustless only when both sides settle on-chain by rules neither party controls. A payment made outside both blockchains, such as a bank transfer or cash, can never be verified by the blockchain and is never trustless. A Network runs no administrator-controlled escrow or custody for trades.

| Market | How it settles | Status |
| --- | --- | --- |
| P2P market for ANET (L1) (website DEX, P2P tab; ANET Core Wallet app) | A seller offers ANET (L1) for USDT or wANET (BNB Chain); USDC, which the contract also accepts, is not offered for new trades since 28 December 2026 because its issuer can upgrade it. The buyer locks the payment in AnetAtomicSwap v2 on BNB Chain under the SHA-256 hash of a secret; the seller locks the ANET for the buyer on Layer 1 under the same hash (AIP-5); the buyer claims the ANET by revealing the secret, and the seller is paid, by the keeper or the website. Each side gets its funds back after its timeout. Coins still vesting can be sold only to buyers with 1,000 sessions. Offers and trade references are kept at `api.a-network.net/p2p`; every transfer is on-chain and A Network never holds the funds | **Scheduled** opens at block 60,000 (AIP-5); readiness approved 30 December 2026 |
| P2P Testnet (practice) | The same steps on `anet-testnet-1` and BNB Smart Chain's testnet, with test tokens from faucets, its own keeper and its own records | **Live** January 2027; test tokens have no value |
| PI/ANET market (AIP-1) | A Layer 1 escrow paid against payments attested from Pi's public ledger; requires an NFT Identity and 1,000 verified sessions; offered only on a-network.net | **Draft** planned for 2027 and only after A Network holds the licences it needs |
| Off-chain deals (fiat, cash, other) | Rely entirely on trust between the parties | Not offered by A Network |

### The P2P market

| Item | Rule |
| --- | --- |
| Opening | Layer 1 block 60,000, when AIP-5 activates. The owner approved the market's readiness on 30 December 2026, so trading opens by itself once the producer and a follower both report that block, and then stays open. Before it the backend refuses purchases; the P2P Testnet is open for practice |
| Sign-in | An A Network account, or ANET Core Wallet alone: the wallet signs a one-time challenge and gets a 12-hour session. A wallet seller offers unlocked ANET and is paid to its own BNB Chain address |
| Contract | AnetAtomicSwap v2, `0x674b4843193178e9b449aebdddd86b43eab763a5` on BNB Chain. The fee and the treasury are fixed in the contract, which has no owner and no administrator; its fee can be at most 1% |
| Fee | 0.25% of the payment, paid by the buyer on top of the price; the seller receives the full price. The fee is kept only when a trade completes, and a refund returns everything. It accrues in the contract, and anyone can send it to the EVM Reserve Treasury (`sweepFees`) |
| Keeper | `0x6e4429608626ed21d84bf968e530e235a379a780`, since its rotation on 19 and 20 December 2026, pays the BNB gas for claims and refunds. It can only pay a lock's own recipient or sender. The earlier keeper `0xf852f29af6b77effca774f33d31363e4d4dde775` has no role |
| Refunds | Automatic: the keeper refunds expired locks on both chains, and Recover finishes a trade on-chain without the website's API |
| Website | Pays only into the published contract and checks its fee on-chain |
| AnetAtomicSwap v1 | `0xe3a4898d6a0e92e9f3c1017ed8874e565340d3e5`, deployed on 19 December 2026 without a fee, was never used and is superseded by v2 |

The P2P fee is a service charge paid in USDT, USDC or wANET (BNB Chain). It is not interest, a dividend, a profit share or a yield, and it creates no ANET.

## 23. Native DEX and Liquidity

The native DEX is a fixed-function exchange inside the node: constant-product pools, pool creation, adding and removing liquidity, swaps, and wrapping ANET one for one into wANET (L1) and back. Every operation is signed by the wallet that pays, pays the 25,000 ANTS network fee and is recorded in a block. Each pool keeps its own liquidity-provider fee (0.30% in the ANET–wANET (L1) pool).

| Who can trade | Rule | Status |
| --- | --- | --- |
| Until block 60,000 | Wallets with 1,000 sessions, or historical bridge-funded wallets, with unlocked ANET only (AIP-2) | **Live** |
| From block 60,000 (AIP-7) | Any wallet, with unlocked ANET only; coins still vesting stay out of the DEX | **Scheduled** |

### Pools at block 49,912

| Pool | Reserves | Classification |
| --- | --- | --- |
| ANET–wANET (L1) | 103.58788776 ANET and 0.00968966 wANET (L1); one liquidity provider (`/dex/pools`, updated 17 December 2026) | Funded by a wallet |
| ANET–USDC | 10 ANET, created by an administrator at block 44 without a wallet debit | Bootstrap state: not real liquidity, not counted, closed to deposits |

### When liquidity counts as real

Version 3.9 set the gates that still apply. A pool contribution must debit a named wallet through a signed, nonce-protected request; a paired reserve asset must be registered with its chain, contract, reserve address and proof policy; its backing must be queryable on the public chain; no administrator top-up may count; stablecoin, Bitcoin and EVM reserves are accounted separately; and the interface must disclose price impact, impermanent loss, custody, fees, withdrawal availability and the absence of guaranteed yield before it accepts a contribution. The word "audited" is never used without naming the auditor, the report, the version and the open findings.

### External markets

The Trade tab of the website DEX trades wANET (BNB Chain) and other assets on their own chains: PancakeSwap V2 on BNB Chain, Uniswap V2 on Ethereum and Jupiter on Solana. Orders are signed in the user's own wallet and settle on those public venues; A Network runs no order book, custody or withdrawal queue and cannot reverse a trade. At BNB Chain block 140,220,799 the PancakeSwap V2 wANET/WBNB pair held 1,007.19 wANET and 33.46 WBNB.

The interface charges a fee of 0.875% of the input on BNB Chain and Ethereum, paid to the EVM Reserve Treasury `0x9C7C1058fdc9b710f688ECb7562924D9AE771417`, and 0.87% of the output on Solana (Jupiter accepts whole basis points), paid to the Solana treasury or waived, with a notice, when the treasury has no account for the output token. On BNB Chain the AnetFeeRouter contract `0x3eb86b47c570773f55476432ac8fdf9ec9cc9774` takes the fee atomically inside the swap, so a failed swap is never charged. On Ethereum the interface simulates the swap first and collects the fee before it (Version 4.6). Pool fees go to liquidity providers, not to A Network, and liquidity and exports carry no interface fee. The interface fee is a service charge: it is not interest, a dividend, a profit share or a yield.

No one sets, seeds, targets or guarantees a price for ANET (L1) or wANET (BNB Chain), and nothing makes their prices equal.

## 24. Native ANET and wANET Separation

Three labels are used everywhere: in this paper, the website, the app and the explorer.

| Label | What it is | Supply | How it is created | Becomes native ANET? |
| --- | --- | --- | --- | --- |
| **ANET (L1)** | The native coin of A Network Layer 1 | At most 21,000,000 | Only by mining activation (since the issuance checkpoint, Section 30) | It is native ANET |
| **wANET (L1)** | ANET wrapped on the native DEX (token symbol WANET on Layer 1) | Equal to the ANET locked by wrapping: 1.00000000 at block 49,912 | By wrapping native ANET one for one | Yes: unwrapping returns the same ANET, a closed loop inside Layer 1 |
| **wANET (BNB Chain)** | BEP-20 token `0x791055A7d52AA392eaE8De04250497f33807E46A`; its on-chain name and symbol are "A Network" and "ANET" and cannot change | Fixed 21,000,000 | Minted once at deployment | Never |

> **Never: Two assets, two supplies.** ANET (L1) and wANET (BNB Chain) are distinct assets on different blockchains with separate supply accounting. Their two 21,000,000 figures are never added into a 42,000,000 total, and purchased wANET can never become native ANET (Section 25).

### wANET (BNB Chain) on-chain facts

Read from the contract at BNB Chain block 140,220,799: `totalSupply()` 21,000,000, `decimals()` 18, `owner()` the zero address. Ownership was renounced on 24 May 2026, so `mint()`, `pause()`, `unpause()` and `setBlacklist()` are permanently disabled.

![Figure 4. wANET (BNB Chain) original allocation, separate from native ANET](../whitepaper-v6.0-wanet.svg)

*Figure 4. wANET (BNB Chain) original allocation, separate from native ANET. File: [whitepaper-v6.0-wanet.svg](../whitepaper-v6.0-wanet.svg).*

### Original allocation: 50% / 50% co-founder stewardship

All 21,000,000 were minted to the deployer address `0x56f4609cf91c26d1e472e909cad5043cb22ed002` in two transactions, at BNB Chain blocks 88,423,050 (1,000,000) and 88,424,212 (20,000,000). At block 88,424,978 the deployer sent 10,500,000 (50%) to `0x5a7a8911c054eeedf366ae1ae4813ac99f070582` and kept 10,500,000 (50%). The equal split can be checked on-chain. That the two halves are held in stewardship by the co-founders [@Joel_Dupalco](https://x.com/Joel_Dupalco) and [@Digitalgold1979](https://x.com/Digitalgold1979) is the project's statement (Version 5.10); addresses do not show their owners. The stewards hold tokens as ordinary holders, with no administrative rights over the contract.

### Where wANET is now

The original allocation is not today's distribution. At BNB Chain block 140,220,799:

| Holder | wANET (BNB Chain) | Notes |
| --- | ---: | --- |
| AnetBridgeVault `0x3143…8B49` | 10,499,898.020349 | Includes 10,499,798.02 deposited on 25 May 2026, which Version 5.10 identifies as the @Joel_Dupalco half; released only against ANET burned on Layer 1; paused |
| All other addresses | 10,500,101.979651 | Includes the PancakeSwap V2 pool (1,007.19) and holders' wallets |
| **Total** | **21,000,000** | Fixed |

Live balances, the vault's release counter and the treasury addresses are on [Proof of Reserves](https://a-network.net/reserves.html) and [Tokenomics](https://a-network.net/tokenomics/), read directly from BNB Chain in the visitor's browser.

**Scenario E.** Buying wANET (BNB Chain) gives no right to redeem it for native ANET, no claim on Layer 1 supply and no mining entitlement. It can be held and traded on BNB Chain; no native ANET is created and native supply does not change. No price relation between the two assets is guaranteed.

## 25. One-Way Bridge Policy

Since Version 4.4 the bridge between Layer 1 and BNB Chain runs in one direction only, and that is a consensus invariant.

> **Invariant: Nothing external becomes native ANET.** No purchase, transfer, swap, liquidity activity, wallet movement or completion of 1,000 sessions can turn wANET (BNB Chain), BNB or any other deposit into native ANET. In the node, `one_way_bridge_in_active()` returns `true` with no switch, the legacy credit route answers 410 Gone, and every follower refuses a block that carries a bridge credit after the issuance checkpoint.

### The permitted direction

Mined, unlocked ANET (L1) → an export signed by an eligible wallet (1,000 sessions, or a historical bridge-funded wallet) burns it on Layer 1 → the AnetBridgeVault releases the same amount of wANET (BNB Chain) from the fixed supply. Coins still vesting cannot be exported (AIP-2).

| Vault parameter (read on-chain at BNB Chain block 140,220,799) | Value |
| --- | --- |
| Contract | `0x31438362a7667ce5559500023D025c7c14168B49` |
| Release signatures | EIP-712, 2 of 3 signers: `0x2b6F…3826`, `0x56Df…9529`, `0xF47b…A78B`. Each signer checks the export on its own node, including the wallet's signature, before signing |
| Administrator | The AnetVaultGovernor contract `0x3d46…8352`, which acts only with the signatures of the current signers; no person holds an administrator key. Parameter changes wait 48 hours |
| Caps | 10,000 per release; 50,000 per recipient and 250,000 in total per rolling 24 hours |
| Protections | Each burn ID is released once; the administrator cannot mint, release or rescue the vault's wANET |
| State | Paused |

**Exports are closed.** The Layer 1 export switch is off and the vault is paused. No export burn has ever been recorded on Layer 1; the vault's `totalReleased` counter reads 0.00000001 wANET, from a canary test of November 2026. Earlier inbound credits made before the one-way policy (241.89019714 ANET at block positions 169, 1,809, 1,813 and 1,816, mostly wANET (BNB Chain) converted one for one) remain valid and spendable by their owners. The AnetSwap deposit contract (`0x1A1A…7Fb8`) was retired on 30 December 2026: it was paused at BNB Chain block 142,370,511, the 24 deposits never credited on Layer 1 were refunded to their senders, and 29 of its 30 deposits are marked processed, one deposit of 0.99 USDT awaiting confirmation. Deposits to it create nothing on Layer 1.

**Unwrapping wANET (L1) is not a bridge.** wANET (L1) is native ANET wrapped on the native DEX, and unwrapping it releases the escrowed native ANET one for one: no ANET is issued and nothing crosses to or from BNB Chain. Any wallet may unwrap from block 60,000 (AIP-7). Unwrapping is unrelated to the one-way bridge with BNB Chain, and so are the native burns of AIP-8: a burn is never an export, so the vault releases no wANET (BNB Chain) for it.

### Reversible bridge for miners (AIP-6)

**Draft** AIP-6 proposes that an export lock ANET in a protocol escrow instead of burning it, so that a miner can later bring back to Layer 1 up to the amount that same wallet exported, by returning wANET to the vault. Mining would earn this right; buying wANET would not. Every node would check that the escrow equals exports minus returns, and native supply would never grow. It is not implemented and has no activation height. It needs a specification review, an implementation, a public devnet, an independent security audit and owner approval, and it recommends that exports stay closed until it is active.

## 26. NFT Identity

**NFT Identity** is an optional, native Layer 1 record: one per wallet, non-transferable, with no transfer operation at all. Its id is `ANID-` plus the first 20 capital hexadecimal characters of SHA-256 of `anet-nft-identity-v1|` and the owner's address, so each wallet has exactly one. The owner signs a claim that binds the identity's metadata and artwork hashes to the wallet; after A Network's backend verifies the payment, the producer seals it as an `NftIdentity` record. In the A Network app, approving the claim signature is free; the payment is made on the website (Section 3). Issuance moves no ANET and pays no network fee. Records are accepted from block 44,650, and 1,130 had been sealed by block 49,842.

| Item | Terms |
| --- | --- |
| Price | Once: 20 PI for accounts registered before 1 January 2027, 00:00 UTC, and 40 PI for accounts registered from then on. A Network's server sets the price from the account's registration time, and the portal shows it before payment; existing orders keep their amount. Payments enabled since 2 December 2026 |
| Where | The NFT Identity portal on the website: Sign in → Pay → Create → Done. Not sold inside the mobile apps |
| Payment | A direct PI transfer to A Network's Pi Mainnet wallet `GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5`; each order has its own exact amount, so a memo is optional; confirmed on the Pi blockchain before issuance |
| Badges | Blue 5 PI and Gold 10 PI per 30 days; Gold requires Blue; both become permanent after 1,000 verified sessions |
| Minimum sessions | None |
| Required for | Publishing Creator NFTs; the planned PI/ANET market (Section 22) |
| Refunds | Non-refundable after successful issuance, except as the NFT Payment and Non-Refundable Policy or the law requires |
| Policies | [NFT Identity Terms](https://a-network.net/nft-identity-terms.html) (nft-terms-2026-12-19), [NFT Payment and Non-Refundable Policy](https://a-network.net/nft-payment-policy.html) (nft-payment-2026-12-19), [Badge Policy](https://a-network.net/badge-policy.html) (badge-2026-12-03), [Privacy Policy](https://a-network.net/privacy.html) (privacy-2026-12-11) |

### What NFT Identity is not

It is not KYC, does not replace Pi Network KYC and is not a legal identity. It is not an investment and gives no financial return, no better rates, no mining rewards and no voting power. It is never required to mine or to send, receive or export ANET. It cannot bypass mining restrictions: it changes no session count, activation or vesting schedule. Followers verify the owner's signature, the id and its uniqueness; they cannot verify the PI payment, which is checked by A Network's backend.

## 27. ANRC-20 and Ecosystem Applications

### ANRC-20 native tokens

ANRC-20 is a fixed-function token registry in the node, not a smart-contract standard. A token has a unique symbol (1 to 16 characters from A–Z, 0–9, `_` and `-`; ANET and WANET reserved), a name, 0 to 18 decimals, an owner and a fixed or owner-mintable supply that always equals the sum of balances; there is no burn and no administrative override. Creating a token requires a wallet with 1,000 completed sessions that is not a bootstrap seat. Every operation is signed with a per-wallet, per-action nonce and pays the network fee. Token balances are separate from ANET: no token operation creates, destroys or moves native ANET. On mainnet the tokens CJ, CJC and DG (1,000,000 each, created on 22 October 2026) exist, besides the internal WANET of the DEX.

### `.ant` names

A `.ant` name gives a Layer 1 wallet a readable identity that resolves to an address. Names are ASCII labels of 1 to 62 characters; `anet.ant` and `wanet.ant` are reserved. Owners can transfer, point, list and sell names in a native market with fixed-price, auction and domain-auction listings (minimum bid 10,000 ANTS) and keyless escrow. Ownership is permanent, with no registration fee, renewal fee or commission beyond the network fee. Registering, buying, bidding and receiving a name need 1,000 sessions and an earlier sealed settlement; operator bootstrap seats are excluded. `.ant` is not an internet domain and does not resolve in browsers or DNS.

### Creator NFTs and the A Network Marketplace

Creator NFTs (from block 45,000) are 1/1 native tokens with the SHA-256 of their artwork and details. Only a wallet with an NFT Identity can publish one; the creator fixes a royalty of 0 to 10%, paid on every sale. Owners list at a fixed price of at least 10,000 ANTS, and a sale settles on Layer 1 in one step. Buying needs 1,000 sessions and an earlier sealed settlement. There is no platform fee or commission, and A Network never holds the ANET or the NFTs traded. The [Marketplace](https://a-network.net/marketplace/) is a website that reads tokens from any node; artwork that breaks the Marketplace Terms can be hidden from A Network websites without changing the token. Publishing and buying are signed with ANET Core Wallet or ANET Core; the A Network app signs only Creator NFT transfers (Section 3).

### Other applications

- **A Network app**: mining, the Mainnet Wallet and the phone node; it signs sign-ins and transfers, not trading, purchases or minting (Section 3).
- **ANET Core Wallet**: a self-custody browser and phone wallet that signs native actions for websites through an approval window (`window.anet`).
- **Explorer**: read-only views of blocks, accounts, names, NFTs and supply at `explorer.a-network.net`; no sign-in.
- **Member Portal, DEX and NFT Identity portal**: websites that sign in with ANET Auth (Section 16).
- **ANET Core dashboard**: the local view of a user's own verified node (Section 13).

Earlier versions described a "Web5" layer with decentralized identity, AI agents and an inference market. Those ideas remain **Draft** research and are not part of the protocol. General smart contracts remain behind the upgrade gate of Section 4.

## 28. Governance and Validator Eligibility

### Community voting

Governance V1 gives **one qualified account one vote**, never weighted by ANET, wallets or NFTs. To vote, an account needs a verified email address, at least 100 credited sessions and good standing (not banned). Accounts that mine on the same phone cast at most 2 ballots between them, the same limit as for mining. Votes are validated by the server, recorded once per account in a database transaction and logged in an append-only audit trail; the tally is public. The current vote, on the A Network Governance Charter, runs from 14 December 2026 12:00 UTC to 4 January 2027 12:00 UTC at [a-network.net/governance](https://a-network.net/governance/).

### How protocol rules change

A vote does not change consensus rules: `/network/consensus` reports `rules_are_ungovernable: true`, meaning no vote or setting changes the cap, the schedule, the threshold or validator selection. A rule changes only through an ANET Improvement Proposal (AIP): a public draft, open review, written approval by the owner logged in `FREEZE.md`, an implementation with tests and a replay of the full history, and activation at a published block height at least one day after the release. Today the owner approves every AIP. That is a point of central control, stated here plainly. No AIP may change the 21,000,000 ANET cap, the issuance schedule or existing balances, with one exception approved by the owner: AIP-8 retires the two bootstrap seats once, at block 66,000 (below).

### Validator seats

| Item | Rule |
| --- | --- |
| Eligibility | A wallet with at least 1,000 sealed sessions; accounts held for an unconfirmed wallet are not counted (Section 15) |
| Size and order | At most 2,100 seats, by sessions (descending) and then address; organic wallets first, then the operator's bootstrap seats until 21 organic validators exist |
| Role | Receive equal shares of each block's network fees. Validators do not produce, sign or vote on blocks; there is no staking and no slashing |
| Who decides the set | The producer today; from block 53,000 every follower derives it from sealed blocks (AIP-3) |
| Bootstrap seats | Two legacy addresses compiled into the set (AIP-3). From block 66,000 they stay in the list with their sealed session counts, but their fee shares are paid to the owner's signing wallet (AIP-8, below) |
| Validator candidate programme | A verified email, a wallet and 1,000 credited sessions; a migration wallet is no longer required |

NFT Identity, wANET holdings and received ANET give no vote and no seat. Earlier versions described "PoS finality" with bonded stake and slashing; that was never implemented and was withdrawn in Version 6.0 ([changelog](../docs/CHANGELOG_v6.0.md), correction of record 2).

### AIP-8: retired bootstrap seats and native burns

The two bootstrap seats are legacy addresses: no signature recovers to them, so no transfer, burn or other signed action can ever spend their coins. While fewer than 21 organic validators exist they stay in the list of fee recipients and earn a share of every network fee, and from block 58,000 (AIP-4) no wallet migration can empty them. AIP-8, approved by the owner on 20 December 2026, activates at block 66,000 in ANET Core 0.11.0. From that block the producer and every follower reject a block that breaks rules R1 to R5, and the producer follows policy R6:

| Rule | From block 66,000 |
| --- | --- |
| R1. Seat fee shares | The fee share of each bootstrap seat is paid to the owner's signing wallet `ANET467DB4EEB1513402D5ACA10A3177FD669CAA`, the wallet of the info@a-network.net account; a part paid with coins still vesting keeps its unlock dates. The seats stay in the validator list and keep their sealed session counts; every other validator is paid as before |
| R2. Retirement, once | Block 66,000 starts with one `SeatRetired` record per seat, which every node rebuilds from its own state and requires attribute for attribute; no other block may contain one. Each record takes the seat's whole balance after block 65,999, coins still vesting included (table below). An activation credit still pending for a seat when block 66,000 is sealed stays in the seat, and the block always seals |
| R3. Native burns | Any wallet burns its own unlocked ANET with a signed `native_burn` request (`POST /native/burn`) that pays the 25,000 ANTS network fee, sealed as `AnetBurned`. Coins still vesting cannot be burned. A burn is permanent |
| R4. Nothing else | No issuance, and no change to any other balance, the fee amount, vesting schedules, the validator set, the bridge or the activation heights 48,000, 53,000, 58,000 and 60,000 |
| R5. Issuance cap | Cumulative issuance, the outstanding supply plus everything ever burned, may never exceed 21,000,000 ANET, so a burn never makes room for new issuance. Followers enforce it from block 66,000; the producer has applied it to activation since it moved to 0.11.0 on 20 December 2026 (Section 9) |
| R6. No new credit to a retired seat (producer policy) | The producer credits no new activation to a retired seat: its key cannot sign, so the coins would strand. The seat's row in the mining ledger stays pending and nothing is minted for it. Followers do not check this policy |

| Seat | Whose key | ANTS after block 50,162 | At block 66,000 |
| --- | --- | ---: | --- |
| `ANETE53B24FD164529753D5B2CEA1251D616C923` | The legacy address of the owner's own key, whose signing wallet is `ANET467D…9CAA` | 26,000, of which 1,000 still vesting | Burned whole, the coins still vesting included |
| `ANET0F4BD255A4B665F4E702DA3508AB2C0FCA44` | The legacy address of another member's key; the owner holds no authorization to burn it | 27,000 | Moved whole to that member's signing wallet `ANET6944C13C29BAD50748B19D83E7B79CB06CC1`; coins still vesting, if any, keep their unlock dates |

The exact amounts are what each seat holds after block 65,999: the seats earn their fee shares until then. Each record spends only what the seat held after block 65,999, as every follower replays it, so an activation credit still pending for a seat when block 66,000 is sealed stays in the seat and the block always seals. A code review before the release found that such a credit would otherwise have made the producer refuse block 66,000, and 0.11.0 fixes it. From block 66,000 the producer credits a retired seat no new activation (R6), but anyone can still send ANET to a retired seat, and those coins can never be spent, as with any address without a key.

**Who owns each seat.** A seat's coins belong to whoever holds the key it was derived from. Before the issuance checkpoint, re-sweep transactions with the memo `migration:resweep:<legacy address>` moved each legacy address's coins to the signing wallet of the same key: at block 4,768 from `ANET0F4B…CA44` to `ANET6944…6CC1`, and at block 4,770 from `ANETE53B…C923` to `ANET467D…9CAA`. `ANET6944…6CC1` signed an NFT Identity claim sealed at block 44,702, so it is a signing wallet. On 20 December 2026 the operator derived both seats from the recovery phrases stored for the two accounts; no phrase or key is published. A seat is burned only when the holder of its key authorized it, so AIP-8 burns the seat of the owner's own key and moves the other seat to its owner's signing wallet. AIP-8 burns nothing else that the owner controls, and it cannot burn coins held under keys the owner does not hold. After block 66,000 the owner plans to burn the legacy-era ANET of `ANET467D…9CAA` with signed native burns (Section 30).

**Upgrade.** AIP-8 is not a soft fork. ANET Core 0.11.0 was released on 20 December 2026 as tag `v0.11.0`, with `SHA256SUMS`, a software bill of materials and build provenance, and that day the standby follower (about 01:41 UTC) and the producer (about 01:50 UTC) moved to it; block 50,180, the first block of the 0.11.0 producer, was accepted by every follower. The Mac follower runs 0.11.0. Every other node, the Windows follower included, must run it before block 66,000: a node on 0.10.x follows the chain to block 65,999, rejects block 66,000 and stops there, still serving the chain it verified, until it is upgraded. The phone node needs A Network app 1.0.143 (build 216), which is built with the 0.11.0 phone node and awaits store submission. Block 66,000 is expected around early February 2027; the block height, not the date, is what counts. Until then, blocks, balances, fees and vesting rules stay as they are. The specification is [AIP-8](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-8.md).

## 29. Security and Anti-Abuse Architecture

### Consensus

- Low-s secp256k1 signatures bound to the chain ID; sequential nonces; the producer's signature on every block from 44,677.
- Checked 64-bit integer arithmetic, the value range of amendment 5.2, and supply checks by every follower: native ANET above the cap, or created outside sealed activation credits after the issuance checkpoint, rejects the block.
- Vesting locks (AIP-2), the one-way bridge tripwire, activation bounds, from block 58,000 attribution of every balance change to a signed operation (AIP-4), and from block 66,000 the seat retirement records, signed burns and the cap on cumulative issuance (AIP-8).
- No block dated more than two hours ahead of a node's clock is accepted until the clock catches up.

### Accounts and sign-in

- Email verification with a one-time code at registration; a new device or network triggers an emailed one-time code before sign-in; attempts are capped.
- Session tokens bound to a session nonce, device ID and device fingerprint; rate limits on every route, stricter on sign-in and mining.
- Passwords and wallet PINs stored only as bcrypt hashes; recovery phrases encrypted at rest; revealing a phrase needs the wallet PIN and an emailed code.
- Website sign-in through ANET Auth: OAuth 2.0 with PKCE, browser sessions of 7 days stored as hashes, access tokens of 30 minutes, every signed-in browser listed and revocable.

### Mining

Objective anti-abuse checks at sign-up, sign-in and the end of each session; at most 2 accounts mining per phone at a time; bans recorded by people. Device attestation is **Planned** (Section 7).

### Releases and dependencies

ANET Core releases from 0.7.0 are built by GitHub from tagged source with checksums, a software bill of materials and build provenance. Release 0.7.0 fixed a published flaw in a JSON library (RUSTSEC-2026-0650) through which one crafted request could stop the producer. Rust dependencies are checked with `cargo audit`.

### Post-quantum plan

Layer 1 signatures use secp256k1 ECDSA. A large fault-tolerant quantum computer, which does not exist today, could forge them; it would not break the SHA-256 hashes that chain blocks together. NIST deprecates ECDSA after 2030 and disallows it after 2035 (NIST IR 8547). The plan of Version 5.3 targets blocks signed with both ECDSA and SLH-DSA (FIPS 205) from Q1 2027, post-quantum accounts (ML-DSA, FIPS 204) in 2027, a migration window in 2028 and 2029, and a cut-off height for new ECDSA signatures before 2030, announced at least 24 months ahead. On mainnet it is **Planned**; the dates are targets, not commitments, and each step needs its own amendment (`docs/QUANTUM_PLAN.md`). The first step runs on the public testnet: since 27 December 2026 every `anet-testnet-1` block from position 110 carries both its ECDSA signature and an SLH-DSA-SHA2-128s signature (FIPS 205), and testnet nodes refuse a block without both (AIP-9). Mainnet blocks are unchanged. The status of each step is published on the [post-quantum roadmap](https://a-network.net/post-quantum-roadmap/).

### Reviews and audits

Every amendment is tested with unit tests, multi-node devnets and a replay of the whole mainnet history, and reviewed internally, partly with AI tools. **No independent security audit** of ANET Core, AIP-2, AIP-5, AIP-7 or AIP-8 has been completed. The BNB Chain contracts AnetAtomicSwap v2 and AnetFeeRouter are verified on BscScan and tested, but not externally audited. External reviewers are welcome under the coordinated-disclosure rules of `SECURITY.md`; findings are credited publicly.

### Known limitations

- One operator-run producer; the activation input comes from the operator's mining ledger (Section 5).
- App wallets are hosted while A Network holds a copy of their phrase; iPhones get on-phone wallets with app 1.0.145 (Section 14).
- The phone limit relies on the app's identification of the phone until device attestation exists.
- Five accounts whose recovery phrase exists only on the phone, with a legacy wallet, cannot clear the activation hold in app 1.0.142; a proof-of-key path is planned for the next app version (Section 15).
- The platform separation is enforced by the app and the website, not by Layer 1 (Section 3).
- NFT Identity and Creator NFT artwork and details are stored off-chain and bound by hash.
- Deploying a new producer release interrupts the public RPC for a few minutes.

## 30. Proof of Reserves and Supply Verification

### Proof of Reserves

[reserves.html](https://a-network.net/reserves.html) reads, in the visitor's own browser, the balances and history of the published addresses directly from BNB Chain, Ethereum and Solana nodes: the treasuries, the bridge vault against its `totalReleased` counter and `Released` events, the interface-fee revenue ledger and the supply invariants. It proves what the addresses hold at the moment of the request; it does not prove who controls their keys and it is not an audit opinion.

| Address | Purpose |
| --- | --- |
| `0x9C7C1058fdc9b710f688ECb7562924D9AE771417` | EVM Reserve Treasury (BNB Chain and Ethereum); receives the DEX interface fee and the P2P fee; has no authority over native ANET |
| `7j33RFPkNvaKsPuz2qJ5SzwiwXA4iL12ujqM4g2tRLEz` | Solana treasury |
| `bc1qrqunzzv8dsr5dxdrlq5gcex93rh7w0tqawfhf4` | Bitcoin reserve treasury; unfunded, so the ANET/BTC market stays disabled |
| `0x31438362a7667ce5559500023D025c7c14168B49` | AnetBridgeVault (Section 25) |
| `GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5` | Pi Mainnet wallet receiving NFT Identity and badge payments |

### Native supply

Anyone can check native supply in four independent ways: the explorer's `/stats/investor`; the ledger report of a public ANET Core follower at `/node/status` (and `/supply` from 0.10.0); a replay of the daily [chain archive](https://github.com/A-Network-2026/A-Network-2026/releases/tag/chain-archive) by one's own ANET Core; and the standalone verifier (Section 21). Since it moved to ANET Core 0.11.0 on 20 December 2026, the producer also serves `GET /supply`, computed by a follower ledger over its own blocks, so the producer and every follower report the same figures.

At block 49,912 all native ANET on Layer 1 had entered before the **issuance checkpoint** at block position 4,777 (28 June 2026); every later block satisfies the strict rule that native ANET grows only by sealed activation credits. Followers itemize that legacy-era issuance:

| Block position | Origin | ANET |
| --- | --- | ---: |
| 169, 1,809, 1,813, 1,816 | EVM bridge credits before the one-way policy, including fees: 241.87930965 credited one for one for wANET (BNB Chain) deposited to AnetSwap, 0.01084749 bought with 11 USDC and 0.00004 of fees. They include 102.30797006 credited to the founder-operated validator wallet `ANETE53B…C923`, a bootstrap seat | 241.89019714 |
| 44 | Operator bootstrap reserve in the ANET–USDC pool (no wallet debit; excluded from markets) | 10.00000000 |
| 1, 10 | Integration-test transfer and test settlement | 0.00002001 |
| **Total legacy-era issuance = native supply at block 49,912** |  | **251.89021715** |

The reconciliation holds exactly: legacy issuance 251.89021715 + activation 0 − burned 0 = outstanding 251.89021715 = wallets 137.30232939 + DEX pools 113.58788776 + ANET backing wANET (L1) 1.00000000. The same supply was reported by the producer, by both public followers after replaying 49,924 blocks, and by a 0.10.0 follower that verified all 49,922 blocks then available.

### Burn records from block 66,000

From ANET Core 0.11.0 every node reports burns. `GET /supply` adds `issued_ants` (cumulative issuance, which burns never lower), `burned_by_kind`, `burn_records`, `seat_moved_ants` and `remaining_basis`, and still reports `reconciles`: issued minus burned equals outstanding. `GET /burns` lists every sealed record that burned native ANET, newest first, with its block, kind, wallet or seat, amount and, for a signed burn, its request; its total equals `burned_ants`. The explorer, AnetScan, shows a supply and burns section and the burn records in its block and wallet views, and the [Tokenomics](https://a-network.net/tokenomics/) page lists the burn records.

| Kind | Record | Counted as burned |
| --- | --- | --- |
| Export to wANET (BNB Chain) | `NativeBurned` | Yes; exports are closed (Section 25) |
| Activation clawback | `SessionActivationClawback` | Yes |
| Native burn, from block 66,000 | `AnetBurned`, with the wallet's signed request | Yes |
| Burned bootstrap seat, block 66,000 only | `SeatRetired`, disposition `burn` | Yes |
| Moved bootstrap seat, block 66,000 only | `SeatRetired`, disposition `move` | No: listed, but its coins stay in supply in the member's signing wallet |

**Block 66,000 rehearsed.** On the state after block 50,162, the block that would retire the seats, built as the producer builds it and checked by the follower ledger against every rule except the producer's signature, changes the supply as follows. The real amounts are larger by the fee shares the seats earn until block 65,999.

| Figure (ANET) | Before | After |
| --- | ---: | ---: |
| Burned (`burned_ants`) | 0 | 0.00026000 |
| Moved from a seat to its owner's signing wallet (`seat_moved_ants`), not burned | 0 | 0.00027000 |
| Outstanding | 258.85770678 | 258.85744678 |
| of which locked (vesting) | 6.96749963 | 6.96748963 |
| Cumulative issuance (`issued_ants`) | 258.85770678 | 258.85770678 |
| Remaining unissued | 20,999,741.14229322 | 20,999,741.14229322 |
| `reconciles` | true | true |

### What AIP-8 can and cannot burn

AIP-8 burns only what the owner's own key controls. The legacy-era issuance of 251.89021715 ANET is fixed history since the issuance checkpoint and keeps counting against the cap. A burn needs the signature of the wallet that holds the coins, so the coins of it held under keys the owner does not hold cannot be burned by the protocol. At block 50,134 a follower reported 258.85770678 ANET outstanding: 6.96748963 of mining activation, all of it locked in `ANET7992…D29E`, and the 251.89021715 of legacy-era issuance, held as follows.

| Held by | ANET | Key held by the owner | Under AIP-8 |
| --- | ---: | --- | --- |
| `ANETB7D2…C508`, its wallet | 137.27231652 | No | Cannot be burned |
| ANET–wANET (L1) pool reserves, whose liquidity units `ANETB7D2…C508` holds in full | 103.58788776 | No | Cannot be burned |
| ANET–USDC bootstrap pool, the operator reserve; its liquidity units belong to `ANET8933…0AC0` | 10.00000000 | No | Cannot be burned |
| ANET backing wANET (L1) | 1.00000000 | Yes for 0.76012103, held as wANET (L1) by the owner's signing wallet; no for the rest, held by `ANETB7D2…C508` and the pool | Not burned by AIP-8; the owner plans to unwrap and burn the 0.76012103 (below) |
| `ANET467D…9CAA`, the owner's signing wallet | 0.01960231 | Yes | Not burned by AIP-8; the owner plans to burn it (below) |
| `ANETCCDA…640B` | 0.00985056 | No | Cannot be burned |
| Bootstrap seat `ANETE53B…C923` | 0.00026000 | Yes; a legacy address, which can never sign | Burned at block 66,000 |
| Bootstrap seat `ANET0F4B…CA44` | 0.00027000 | No: another member's key | Moved at block 66,000 to `ANET6944…6CC1` |
| `ANET6944…6CC1`, that member's signing wallet | 0.00001000 | No | Not burned |
| The network fee reserve, a system account | 0.00002000 | No key | Not burned |
| **Total legacy-era issuance** | **251.89021715** | Fixed since the issuance checkpoint |  |

At block 50,134 the owner's key controlled less than 1 ANET of these coins. The 102.30797006 ANET credited to the seat `ANETE53B…C923` before the checkpoint went at the checkpoint to the owner's signing wallet, which at block 44,541 swapped 102.20568208 ANET into the ANET–wANET (L1) pool for 0.76011337 wANET (L1); those coins were then pool reserves, and the owner held none of the pool's liquidity units. `ANETB7D2…C508` controls about 240.86 ANET, 93.0% of the outstanding supply. The only coins AIP-8 itself burns are those of the seat of the owner's own key; any other burn needs the signature of the wallet that holds the coins, and coins in pool reserves are held by no wallet. The owner holds no key for `ANETB7D2…C508`, `ANET8933…0AC0` or `ANETCCDA…640B`; of all the holders in the table, the owner holds only the key of `ANET467D…9CAA`, whose legacy address is the seat `ANETE53B…C923`. The figures are those a follower reported at block 50,134, which an independent replay of every block reproduced to the ANTS. On 2 January 2027 (`GET /accounts/top`) `ANETB7D2…C508` held 137.27 ANET, about 39% of the 350.73 ANET outstanding, and `ANET467D…9CAA` held 102.30 ANET, about 29%, kept for the burn below.

**Owner commitment.** **Planned** On 21 December 2026, at block 50,787, the owner's signing wallet `ANET467D…9CAA` swapped its 0.76012103 wANET (L1) into the ANET–wANET (L1) pool for 102.28014605 ANET, to restore the pool's reserves before block 60,000; the swap issued nothing. That wallet now holds 102.29949836 ANET, and the owner commits to burn all of it, 102.29924836 ANET after the 0.00025 ANET network fee of the burn, with signed native burns once AIP-8 activates at block 66,000: 40.61% of all legacy-era native issuance. Each burn is sealed as an `AnetBurned` record, pays the network fee and appears in `GET /burns` and on AnetScan. It is a commitment of the owner, not a rule of AIP-8, and the burn has not happened yet.

### The seal of this paper

Each published version of this paper is sealed by recording the SHA-256 digest of the exact bytes served at `https://a-network.net/whitepaper.html` in a `ProtocolUpdate` record on Layer 1, with its version, title and digest. A document cannot contain its own digest, so the record is published next to it in [whitepaper-seal.json](../whitepaper-seal.json). Versions 5.0 to 6.3 were sealed this way at blocks 44,563 to 52,288, and their pages remain online byte for byte (Archive). Version 6.4 is sealed after publication. The panel below recomputes the digest of this page in your browser and compares it with the record. To check by hand:

```
curl -s https://a-network.net/whitepaper.html | shasum -a 256
curl -s https://a-network.net/whitepaper-seal.json
curl -s https://explorer.a-network.net/blocks/height/<block_height>
```

> **Layer 1 seal.** The web page checks this page against its Layer 1 record in the browser; use the commands above to check by hand.

The seal is recorded by A Network's block producer with the operator's key. It proves that this exact text was published by A Network at that block; it does not prove that every statement is correct. The checks in each section are for that.

## 31. Risk Disclosures

This paper is technical and informational. It is not a legal opinion, a prospectus, an offer, a solicitation or a recommendation to buy, sell or hold any asset, and it is not investment, legal or tax advice. Crypto assets can lose all their value.

### Principal risks

| Risk | What it means |
| --- | --- |
| Central operation | One operator-run producer orders and signs every block, and the operator runs the mining backend that supplies activation credits, the seed nodes and the public RPC. If they stop, settlement stops until they are restored |
| Custody | An app wallet whose phrase A Network still holds is hosted, and A Network can technically sign for it. Self-custody wallets are lost with their recovery phrase. Phishing can steal either |
| Wallet confirmation | An account held for an unconfirmed wallet gets no activation and no validator seat until the wallet is confirmed. Five accounts with a legacy wallet whose phrase exists only on the phone cannot confirm in app 1.0.142. From block 58,000 every node refuses wallet migrations (AIP-4), so legacy-address funds must move before it |
| Liquidity and price | Very little native ANET is unlocked, and none may be available to buy. No one sets or guarantees a price; wANET (BNB Chain) and native ANET can trade at unrelated prices or not at all |
| Holder concentration | On 2 January 2027 one wallet, `ANETB7D2…C508`, held about 39% of outstanding native ANET (137.27 of 350.73 ANET); the owner does not hold its key, and AIP-8 cannot burn its coins. The owner's signing wallet held about 29%, kept for a burn after block 66,000 (Section 30) |
| Software | The node, contracts and apps may contain bugs. No independent audit of the node has been completed, and part of the review uses AI tools |
| Upgrades | AIP-5 and AIP-8 are not soft forks: a node not upgraded before their heights stops following the chain. Every node must run ANET Core 0.10.0 before block 60,000 and ANET Core 0.11.0 before block 66,000; a node on 0.10.x stops at block 65,999. The producer, the standby and the public testnet run 0.12.3. Android phones have the 0.11.0 phone node from A Network app 1.0.143; iPhones stay on app 1.0.127, whose phone node stops following the chain at the first block with a P2P hash lock, until Apple approves 1.0.145 |
| Burns | A native burn cannot be undone, and burned ANET is never restored. ANET sent to a retired bootstrap seat after block 66,000 can never be spent |
| Bridge and contracts | The bridge vault, the wANET contract, AnetAtomicSwap v2, AnetFeeRouter and third-party pools such as PancakeSwap carry smart-contract and operational risk on BNB Chain. AnetAtomicSwap v2 and AnetFeeRouter are verified on BscScan and tested, but not externally audited |
| Trading counterparties | A trade paid outside both blockchains relies on trust and can be fraudulent. In an atomic swap, a party who loses its secret or misses a timeout only gets its own funds back after the timeout |
| Fairness | One person with many accounts on many phones can earn more until device attestation exists |
| Cryptography | ECDSA could be broken by a future quantum computer before the post-quantum plan is complete |
| Regulation | Laws can restrict or prohibit features in some places; some features are disabled until licences are obtained |
| App stores | App store policies may require an organization developer account and licences in some countries. This is a matter for the owner and legal review, and the app may be unavailable in some countries until it is resolved |
| Forward-looking statements | Plans, targets and projections in this paper can change. No future feature, date, return or outcome is guaranteed |

### Regulatory and legal review framework

Project records identify the operator as A Network LLC, a California limited liability company, California Entity No. 20260170159, with an initial business filing dated 15 April 2026. Corporate status, beneficial ownership, authority, tax treatment and required registrations must be independently confirmed during legal due diligence.

No whitepaper can by itself ensure that a product will pass regulatory review. Classification depends on the asset, transaction, marketing, distribution, operator conduct, custody, counterparties and jurisdiction at the relevant time. ANET does not carry a contractual right to company equity, dividends, profit share or management; that fact alone does not decide its legal classification. In the United States, the federal securities analysis applies to the facts and manner of each offer or sale, including whether a non-security crypto asset is offered as part of an investment contract. The project must obtain current U.S. securities counsel review before any public sale, liquidity incentive, yield program, exchange campaign or materially changed distribution.

A Network does not guarantee price, liquidity, yield, appreciation, redemption value or financial return. Liquidity-provider fees are variable compensation for market activity and risk, not interest or a promised return. Users remain responsible for their own legal and tax obligations, but operator obligations cannot be shifted to users by a disclaimer. A Network does not represent that every feature is lawful or available in every jurisdiction. Features that have not passed the applicable legal, security, reserve and operational launch gates remain disabled or geographically restricted.

#### Required U.S. review

- **Securities.** Apply the U.S. Securities and Exchange Commission's current crypto-asset interpretation to each asset and transaction structure; do not rely on the label "utility". Reference: [SEC release, 17 March 2026](https://www.sec.gov/newsroom/press-releases/2026-30-sec-clarifies-application-federal-securities-laws-crypto-assets).
- **Money transmission and AML.** Evaluate whether operating the DEX interface, the bridge, custody, redemption or a reserve-backed receipt system makes any person a money transmitter or other money services business. A non-custodial label does not decide the analysis. Reference: [FinCEN guidance on convertible virtual currency (FIN-2019-G001)](https://www.fincen.gov/system/files/2019-05/FinCEN%20Guidance%20CVC%20FINAL%20508.pdf).
- **Sanctions.** Maintain a documented, risk-based sanctions program covering customers or counterparties where applicable, wallet screening, geographic exposure, escalation, recordkeeping and blocked or rejected transactions. Reference: [OFAC sanctions compliance guidance for the virtual currency industry](https://ofac.treasury.gov/media/913571/download?inline).
- **State law and consumer protection.** Review money-transmitter, digital-asset (including California's Digital Financial Assets Law), unfair-practices, privacy, cybersecurity and advertising requirements in every state where operator-provided services are offered.

#### Philippines review

Because the app and operations may reach users in the Philippines, counsel must assess the Bangko Sentral ng Pilipinas framework for virtual asset service providers, including licensing scope, customer due diligence, AML controls, travel-rule obligations, custody and reserve safeguards, transaction records, consumer disclosures and complaint handling. Reference: [BSP Circular No. 1108](https://www.bsp.gov.ph/Regulations/Issuances/2021/1108.pdf). Features within regulated scope must not be launched to Philippine users until the required authority or a documented legal basis is in place.

#### Operational compliance controls

- Document the responsible legal entity, operators, beneficial owners, treasury signers, reserve custodians, service providers and complaint contact.
- Segregate customer or backing assets from operating funds; reconcile reserve assets to receipt liabilities; publish exceptions and remediation.
- Maintain risk-based onboarding, transaction monitoring, sanctions screening, suspicious-activity escalation, travel-rule handling where applicable and legally required records.
- Publish plain-language disclosures for custody, reserve claims, redemption, fees, spreads, slippage, impermanent loss, protocol risk, forks, outages and geographic restrictions.
- Subject production code, custody controls, key management, reserve reporting and financial statements or attestations to appropriately scoped independent review.
- Retain versioned evidence of legal sign-off and launch approval for each market. Approval for an EVM market does not cover the native Layer 1 or Bitcoin reserve markets.

> **Gate: Launch decisions.** The P2P market opens at block 60,000 without a written legal opinion and without an independent security audit: on 29 December 2026 the owner waived written legal documentation as an internal launch condition, which is not legal clearance, and approved the market's readiness on 30 December 2026. It is non-custodial: each trade settles on-chain between the two parties, and A Network never holds the funds. Features within a regulated scope, such as card or bank on-ramps, the PI/ANET market (AIP-1) and reserve-backed markets, stay disabled until written legal review identifies the permitted jurisdictions and operator obligations, the deployed code passes independent security review, reserve evidence is reproducible, withdrawal and redemption work, and the interface enforces the resulting controls.

Legal documents: [Terms of Service](https://a-network.net/terms.html) · [Privacy Policy](https://a-network.net/privacy.html) · [Account Deletion](https://a-network.net/delete-account.html).

## 32. Roadmap

The roadmap is a list of items with their status. Consensus changes are tied to block heights; no calendar date is promised, and any date given is a projection.

| Item | Status | Detail |
| --- | --- | --- |
| Fixed network fee; NFT Identity records | **Live** | Block 44,650 |
| Producer signature on every block | **Live** | Block 44,677 |
| Creator NFTs and the Marketplace | **Live** | Block 45,000 |
| Vesting follows the coins; unlocked ANET for any wallet (AIP-2) | **Live** | Block 48,000 |
| One Mainnet Wallet; Migration Wallet retired; email permanent | **Live** | 19 December 2026 |
| First Genesis Unlock activations | **Live** | The first at block 49,996 (19 December 2026); more as accounts reach 1,000 credited sessions |
| Platform separation: the app mines and holds the wallet; trading, purchases and payments on the website | **Live** | From A Network app 1.0.142: Android runs 1.0.146; iPhones get it with 1.0.145 after Apple's review (Section 3) |
| Activation hold until the Mainnet Wallet is confirmed | **Live** | 19 December 2026, ANET Core 0.10.1 on the producer; 69,680 accounts held (Section 15) |
| NFT Identity price by registration time | **Live** | 19 December 2026: 20 PI before 1 January 2027 (UTC), 40 PI from then on (Section 26) |
| DEX interface fee taken inside the swap on BNB Chain (AnetFeeRouter) | **Live** | Section 23 |
| Company service fees from spendable ANET: the ANET Core Wallet fee and the 0.875% swap fee in the wallet | **Live** | 26 December 2026; sends in the A Network app from version 1.0.145; rules of the website and the wallets (Section 3) |
| Public testnet `anet-testnet-1` and its faucet | **Live** | 1 test ANET per address once every 365 days and 1,000 TUSDT per claim (Section 3) |
| P2P Testnet practice market with BNB Smart Chain test-token faucets | **Live** | January 2027 (Sections 3 and 22) |
| Post-quantum block signatures on the public testnet (AIP-9) | **Live** | Testnet only, since 27 December 2026 (Section 29) |
| ANET Core Wallet: 11 EVM networks and their test networks, accounts, swaps through KyberSwap, the testnet faucet, P2P trading | **Live** | Extension 1.11.0 on the Chrome Web Store; app 1.5.0 on Google Play; iPhone in App Store review (Section 3) |
| ANET Core Wallet All Networks view (extension 1.12.0, app 1.7.0) | **Built, release pending** | In Chrome Web Store, Google Play and App Store review (Section 3) |
| Followers derive the fee recipients (AIP-3) | **Live** | Block 53,000, ANET Core 0.9.0 |
| Followers attribute every balance change; legacy wallet migrations close (AIP-4) | **Scheduled** | Block 58,000, ANET Core 0.9.0; the only legacy addresses holding coins are the two bootstrap seats, which AIP-8 retires |
| Atomic swaps of ANET (L1) (AIP-5) and the native DEX for any wallet's unlocked ANET (AIP-7) | **Scheduled** | ANET Core 0.10.0 (released 19 December 2026); block 60,000 (about mid-January 2027, a projection), approved by the owner; every node must upgrade before it |
| P2P market for ANET (L1) | **Scheduled** | Opens at block 60,000 (AIP-5), with AnetAtomicSwap v2 on BNB Chain; readiness approved on 30 December 2026; v1 was never used and is superseded (Section 22) |
| Retired bootstrap seats, native burns and an issuance cap that counts burns (AIP-8) | **Scheduled** | ANET Core 0.11.0, released on 20 December 2026 and running on the producer; block 66,000 (expected around early February 2027, a projection; the block height is what counts), approved by the owner on 20 December 2026; every other node, the phone node in the app included, must upgrade before it (Section 28) |
| A Network app 1.0.143 (build 216) and later with the ANET Core 0.11.0 phone node | **Live** | Android 1.0.146; the iPhone app 1.0.145 awaits Apple's review; phones need it before block 66,000 (Section 13) |
| Burn of the ANET of the owner's signing wallet `ANET467D…9CAA` | **Planned** | Owner commitment, after block 66,000: 102.29924836 ANET by signed native burns (`AnetBurned`), visible in `GET /burns` and on AnetScan; its wANET (L1) was swapped back to ANET on 21 December 2026 (Section 30) |
| Reversible bridge for miners (AIP-6) | **Draft** | Specification review, implementation, devnet and independent audit first |
| Bridge exports | Closed | No reopening is scheduled; AIP-6 recommends exports stay closed until it is active |
| PI/ANET market (AIP-1) | **Draft** | Planned for 2027, only after A Network holds the licences it needs |
| Multi-validator consensus, phases 0 to 3 | **Draft** | Section 5; no test network yet |
| Device attestation | **Planned** | Being designed; needs an app update |
| Self-custody in the app | **Live** | Wallets created on the phone from app 1.0.137; Remove server copy deletes A Network's copies after a confirmed backup (Section 14) |
| Proof of key for legacy wallets held only on the phone | **Planned** | Next app version; lets the five accounts that cannot clear the activation hold in app 1.0.142 confirm their wallet (Section 15) |
| Post-quantum signatures on mainnet | **Planned** | Targets of Version 5.3: dual-signed blocks from Q1 2027, ECDSA cut-off before 2030; the testnet signs its blocks both ways since 27 December 2026 |
| Independent security audit | **Planned** | Not yet arranged; ANET Core, AnetAtomicSwap v2 and AnetFeeRouter are not externally audited. External reviewers are welcome (`SECURITY.md`) |

The five-phase roadmap and the status table "after Version 4.9" of earlier versions are replaced by this table.

## 33. Version 6.4 Changelog

Version 6.4 (2 January 2027) supersedes Version 6.3 (26 December 2026, sealed at block 52,288). It records the approved readiness of the P2P market and its practice testnet, ANET Core Wallet's All Networks view, the wallet fee in the A Network app, post-quantum block signatures on the public testnet and the activation of AIP-3 at block 53,000, and it corrects the P2P keeper and the recipients of the fees. It changes no consensus rule, no block height and no balance; followers need no update, and AIP-4, AIP-5, AIP-7 and AIP-8 keep blocks 58,000, 60,000 and 66,000.

### A. Structure

- No section is added, removed or renumbered, and every anchor is kept.
- At a glance: the rows Followers derive the fee recipients (now Live), Upgrade to ANET Core 0.11.0, Platforms, ANET Core Wallet, Company service fees, Public testnet and P2P market are brought up to date.
- This changelog lists the changes of Version 6.4 only. The changelog of Version 6.3 stays in [docs/CHANGELOG_v6.3.md](../docs/CHANGELOG_v6.3.md) and in the archived page (Archive).
- Archive: Version 6.3 is added as [whitepaper-v6.3.html](../whitepaper-v6.3.html), the exact bytes sealed at block 52,288.
- Readability: status labels, dates and diagram labels are at least 13 pixels, and the page footer matches the rest of the website.

### B. P2P market

- Readiness approved on 30 December 2026: trading opens by itself once the producer and a follower both report block 60,000, and then stays open; refunds are automatic (Section 22).
- ANET Core Wallet users sign in with the wallet alone, without an A Network account, on the website and in the wallet app (Section 22).
- The P2P Testnet practice market on `anet-testnet-1` and BNB Smart Chain's testnet, with its own keeper, records and sessions, and faucets for test tokens (Sections 3 and 22).
- Correction: the keeper is `0x6e4429608626ed21d84bf968e530e235a379a780` since its rotation on 19 and 20 December 2026; Version 6.3 gave the earlier keeper `0xf852…dde775`, which has no role (Section 22).

### C. ANET Core Wallet and fees

- All Networks: extension 1.12.0 and app 1.7.0 open on one list of every enabled network's assets, valued only with verified prices; test networks stay apart and are never counted (Section 3).
- Release status: extension 1.11.0 is on the Chrome Web Store and app 1.5.0 on Google Play; 1.12.0 and 1.7.0 are in review, and the iPhone app awaits the App Store's review (Section 3).
- Correction: from app version 1.0.145, sends in the A Network app pay the ANET Core Wallet fee, from spendable ANET only; Version 6.3 said they paid none (Sections 1 and 3).
- Fee recipients: since 30 December 2026 the fees set in A Network's own code (the swap fee of ANET Core Wallet through KyberSwap, the DEX fee on Ethereum and Rango routes) are paid to the company treasury `0x4F7219FB43289DFB58CEe363DED15CeD19670A91`; AnetFeeRouter and AnetAtomicSwap v2 still pay the EVM Reserve Treasury, fixed in those contracts (Section 3).

### D. Network and security

- AIP-3 is live since block 53,000: every node derives the fee-recipient validators; on 2 January 2027, 18 wallets were eligible (Section 28).
- Post-quantum: since 27 December 2026 every testnet block from position 110 carries an ECDSA and an SLH-DSA-SHA2-128s signature (AIP-9); mainnet is unchanged (Section 29).
- The public testnet faucet also gives 1,000 TUSDT per claim (Section 3).
- Upgrades: the producer, the standby and the testnet run ANET Core 0.12.3; Android has the 0.11.0 phone node from app 1.0.143, and iPhones get it with app 1.0.145 (Sections 13 and 31).
- Supply notices now give the figures of block 54,868: 98.84 ANET of mining rewards activated, all still vesting (Sections 1 and 22).
- Public followers: `follower.a-network.net` and the standby; the Windows follower did not answer on 2 January 2027 (Section 21).

### E. Custody, launch decisions and supply

- Correction: from app 1.0.137 app wallets are created on the phone, and Remove server copy deletes A Network's copies of a phrase; Version 6.3 said app wallets were hosted and self-custody in the app was Planned (Sections 1, 14, 29 and 31).
- Launch decisions: the P2P market opens without a written legal opinion or an independent security audit, by the owner's decisions of 29 and 30 December 2026; the gate still holds for regulated features (Section 31).
- The AnetSwap v3.5 deposit contract was retired on 30 December 2026, with refunds of the deposits never credited on Layer 1 (Section 25).
- Owner commitment: the swap of 21 December 2026 and the burn of 102.29924836 ANET after block 66,000; holder concentration as of 2 January 2027 (Sections 1, 30 and 31).

### F. What did not change

Every consensus rule, block height and balance of Version 6.3: the 21,000,000 ANET cap, issuance only through mining activation, the emission and halving schedule, the 1,000-session rule, the Genesis Unlock, vesting, the 25,000 ANTS network fee, the one-way bridge, the separation of ANET from wANET, the activation heights 58,000, 60,000 and 66,000 and AIP-8. The figures of Version 6.3 are kept as of block 49,912 unless stated.

## 34. Technical References and Glossary

### Protocol documents and code

Public in the ANET Core repository, [github.com/A-Network-2026/anet-chain](https://github.com/A-Network-2026/anet-chain):

- [docs/AIP.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/AIP.md): the AIP process and the record of amendments.
- AIPs: [AIP-1](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-1.md) (PI/ANET market), [AIP-2](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-2.md) and its [activation](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-2-activation.md), [AIP-3](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-3.md), [AIP-4](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-4.md), [AIP-6](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-6.md). [AIP-5](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-5.md) and [AIP-7](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-7.md) (ANET Core 0.10.0). [AIP-8](https://github.com/A-Network-2026/anet-chain/blob/main/docs/aips/aip-8.md) (ANET Core 0.11.0).
- Amendments: [4.9](https://github.com/A-Network-2026/anet-chain/blob/main/docs/AMENDMENT_v4.9_NETWORK_FEE_AND_NFT_IDENTITY.md), [5.1](https://github.com/A-Network-2026/anet-chain/blob/main/docs/AMENDMENT_v5.1_CREATOR_NFTS.md), [5.2](https://github.com/A-Network-2026/anet-chain/blob/main/docs/AMENDMENT_v5.2_VALUE_RANGE.md), [5.3](https://github.com/A-Network-2026/anet-chain/blob/main/docs/AMENDMENT_v5.3_BLOCK_SIGNING_AUTHORITY.md).
- Specifications: [ANRC20_SPEC.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/ANRC20_SPEC.md), [ANT_DOMAINS_SPEC.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/ANT_DOMAINS_SPEC.md), [CREATOR_NFT_SPEC.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/CREATOR_NFT_SPEC.md).
- Security and plans: [SECURITY_MODEL.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/SECURITY_MODEL.md), [CONSENSUS_TRANSITION_PROPOSAL.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/CONSENSUS_TRANSITION_PROPOSAL.md), [QUANTUM_PLAN.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/QUANTUM_PLAN.md), [SECURITY.md](https://github.com/A-Network-2026/anet-chain/blob/main/SECURITY.md), [FREEZE.md](https://github.com/A-Network-2026/anet-chain/blob/main/FREEZE.md).
- Running ANET Core: [CLI_WALLET.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/CLI_WALLET.md), [NODE_OPERATOR_GUIDE.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/NODE_OPERATOR_GUIDE.md), [RELEASE_VERIFICATION.md](https://github.com/A-Network-2026/anet-chain/blob/main/docs/RELEASE_VERIFICATION.md), [releases](https://github.com/A-Network-2026/anet-chain/releases).
- Consensus constants: [src/activation.rs](https://github.com/A-Network-2026/anet-chain/blob/main/src/activation.rs) (supply, schedule, eligibility), [src/vesting.rs](https://github.com/A-Network-2026/anet-chain/blob/main/src/vesting.rs) (AIP-2), [src/fee.rs](https://github.com/A-Network-2026/anet-chain/blob/main/src/fee.rs) (network fee), [src/burn.rs](https://github.com/A-Network-2026/anet-chain/blob/main/src/burn.rs) (AIP-8).

BNB Chain contracts are in the website repository under [contracts/src](https://github.com/A-Network-2026/A-Network-2026/tree/main/contracts/src): AnetBridgeVault, AnetVaultGovernor, AnetAtomicSwap, AnetFeeRouter and AnetSwap. Their addresses are in Section 3.

### Public data

| Endpoint | Returns |
| --- | --- |
| `explorer.a-network.net/health`, `/sync/head` | Chain ID, height, genesis hash |
| `/stats/investor` | Native supply, wallet balances, network sessions, halving stage and reward, pending entitlements |
| `/network/consensus`, `/network/fee`, `/network/seeds` | Consensus constants, fee rules, seed nodes |
| `/accounts/<address>`, `/accounts/<address>/unlock-status` | Balance, sessions, locked and unlocked ANET, unlock dates, available actions |
| `/blocks?from=&to=`, `/sessions/proof/<wallet>` | Blocks (up to 256 per page); session inclusion proofs |
| `/dex/pools`, `/tokens/anrc20` | Native DEX pools; ANRC-20 tokens |
| Follower `/node/status`; `/supply` (0.10.0) | A follower's own verified ledger and supply report |
| `/supply` and `/burns` on every node (0.11.0) | Cumulative issuance, burns by kind and the remaining basis; every burn record, newest first, and the moved bootstrap seat |
| [whitepaper-seal.json](../whitepaper-seal.json) | The Layer 1 seal of each version of this paper |
| [Chain archive](https://github.com/A-Network-2026/A-Network-2026/releases/tag/chain-archive) | Every block, published daily with checksums |

Website pages: [Tokenomics](https://a-network.net/tokenomics/), [Proof of Reserves](https://a-network.net/reserves.html), [Run a node](https://a-network.net/node/), [wANET (BNB Chain)](https://a-network.net/wanet/), [Guide](https://a-network.net/guide/), [DEX](https://a-network.net/dex.html), [Explorer](https://a-network.net/scan.html).

### Glossary

| Term | Meaning |
| --- | --- |
| ANET (L1) | The native coin of A Network Layer 1; at most 21,000,000; issued only by mining activation |
| ANTS | The smallest unit: 1 ANET = 100,000,000 ANTS |
| wANET (L1) | ANET wrapped one for one on the native DEX; unwraps to the same ANET |
| wANET (BNB Chain) | The separate BEP-20 token `0x7910…E46A`, fixed at 21,000,000; never becomes native ANET |
| Ant Work | Time-based mining in six-hour sessions in the A Network app |
| Credited session | A six-hour session that ended by the server clock and was credited with its reward |
| Pending entitlement | Rewards in the mining ledger of an account below 1,000 credited sessions; not native supply |
| Genesis Unlock (activation) | The automatic Layer 1 credit of a wallet's mining rewards at 1,000 credited sessions; the only source of native ANET |
| Locked, unlocked, spendable | Locked: activated coins still vesting. Unlocked: free coins. Spendable: unlocked coins not committed to queued transfers |
| Installment, anchor | A quarter of a credit with its unlock time; the anchor is the time of the wallet's first activation |
| Mainnet Wallet | The one wallet of an account: the signing address of its recovery phrase |
| Activation hold | The state of an account whose Mainnet Wallet is not confirmed: no activation of mining rewards and no validator seat until the wallet is confirmed with the app's wallet repair guide |
| Legacy address | An older address derived from a hash of the private key, which no signature recovers to |
| Migration Wallet | A retired feature that let an account save a second address for a future migration |
| Hosted wallet; self-custody | Hosted: the operator keeps a copy of the key. Self-custody: only the user holds the key |
| ANET Core | The node and wallet software of Layer 1 |
| Block producer | The single operator-run node that orders and signs blocks |
| Follower | A node that downloads and verifies every block and serves read-only data |
| Seed node | A node listed for peer discovery |
| Validator seat | A wallet with 1,000 sealed sessions (at most 2,100) that receives network fees |
| Bootstrap seat | An operator-run validator seat used until 21 organic validators exist; from block 66,000 its fee share goes to the owner's signing wallet, its balance is retired once in that block, and the producer credits it no new activation (AIP-8) |
| Network fee | 25,000 ANTS per signed transfer or action, paid to the block's validators |
| Issuance checkpoint | Block position 4,777 (28 June 2026), after which native ANET grows only by sealed activation credits |
| Burn; native burn | A sealed record that removes ANET from supply for good: an export, a clawback, the burned bootstrap seat or, from block 66,000, a native burn signed by a wallet for its own unlocked ANET |
| Cumulative issuance | Every ANET ever issued: the outstanding supply plus everything burned. No burn lowers it, and it may never exceed 21,000,000 ANET |
| AIP | ANET Improvement Proposal, the process for changing Layer 1 rules |
| Soft fork; hard fork | A soft fork only narrows the rules, so older nodes keep following; a hard fork requires every node to upgrade |
| HTLC; atomic swap | A hash time-locked transfer; two such locks on two chains sharing one hash, so both settle or both refund |
| Keeper | A process that settles atomic-swap locks on BNB Chain and pays their gas; it can pay a lock only to its recipient or back to its sender |
| Transfer; trade | A transfer moves ANET from one wallet to another; a trade exchanges it for another asset |
| One-way bridge | ANET may leave Layer 1 as wANET (BNB Chain); nothing returns to native ANET |
| NFT Identity | An optional, non-transferable identity record, one per wallet |
| ANRC-20 | The native token registry of Layer 1 |
| `.ant` name | A native Layer 1 name that resolves to an address |
| Seal | A `ProtocolUpdate` record of a document's SHA-256 digest on Layer 1 |

## Archive of earlier versions

Each sealed version is kept online as the exact bytes that were sealed, so its digest still matches its Layer 1 record. Archived pages show the navigation and links of their date.

| Version | Title | Sealed at block |
| --- | --- | --- |
| [6.3](../whitepaper-v6.3.html) | ANET Core Wallet, Company Fees and Infrastructure | [52,288](https://explorer.a-network.net/blocks/height/52288) |
| [6.2](../whitepaper-v6.2.html) | Retired Bootstrap Seats and Native Burns | [50,189](https://explorer.a-network.net/blocks/height/50189) |
| [6.1](../whitepaper-v6.1.html) | Platform Separation and Production Release | [50,121](https://explorer.a-network.net/blocks/height/50121) |
| [6.0](../whitepaper-v6.0.html) | Mining Rewards, Circulating ANET and One Mainnet Wallet | [50,073](https://explorer.a-network.net/blocks/height/50073) |
| [5.10](../whitepaper-v5.10.html) | Vesting Follows the Coins | [46,950](https://explorer.a-network.net/blocks/height/46950) |
| [5.9](../whitepaper-v5.9.html) | Activation Follows Recorded Rewards | [45,868](https://explorer.a-network.net/blocks/height/45868) |
| [5.8](../whitepaper-v5.8.html) | One Phone, Two Miners | [45,762](https://explorer.a-network.net/blocks/height/45762) |
| [5.7](../whitepaper-v5.7.html) | Objective Mining Rules | [45,757](https://explorer.a-network.net/blocks/height/45757) |
| [5.6](../whitepaper-v5.6.html) | Risk Score Correction of Record | [45,747](https://explorer.a-network.net/blocks/height/45747) |
| [5.5](../whitepaper-v5.5.html) | PI/ANET Market Rule and Corrections of Record | [45,731](https://explorer.a-network.net/blocks/height/45731) |
| [5.4](../whitepaper-v5.4.html) | Reader Edition | [45,429](https://explorer.a-network.net/blocks/height/45429) |
| [5.3](../whitepaper-v5.3.html) | Block Signing Authority, Recovery and the Post-Quantum Plan | [45,404](https://explorer.a-network.net/blocks/height/45404) |
| [5.2](../whitepaper-v5.2.html) | Value Range, the Lesson of Bitcoin Block 74,638 | [45,389](https://explorer.a-network.net/blocks/height/45389) |
| [5.1](../whitepaper-v5.1.html) | Creator NFTs and the A Network Marketplace | [44,714](https://explorer.a-network.net/blocks/height/44714) |
| [5.0](../whitepaper-v5.0.html) | One A Network Account and Verifiable Claims | [44,563](https://explorer.a-network.net/blocks/height/44563) |
| [4.9](../whitepaper-v4.9/WHITEPAPER_v4.9.md) | Fixed Network Fee and Native NFT Identity (Markdown, [PDF](../whitepaper-v4.9/WHITEPAPER_v4.9.pdf) and specifications in `whitepaper-v4.9/`) | Not sealed |
| [4.8](../whitepaper-v4.8/WHITEPAPER_v4.8.md) | `.ant` Blockchain Domain Name System ([PDF](../whitepaper-v4.8/WHITEPAPER_v4.8.pdf), `whitepaper-v4.8/`) | Not sealed |
| [4.7](../whitepaper-v4.7/WHITEPAPER_v4.7.md) | ANRC-20 and Open Network Infrastructure ([PDF](../whitepaper-v4.7/WHITEPAPER_v4.7.pdf), `whitepaper-v4.7/`) | Not sealed |

Seal records: [whitepaper-seal.json](../whitepaper-seal.json). Version 6.4 sources: [Markdown](../docs/WHITEPAPER_v6.4.md), [PDF](../docs/WHITEPAPER_v6.4.pdf) and [changelog](../docs/CHANGELOG_v6.4.md). Version 6.3 sources: [Markdown](../docs/WHITEPAPER_v6.3.md), [PDF](../docs/WHITEPAPER_v6.3.pdf) and [changelog](../docs/CHANGELOG_v6.3.md). Version 6.2 sources: [Markdown](../docs/WHITEPAPER_v6.2.md), [PDF](../docs/WHITEPAPER_v6.2.pdf) and [changelog](../docs/CHANGELOG_v6.2.md). Version 6.1 sources: [Markdown](../docs/WHITEPAPER_v6.1.md), [PDF](../docs/WHITEPAPER_v6.1.pdf) and [changelog](../docs/CHANGELOG_v6.1.md). Version 6.0 sources: [Markdown](../docs/WHITEPAPER_v6.0.md), [PDF](../docs/WHITEPAPER_v6.0.pdf), [changelog](../docs/CHANGELOG_v6.0.md) and the charts [allocation](../whitepaper-v6.0-allocation.svg), [wANET](../whitepaper-v6.0-wanet.svg), [emission](../whitepaper-v6.0-emission.svg) and [architecture](../whitepaper-v6.0-architecture.svg), which Versions 6.1 to 6.4 use; from Version 6.4 the copies drawn in this page set every label to at least 13 pixels.
