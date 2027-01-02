# A Network White Paper: Version 6.4 Changelog

**Published:** 2 January 2027 · **Supersedes:** Version 6.3 (26 December 2026, sealed at Layer 1 block 52,288)
**Document:** <https://a-network.net/whitepaper.html> · Markdown source: [WHITEPAPER_v6.4.md](WHITEPAPER_v6.4.md) · PDF: [WHITEPAPER_v6.4.pdf](WHITEPAPER_v6.4.pdf)
**Layer 1 seal:** the SHA-256 digest of the published page is recorded in a `ProtocolUpdate` record and listed in [whitepaper-seal.json](../whitepaper-seal.json). Version 6.3 stays online byte for byte as [whitepaper-v6.3.html](../whitepaper-v6.3.html).

Version 6.4, P2P Readiness, Practice Testnet and All Networks Wallet. Version 6.4 (2 January 2027) supersedes Version 6.3 (26 December 2026, sealed at block 52,288). It records the approved readiness of the P2P market and its practice testnet, ANET Core Wallet's All Networks view, the wallet fee in the A Network app, post-quantum block signatures on the public testnet and the activation of AIP-3 at block 53,000, and it corrects the P2P keeper and the recipients of the fees. It changes no consensus rule, no block height and no balance; followers need no update, and AIP-4, AIP-5, AIP-7 and AIP-8 keep blocks 58,000, 60,000 and 66,000.

## A. Structure

- No section is added, removed or renumbered, and every anchor is kept.
- At a glance: the rows Followers derive the fee recipients (now Live), Upgrade to ANET Core 0.11.0, Platforms, ANET Core Wallet, Company service fees, Public testnet and P2P market are brought up to date.
- This changelog lists the changes of Version 6.4 only. The changelog of Version 6.3 stays in [docs/CHANGELOG_v6.3.md](CHANGELOG_v6.3.md) and in the archived page (Archive).
- Archive: Version 6.3 is added as [whitepaper-v6.3.html](../whitepaper-v6.3.html), the exact bytes sealed at block 52,288.
- Readability: status labels, dates and diagram labels are at least 13 pixels, and the page footer matches the rest of the website.

## B. P2P market

- Readiness approved on 30 December 2026: trading opens by itself once the producer and a follower both report block 60,000, and then stays open; refunds are automatic (Section 22).
- ANET Core Wallet users sign in with the wallet alone, without an A Network account, on the website and in the wallet app (Section 22).
- The P2P Testnet practice market on `anet-testnet-1` and BNB Smart Chain's testnet, with its own keeper, records and sessions, and faucets for test tokens (Sections 3 and 22).
- Correction: the keeper is `0x6e4429608626ed21d84bf968e530e235a379a780` since its rotation on 19 and 20 December 2026; Version 6.3 gave the earlier keeper `0xf852…dde775`, which has no role (Section 22).

## C. ANET Core Wallet and fees

- All Networks: extension 1.12.0 and app 1.7.0 open on one list of every enabled network's assets, valued only with verified prices; test networks stay apart and are never counted (Section 3).
- Release status: extension 1.11.0 is on the Chrome Web Store and app 1.5.0 on Google Play; 1.12.0 and 1.7.0 are in review, and the iPhone app awaits the App Store's review (Section 3).
- Correction: from app version 1.0.145, sends in the A Network app pay the ANET Core Wallet fee, from spendable ANET only; Version 6.3 said they paid none (Sections 1 and 3).
- Fee recipients: since 30 December 2026 the fees set in A Network's own code (the swap fee of ANET Core Wallet through KyberSwap, the DEX fee on Ethereum and Rango routes) are paid to the company treasury `0x4F7219FB43289DFB58CEe363DED15CeD19670A91`; AnetFeeRouter and AnetAtomicSwap v2 still pay the EVM Reserve Treasury, fixed in those contracts (Section 3).

## D. Network and security

- AIP-3 is live since block 53,000: every node derives the fee-recipient validators; on 2 January 2027, 18 wallets were eligible (Section 28).
- Post-quantum: since 27 December 2026 every testnet block from position 110 carries an ECDSA and an SLH-DSA-SHA2-128s signature (AIP-9); mainnet is unchanged (Section 29).
- The public testnet faucet also gives 1,000 TUSDT per claim (Section 3).
- Upgrades: the producer, the standby and the testnet run ANET Core 0.12.3; Android has the 0.11.0 phone node from app 1.0.143, and iPhones get it with app 1.0.145 (Sections 13 and 31).
- Supply notices now give the figures of block 54,868: 98.84 ANET of mining rewards activated, all still vesting (Sections 1 and 22).
- Public followers: `follower.a-network.net` and the standby; the Windows follower did not answer on 2 January 2027 (Section 21).

## E. Custody, launch decisions and supply

- Correction: from app 1.0.137 app wallets are created on the phone, and Remove server copy deletes A Network's copies of a phrase; Version 6.3 said app wallets were hosted and self-custody in the app was Planned (Sections 1, 14, 29 and 31).
- Launch decisions: the P2P market opens without a written legal opinion or an independent security audit, by the owner's decisions of 29 and 30 December 2026; the gate still holds for regulated features (Section 31).
- The AnetSwap v3.5 deposit contract was retired on 30 December 2026, with refunds of the deposits never credited on Layer 1 (Section 25).
- Owner commitment: the swap of 21 December 2026 and the burn of 102.29924836 ANET after block 66,000; holder concentration as of 2 January 2027 (Sections 1, 30 and 31).

## F. What did not change

Every consensus rule, block height and balance of Version 6.3: the 21,000,000 ANET cap, issuance only through mining activation, the emission and halving schedule, the 1,000-session rule, the Genesis Unlock, vesting, the 25,000 ANTS network fee, the one-way bridge, the separation of ANET from wANET, the activation heights 58,000, 60,000 and 66,000 and AIP-8. The figures of Version 6.3 are kept as of block 49,912 unless stated.
