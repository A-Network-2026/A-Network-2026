# A Network White Paper: Version 6.3 Changelog

**Published:** 26 December 2026 · **Supersedes:** Version 6.2 (20 December 2026, sealed at Layer 1 block 50,189)
**Document:** <https://a-network.net/whitepaper.html> · Markdown source: [WHITEPAPER_v6.3.md](WHITEPAPER_v6.3.md) · PDF: [WHITEPAPER_v6.3.pdf](WHITEPAPER_v6.3.pdf)
**Layer 1 seal:** the SHA-256 digest of the published page is recorded in a `ProtocolUpdate` record and listed in [whitepaper-seal.json](../whitepaper-seal.json). Version 6.2 stays online byte for byte as [whitepaper-v6.2.html](../whitepaper-v6.2.html) (SHA-256 `26942a774aa15ccac7f88dd1e81dde88ceb5fd36dfb3f8d346673c03c84a539a`).

Version 6.3, ANET Core Wallet, Company Fees and Infrastructure, adds A Network LLC's ANET Core Wallet, the company's service fees and the infrastructure behind the wallet. It changes no consensus rule, no block height and no balance; followers need no update, and AIP-8 keeps block 66,000.

## A. Structure

- No section is added, removed or renumbered, and every anchor is kept. New anchors in Section 3: `#core-wallet`, `#infrastructure` and `#fees`.
- At a glance: new rows ANET Core Wallet, Company service fees and Public testnet; the Platforms and Wallets rows name ANET Core Wallet.
- The changelog inside the paper lists the changes of Version 6.3 only. The Version 6.2 changelog stays in [CHANGELOG_v6.2.md](CHANGELOG_v6.2.md) and in the archived page.
- Archive: Version 6.2 is added as `whitepaper-v6.2.html`, the exact bytes sealed at block 50,189.

## B. ANET Core Wallet

- The ANET Wallet browser extension is named ANET Core Wallet throughout and also runs as an app for Android and iOS (`com.anetwork.wallet`). It holds ANET (L1), the public testnet and 19 EVM networks (BNB Smart Chain, Ethereum, Base, Arbitrum One, OP Mainnet, Polygon, Linea, Avalanche C-Chain, zkSync Era, Monad and Sei, and eight test networks), with several accounts, swaps, ANRC-20 tokens and the full history of each network (Sections 1, 3 and 12).
- Accounts as in MetaMask: Account 1 is the wallet; more accounts are derived from its recovery phrase (`m/44'/60'/0'/0/1`, `/2` and so on) or imported by a recovery phrase or a private key, and a website sees only the accounts the user connected it with (Section 3).

## C. Company service fees

- The Fees table of Section 3 lists the ANET Core Wallet fee, 25,000 ANTS from spendable ANET to `ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52` per send, ANRC-20 transfer and Layer 1 swap in the wallet and per P2P lock, `.ant` registration, Creator NFT publication and ANRC-20 creation or mint signed with it on the website, and the 0.875% swap fee in the wallet on nine EVM networks. The ANET Core Wallet fee was introduced on 26 December 2026 and was not in Version 6.2.
- The website and the wallets operate with spendable ANET by default; vesting ANET never pays a company fee (Sections 1 and 3).
- The note on the monetary rules now says that the ANET Core Wallet fee is an ordinary Layer 1 transfer of spendable ANET; Version 6.2 said that the website's fees were paid in assets other than ANET (L1) (Section 3).
- These fees are rules of the website and the wallets, not consensus rules: no node checks them, and Layer 1 sees ordinary transfers with memos (Section 3).

## D. Infrastructure

- The RPC relay `rpc.a-network.net` (a paid provider behind it, a key that works only from the relay's servers, read-only methods and the wallet's own signed transactions, no request logs), the public testnet `anet-testnet-1` with its faucet of 1 test ANET per address once every 365 days, and the swap routing of the wallet through KyberSwap are described (Section 3).

## E. What did not change

Every consensus rule, block height and balance of Version 6.2: the 21,000,000 ANET cap, issuance only through mining activation, the emission and halving schedule, the 1,000-session rule, the Genesis Unlock, vesting, the 25,000 ANTS network fee, the one-way bridge, the separation of ANET from wANET, the activation heights 53,000, 58,000, 60,000 and 66,000 and AIP-8. The figures of Version 6.2 are kept as of block 49,912 unless stated.
