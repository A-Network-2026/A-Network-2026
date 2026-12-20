# A Network

A Network is a Layer 1 blockchain whose native coin, ANET, is issued only through mining. Members mine in the A Network mobile app in six-hour, time-based sessions, and every wallet with 1,000 credited sessions is activated on Layer 1. This repository holds the website, [a-network.net](https://a-network.net), together with the ANET Core Wallet browser extension, the bridge contracts and the services around them.

## Links

- Website: [a-network.net](https://a-network.net)
- Whitepaper: [a-network.net/whitepaper.html](https://a-network.net/whitepaper.html)
- ANET Core, the Layer 1 node: [A-Network-2026/anet-chain](https://github.com/A-Network-2026/anet-chain)
- Explorer: [AnetScan](https://a-network.net/scan.html)
- App Store: [A Network for iOS](https://apps.apple.com/us/app/a-network/id6770665448)
- Google Play: [A Network for Android](https://play.google.com/store/apps/details?id=com.anetwork.app)
- Support: [info@a-network.net](mailto:info@a-network.net)

## Key facts

As stated in the [whitepaper](https://a-network.net/whitepaper.html):

- **Supply:** 21,000,000 ANET maximum; 1 ANET = 100,000,000 ANTS.
- **Issuance:** native ANET is created only through mining. There is no premine and no founder, development or validator allocation.
- **Mining:** time-based, in the mobile app. A session lasts six hours, and the phone does no proof-of-work or hashing.
- **Activation:** a wallet is activated on Layer 1 automatically once it has 1,000 credited sessions.
- **Layer 1:** live since April 21, 2026, when block 0 was sealed. A Network produces the blocks and every node checks the producer's signature; multi-validator block production is not implemented.
- **wANET:** the BEP-20 token on BNB Chain (`0x791055A7d52AA392eaE8De04250497f33807E46A`) is a separate market asset with its own fixed supply, pre-minted at token genesis; its contract ownership was renounced on May 24, 2026. The bridge is one-way: ANET can leave Layer 1 as wANET, and wANET never becomes native ANET.
- **Sealed whitepaper:** the SHA-256 digest of every version since 5.0 is recorded on Layer 1 ([whitepaper-seal.json](whitepaper-seal.json)).

## This repository

A static website (HTML, CSS and JavaScript, no build step) served by GitHub Pages from the repository root, and the code around it:

- `*.html`, `identity/`, `marketplace/`, `governance/`, `invite/`, `auth/`: the website pages, including the DEX, AnetScan, proof of reserves, `.ant` names, NFT Identity, the Marketplace, support and legal pages ([notes](docs/WEBSITE_NOTES.md))
- `assets/`: shared CSS, JavaScript modules and images for the pages
- `whitepaper.html`, `whitepaper-seal.json`, `whitepaper-v4.*`: the current whitepaper, the record of its on-chain seals and earlier versions
- `anet-extension/`: ANET Core Wallet, the self-custody browser extension for A Network Layer 1, BNB Smart Chain and Ethereum
- `wallet/`: the official wallet website (`https://a-network.net/wallet/`, built to be served at the root of `wallet.a-network.net` too): 23 static pages, its own CSS and JavaScript, and the verified network registry `wallet/assets/networks.json` ([notes](docs/WEBSITE_NOTES.md#wallet-website-wallet))
- `rpc-proxy/`: read-only JSON-RPC relay for the website's chain reads, deployed on Render ([README](rpc-proxy/README.md))
- `pi-backend/`: Express service for Pi payments, the Pi DEX sandbox (`pi-testnet.html`) and NFT studio routes ([notes](docs/PI_DEX_SANDBOX.md))
- `bridge-relayer/`: off-chain relayer for the ANET multi-chain mint/burn bridge, a pre-audit scaffold ([README](bridge-relayer/README.md))
- `contracts/`: EVM contracts (Hardhat), including the wANET bridge vault and the interface-fee router ([audit package](contracts/AUDIT_PACKAGE.md))
- `solana/`: Anchor program for the Solana side of the mint/burn bridge, not audited
- `scripts/`: daily jobs run by `.github/workflows/`: the public [Layer 1 history archive](https://github.com/A-Network-2026/A-Network-2026/releases/tag/chain-archive) and the colony snapshots in `data/`
- `tests/`: Node tests for the browser modules and scripts, run from the repository root with `node --test tests/frontend/*.test.mjs` (the `dex-onchain`, `dex-terminal`, `reserves`, `extension-evm` and `extension-swap` tests first need `cd contracts && npm ci && npx hardhat compile`)

## Documentation

- [Development Roadmap 2026](docs/ROADMAP_2026.md)
- [Governance V1](docs/GOVERNANCE_V1.md): participation-based community voting
- [Why NFT activation instead of KYC](docs/WHY_NFT_NOT_KYC.md)
- [Bridge pre-audit security review](docs/BRIDGE_SECURITY_REVIEW.md) and [bridge go-live runbook](docs/PRODUCTION_LAUNCH.md)
- [Website notes](docs/WEBSITE_NOTES.md): pages, trade terminal, proof of reserves, RPC failover, bridge tab
- [Pi Order Book and Pi DEX Sandbox](docs/PI_DEX_SANDBOX.md)
- [Archive](docs/archive/README.md): historical working notes, including the [app and backend notes](docs/archive/APP_AND_BACKEND_NOTES.md) from the previous README
- [Contributing](CONTRIBUTING.md)

## Security

Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## License

Released under the [MIT License](LICENSE), copyright (c) 2026 A-Network. Vendored third-party libraries in the `vendor/` folders keep their own licenses.
