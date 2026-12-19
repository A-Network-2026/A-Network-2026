# A Network White Paper: Version 6.0 Changelog

**Published:** 19 December 2026 · **Supersedes:** Version 5.10 (10 December 2026, sealed at Layer 1 block 46,950)
**Document:** <https://a-network.net/whitepaper.html> · Markdown source: [WHITEPAPER_v6.0.md](WHITEPAPER_v6.0.md) · PDF: [WHITEPAPER_v6.0.pdf](WHITEPAPER_v6.0.pdf)
**Layer 1 seal:** pending. The SHA-256 digest of the published page is recorded in a `ProtocolUpdate` record after publication and listed in [whitepaper-seal.json](../whitepaper-seal.json).

Version 6.0 is a full revision of the paper. It changes no consensus rule by itself: the rules it describes as live are already in force, and scheduled rules are in released node versions: AIP-3 and AIP-4 in ANET Core 0.9.0, AIP-5 and AIP-7 in ANET Core 0.10.0 (activation at block 60,000 approved by the owner on 19 December 2026).

## A. Structure

- One consolidated paper in 33 sections, in the order of the Version 6.0 directive, preceded by an At a glance table and followed by an archive of earlier versions.
- Every feature carries a status label: Live (with its activation height), Scheduled, Built but not live, Draft, Planned or Retired.
- The changelogs of Versions 3.5 to 5.10 are no longer repeated inside the paper. Each sealed version stays online byte for byte as `whitepaper-v5.0.html` to `whitepaper-v5.10.html`, so its digest still matches its Layer 1 record.
- Consistent terms throughout: ANET (L1) for the native coin, ANTS for its smallest unit, wANET (L1) for ANET wrapped on the native DEX and wANET (BNB Chain) for the BEP-20 token. The two 21,000,000 supplies are never added together.
- Four vector charts, also published as files: native allocation (`whitepaper-v6.0-allocation.svg`), wANET (BNB Chain) original allocation (`whitepaper-v6.0-wanet.svg`), the emission schedule (`whitepaper-v6.0-emission.svg`) and the architecture (`whitepaper-v6.0-architecture.svg`).

## B. Mining rewards and circulating ANET

- States the rule in force since block 48,000 (AIP-2): any wallet, including one with zero sessions such as an ANET Core wallet without a mining account, can receive, hold and send unlocked ANET (L1). Before block 48,000 both the sender and the recipient of a native transfer needed 1,000 sessions; that universal recipient restriction is retired.
- States that nobody can bypass the restrictions on their own mining rewards: activation at 1,000 credited sessions; a 6-month cliff, then 25% every 3 months; locked coins move only to wallets with 1,000 sessions; every other debit uses unlocked coins.
- States that owning several wallets grants no extra mining rights, and that receiving ANET grants no sessions, rewards, validator seat or vote.
- Documents the vesting details from `src/vesting.rs`: 30-day months, unlock times rounded up to 00:00 UTC, the first activation as the anchor, later credits on the same dates, and fees paid from locked coins only when no unlocked coins are available (those coins stay locked, with their unlock dates, in the fee recipients' wallets).
- Documents the six scenarios of the directive (outside investor, miner at 500 sessions, miner at 1,000 sessions, existing migration wallet, purchased wANET, mixed balance) and their automated tests.
- Records the first Genesis Unlock: block 49,996 (19 December 2026, 13:06 UTC), 6.96486819 ANET activated for a wallet with 1,000 sessions, all of it locked; a quarter unlocks on 18 June 2027, 16 September 2027, 15 December 2027 and 14 March 2028.

## C. Wallets and accounts

- Records the retirement of the Migration Wallet feature on 19 December 2026: no new migration wallets (`POST /wallet/migration-address` answers 410), records kept read-only, nothing moved, validator candidates no longer need one.
- One Mainnet Wallet per account: the signing address of the account's recovery phrase, which Layer 1 credits at the Genesis Unlock.
- Legacy addresses (derived from a hash of the private key) are re-pointed to the signing address of the same phrase; on-chain wallet migrations close at block 58,000 (AIP-4).
- The email address is the permanent identity of an account (`POST /change-email` answers 403).
- Hosted and self-custody wallets stated exactly, including why importing an app recovery phrase into ANET Core is not exclusive self-custody and how to reach it.
- ANET Core described as the node and wallet software (releases, commands, download verification, limits).

## D. Transfers and trading

- Separates native P2P transfers (live) from P2P trading.
- AIP-5 (hash time-locked ANET for atomic swaps) and AIP-7 (atomic-swap locks from any wallet; the native DEX for any wallet's unlocked ANET) released in ANET Core 0.10.0 and scheduled for block 60,000 (owner approval of 19 December 2026; AIP-2's fee rule kept). Before that height the native DEX keeps the 1,000-session rule.
- The P2P market for ANET (L1) against USDT, USDC or wANET (BNB Chain) documented as built but not live: it needs AIP-5 and the AnetAtomicSwap contract, which is not deployed.
- AIP-6 (reversible bridge for miners) and AIP-1 (PI/ANET market) documented as drafts.
- New section on what outside investors can and cannot do, and why little native ANET can be bought before mined coins unlock (not before 18 June 2027).

## E. Tokenomics

- Native allocation: 100% mining issuance; 0% founder, developer, private sale, exchange and administrative. The 100% describes the issuance model, not the share in circulation.
- Four supply categories that add up to the cap (remaining unissued, issued and locked, issued and spendable, burned), with pending mining entitlements kept separate, and the supply status at block 49,912.
- The emission schedule computed from `src/activation.rs`, with a stage table and the current position from `/stats/investor`.
- wANET (BNB Chain): supply, decimals and ownership read from the contract; the original 50/50 split traced on-chain; current balances shown separately from the original allocation.

## F. Consensus and roadmap

- The actual model: one operator-run producer signs every block (from block 44,677), a designated successor key with no authority unless nodes install a recovery release, followers that verify every block, seed nodes for discovery only, validators that receive fees but produce no blocks. Not decentralized consensus.
- Scheduled: AIP-3 at block 53,000 and AIP-4 at block 58,000 (ANET Core 0.9.0).
- The consensus transition proposal (phases 0 to 3) described without dates.
- The roadmap is a status table; consensus changes are tied to block heights and dates are projections.

## G. Corrections of record

1. wANET (BNB Chain) has 18 decimals, as its contract reports. Earlier versions said 8.
2. The "Hybrid TPoW + PoS" description of earlier versions (bonded stake, PoS finality, slashing, blocks carrying a PoS signature set) was never implemented. Validators receive fees only; they do not sign blocks, and there is no staking or slashing.
3. The key figures of the earlier Abstract ("10 distribution stages", "3.8B sessions per halving") were obsolete since 15 June 2026. The schedule has stages 0 to 19 and halves every 4,000,000,000 sessions.
4. Version 4.3's statement that peer-to-peer transfers are never gated is superseded by AIP-2.
5. The bridge signer addresses and the vault administrator listed in Version 3.3 were rotated. The current signers and the AnetVaultGovernor administrator, read on-chain, are in Section 24.
6. Migration Wallet texts of earlier versions are retired.
7. "ANET Core: Web5 Layer" and a decentralized identity granted at 1,000 sessions described plans that were never implemented.
8. The five-phase roadmap and the "after Version 4.9" status table were outdated; the dated Decentralization Milestone and Status Tracker of May 2026 are superseded.
9. The link to FinCEN's 2019 guidance on convertible virtual currency (FIN-2019-G001) had stopped working. It now points to `https://www.fincen.gov/system/files/2019-05/FinCEN%20Guidance%20CVC%20FINAL%20508.pdf`.

## H. What did not change

The 21,000,000 ANET cap; 1 ANET = 100,000,000 ANTS; issuance only through mining activation; the emission and halving schedule; six-hour sessions; the 1,000-session rule; the vesting schedule; the 25,000 ANTS network fee; the one-way bridge; the separation of ANET from wANET; the fixed wANET supply; the NFT Identity terms; the governance rules; every existing balance.

## I. How the figures were verified (19 December 2026)

| Figure | Value | Source |
|---|---|---|
| Layer 1 height | 49,912 at 07:27 UTC | `https://explorer.a-network.net/health` |
| Network sessions; stage; reward | 28,244,407; 0; 262,144 ANTS; 3,972,255,593 sessions to the first halving | `/stats/investor` |
| Native supply | 25,189,021,715 ANTS (251.89021715 ANET) | `/stats/investor` `native_supply_ants`; public followers' `/node/status` ledger (49,924 blocks replayed) |
| Activation credited; legacy issuance | 0; 25,189,021,715 ANTS, itemized at block positions 1, 10, 44, 169, 1,809, 1,813, 1,816 | Followers' `/node/status` ledger |
| Burns; activations; transfers | No `NativeBurned` and no `SessionActivation` record; 10 native transfers, all before block 44,650 | Replay of the chain archive of 19 December 2026 (49,850 blocks, to height 49,842; SHA-256 checked) |
| Locked ANET | 1,000 ANTS in a founder-operated validator wallet | `/accounts/ANETE53B24FD164529753D5B2CEA1251D616C923` |
| Supply locations | Wallets 137.30232939; ANET–wANET (L1) pool 103.58788776; bootstrap ANET–USDC pool 10.00000000; wANET (L1) backing 1.00000000 | `/stats/investor`, `/dex/pools`, `/dex/pools/USDC/audit`, `/tokens/anrc20` |
| Zero-session wallet holding unlocked ANET | `ANETB7D253831AFBB32891FB29F9A18860F5C508`: 137.27231652 ANET, 0 sessions | `/accounts/<address>` |
| Pending mining entitlements | 9,764,039,425,350 ANTS (97,640.39425350 ANET) | `/stats/investor` `total_accumulated_ants` |
| NFT Identity records | 1,130 by block 49,842 | Chain archive |
| Schedule constants and heights | 500,000; 4,882,812; 262,144; 4,000,000,000; stage 19; AIP-2 48,000; AIP-3 53,000; AIP-4 58,000; AIP-5 60,000; fee 44,650; signatures from position 44,684 | `src/activation.rs`, `src/vesting.rs`, `src/validator_set.rs`, `src/attribution.rs`, `src/htlc.rs` (0.10.0), `src/fee.rs`, `src/authority.rs` |
| Scenario tests | 6 of 6 passed (`state::tests::v6_scenarios`) | ANET Core 0.10.0, `cargo test --locked v6_scenarios` |
| wANET (BNB Chain) | `totalSupply()` 21,000,000; `decimals()` 18; `owner()` zero address | Contract `0x791055A7d52AA392eaE8De04250497f33807E46A` at BNB Chain block 140,220,799 |
| wANET original split | 21,000,000 minted to `0x56f4…d002` at blocks 88,423,050 and 88,424,212; 10,500,000 sent to `0x5a7a…0582` at block 88,424,978 | BNB Chain `Transfer` logs |
| Bridge vault | 10,499,898.020348679 wANET; paused; `totalReleased` 10,000,000,000 wei; threshold 2 of 3; administrator AnetVaultGovernor `0x3D46…8352`; caps 10,000 / 50,000 / 250,000; timelock 172,800 s | Contract `0x31438362a7667ce5559500023D025c7c14168B49` at BNB Chain block 140,220,799 |
| PancakeSwap V2 wANET/WBNB | 1,007.19 wANET and 33.46 WBNB | Pair `0xb90071e377a31a6ea2cfdebe19a4d5226c420b6b` at BNB Chain block 140,220,799 |

Figures at a block are fixed in the paper. Live figures are on <https://a-network.net/tokenomics/> and <https://a-network.net/reserves.html>.
