# Whitepaper v4.9 — Technical Verification Appendix

The fee rule and NFT Identity records can be checked from public block data and the published specification, without trusting the operator. Building and running the node's own verifier needs the node source, which is still not public (section 1). This appendix lists the released code, how to verify it, the production evidence gathered at release, and the publication hash.

## 1. Released code

| Component | Repository | Public | Commit | Version |
|---|---|---|---|---|
| Layer 1 node (producer and follower), fee rule, NFT Identity records, SDK | `A-Network-2026/anet-chain` | Not yet | `2fad4e2` | node 0.4.0, SDK 0.3.0 |
| ANET Auth, NFT Identity service and badges (`api.a-network.net`) | `A-Network-2026/rmp-site` | No | `13aaf06` | — |
| Website: DEX, NFT Identity portal, policies; ANET Wallet extension | `A-Network-2026/A-Network-2026` | Yes | `eea8e0a` | extension 1.2.0 |
| Mobile app | `A-Network-2026/anet-mobile-app` | No | — | 1.0.128 (build 193), rolling out |

The owner plans to make the node repository public. Until then, its documentation at node 0.4.0 is published in this folder: [AMENDMENT_v4.9_NETWORK_FEE_AND_NFT_IDENTITY.md](AMENDMENT_v4.9_NETWORK_FEE_AND_NFT_IDENTITY.md) (the amendment), [ANRC20_SPEC.md](ANRC20_SPEC.md) (§4 defines the `action-v1` signature scheme), [ANT_DOMAINS_SPEC.md](ANT_DOMAINS_SPEC.md) and [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md). In the node source, the fee rule is `src/fee.rs` (activation height in `AMENDMENTS`), NFT Identity records are `src/nft_identity.rs`, producer integration is in `src/state.rs` (`with_network_fee`, `queue_nft_identity_claims`, `validate_amendment_rules`) and follower verification is in `src/ledger.rs`.

## 2. How to verify

With public data only:

1. **Read the published rules.** `GET https://explorer.a-network.net/network/fee` returns `active`, `activation_height` (44650), `fixed_fee_ants` (25000), `fixed_fee_anet` ("0.00025000"), `legacy_min_fee_ants` (1000), `payload_key` (`network_fee_ants`), `sealed_as` (`NetworkFee`), the 20 `fee_routes`, the exemptions and `next_block_height`. `GET /network/consensus` contains the same rules under `network_fee` and the record rules under `nft_identity`; `/network/capabilities` → `native_l1_modules` contains `fixed_network_fee` and `nft_identity_records`.
2. **Check the fee rule in block data.** `GET /sync/head` gives `block_count`. Download the chain by position in pages of up to 256 blocks: `GET /blocks?from=0&to=255&position=true`, and so on up to `block_count − 1`. For every block whose `block_height` is at least 44,650, check that:
   - every signed transaction (all except legacy unsigned records) has `fee_ants` equal to 25000;
   - every event whose `event_type` is `NetworkFee` has `fee_ants` 25000, a valid `payer`, a `route` from `fee_routes`, and that no (`payer`, `route`, `nonce`) appears twice;
   - every `TokenTransferred` event of an ANRC-20 create, mint or transfer and every `AntDomain` event carries a signed `auth` (a JSON string) whose `payload` contains `"network_fee_ants": 25000`, and the block has a `NetworkFee` event with the same signer, route and nonce;
   - `total_fees_ants` equals the sum of the transactions' `fee_ants` plus the `NetworkFee` amounts, and `fee_per_miner` equals `total_fees_ants` divided by the number of `miners`, rounded down (the remainder goes to the fee reserve).

   Below height 44,650 no `NetworkFee` event may appear.
3. **Check NFT Identity records.** For every `NftIdentity` event, recompute the id from the owner:

   ```bash
   printf 'anet-nft-identity-v1|%s' ANET000000000000000000000000000000000001 \
     | shasum -a 256 | cut -c1-20 | tr a-f A-F
   # CC434C2D94E2397B89B3  →  ANID-CC434C2D94E2397B89B3
   ```

   The producer derives the same id: `GET /identity/nft/owner/ANET000000000000000000000000000000000001` answers `NFT Identity ANID-CC434C2D94E2397B89B3 not found` (HTTP 404; that test address holds none). Then check the owner's claim in `auth`: action `nft_identity_claim`, payload exactly `{route, identity_id, owner, metadata_hash, artwork_hash}`, signed by `owner` on this chain with the `action-v1` scheme of [ANRC20_SPEC.md](ANRC20_SPEC.md) §4. Each wallet and each id may appear once, and no record may appear below height 44,650. `GET /identity/nft/id/{id}` and `/identity/nft/owner/{wallet}` return the record from the producer or any follower.
4. **Check the off-chain services.** `GET https://api.a-network.net/.well-known/openid-configuration` (ANET Auth: `code` flow, PKCE `S256`, scopes `openid profile wallet nft`). `GET https://api.a-network.net/nft-identity/config` (price `20` PI on Pi Mainnet, receiving wallet `GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5`, `payments_enabled`, `gold_sessions` 1000, policy versions).

With the node source (until the repository is public, this needs access to it):

5. **Run the node's verifier over the whole chain** (Rust 1.88, no database), from a checkout of `anet-chain`:

   ```bash
   cargo run --release -- --verify-peer https://explorer.a-network.net \
     --expect-chain-id anet-private-mainnet-1 --verify-once
   ```

   From 0.4.0 the verifier also applies the fee rule and re-verifies every `NftIdentity` record from the activation height.
6. **Run a follower** (`docs/NODE_OPERATOR_GUIDE.md`) on 0.4.0 or later before height 44,650, and compare `GET /identity/nft/id/{id}` and `/identity/nft/owner/{wallet}` with the producer.
7. **Reproduce the tests.** `cargo test`; and the test network, `PG_BIN=/path/to/postgresql/bin scripts/devnet/multinode-test.sh`, whose amendment phase restarts every node with a near activation height (`ANET_TEST_AMENDMENT_HEIGHT`) and exercises fees, a genuine and a forged identity claim, and follower convergence across the height.

## 3. Publication hash and on-chain attestation

Published files (SHA-256 of the raw bytes):

| File | SHA-256 |
|---|---|
| `whitepaper.html` | `68dbd82c99cf9fb4594e67856787c17f07e2fc351b9aa481046b040ad84a0c60` |
| `whitepaper-v4.9-network-fee-and-identity.svg` | `2cf78b4f84276c78b495c912d429a9ea8f3f903b186e9c95defd20cc76ad6489` |
| `whitepaper-v4.9/WHITEPAPER_v4.9.md` | `d003359cca8abf872325e5505bd006cb6ad3c7ac03a85202d75bb95227e94904` |
| `whitepaper-v4.9/WHITEPAPER_v4.9.pdf` | `841a5b21078d31d8f2c80687436aa0f9d80a8e07a52c6a9931a906c3504afdec` |

The PDF was printed from `whitepaper.html` with headless Chrome (`--print-to-pdf`, no header or footer) and the Markdown was rendered from its `<main>` element, as for v4.8.

Attestation procedure:

1. Publish `whitepaper.html` and confirm that the served file has the digest above: `curl -s https://a-network.net/whitepaper.html | shasum -a 256`, as `reserves.html` does.
2. The operator submits `POST /admin/protocol/update` with `{"version":"4.9","title":"Fixed Network Fee and Native NFT Identity","document_sha256":"68dbd82c99cf9fb4594e67856787c17f07e2fc351b9aa481046b040ad84a0c60"}` and the admin key. The admin key is never published or committed.
3. Wait for the next block. On an independent follower, find the `ProtocolUpdate` event whose `document_sha256` equals the digest, and record its block height and hash.
4. Anyone can then download `whitepaper.html`, hash it, and compare the result with the sealed event.

Do not describe v4.9 as sealed on-chain until step 3 has been confirmed on a follower node. At the time of writing no `ProtocolUpdate` event had been sealed for v4.7 or v4.8 either (block heights 38,993–44,364 scanned).

## 4. Evidence at release (December 2, 2026)

**Deployment.** Node 0.4.0 is live on the producer (`explorer.a-network.net`) and on the standby since December 2, 2026. Both report the amendment: `GET /network/fee` returns `active: false` and `activation_height: 44650` on each.

**Independent verification.** An independent 0.4.0 follower re-verified the full chain (44,366 blocks) from the live producer. A second run of the 0.4.0 verifier at 03:52 UTC (`--verify-peer https://explorer.a-network.net`) also passed:

```text
chain verification PASSED: hash chain, signatures and ledger invariants are valid
chain_id=anet-private-mainnet-1 genesis_hash=24f8723fe1ea0b186d28b5574979fdd91236328e6c1c733ae93989389bb9d49b
tip_height=44364 blocks_verified=44372 transactions_verified=10 native_supply_ants=25189021715
activation_credited_ants=0 tokens=4
```

Native supply is 251.89021715 ANET, unchanged from Version 4.8, and no activation credit has been sealed (no account has reached 1,000 sessions).

**Production checks** (read-only, December 2, 2026, 03:40–04:45 UTC):

- `/network/fee` and `/network/consensus` → `network_fee`: `fixed_fee_ants` 25000, `fixed_fee_anet` "0.00025000", `activation_height` 44650, `legacy_min_fee_ants` 1000, `payload_key` `network_fee_ants`, `sealed_as` `NetworkFee`, 20 fee routes, 6 exemptions (mining sessions and session activation, authentication and wallet connection, read-only requests, NFT Identity issuance and badges, system protocol events, rejected or failed actions), `active: false`;
- `/network/consensus` → `nft_identity`: `event_type` `NftIdentity`, `claim_action` `nft_identity_claim`, `standard` `anet-nft-identity-v1`, `per_wallet` 1, `transferable` false, `network_fee_ants` 0, `native_anet_moved` 0, `activation_height` 44650;
- `/network/capabilities` → `native_l1_modules` includes `fixed_network_fee` and `nft_identity_records`;
- identity reads: an unissued id returns 404, an invalid wallet 400; the owner route derives the same id as section 2, step 3;
- `api.a-network.net/.well-known/openid-configuration`: issuer `https://api.a-network.net`, response type `code`, grant `authorization_code`, PKCE `S256`, scopes `openid profile wallet nft`;
- `api.a-network.net/nft-identity/config`: price `20`, currency `PI`, network `Pi Mainnet`, receiving wallet `GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5`, `payments_enabled: false`, `one_time: true`, `min_sessions` 0, `gold_sessions` 1000, `mobile_purchase_enabled: false`, policy versions dated 2026-12-02;
- website: `/identity/`, `/dex.html`, `nft-identity-terms.html`, `nft-payment-policy.html`, `badge-policy.html`, `privacy.html` (`privacy-2026-12-02`) and `terms.html` (last updated December 2, 2026) return 200;
- `https://github.com/A-Network-2026/anet-chain` returns HTTP 404 to visitors who are not signed in, and `@a-network/anet-sdk` is not on npm.

**Tests at the time of writing.**

- Node: `cargo test` 123 passed, 0 failed, 1 ignored (the history replay, which needs downloaded blocks), on the node checkout at `eb0e50a`: 0.4.0 plus a startup database-migration lock, with no consensus change.
- Website: 94 of 94 tests (`node --test tests/frontend/*.test.mjs tests/scripts/*.test.mjs`).

**Security review before release.** An internal security review of this release found no critical or high issues. One medium issue was fixed before deployment:

| Severity | Issue | Fix |
|---|---|---|
| Medium | The NFT Identity issuance queue could stall | The producer pages through the whole queue; a claim it cannot accept is reported as `rejected` by `GET /identity/nft/id/{id}`, so the backend moves that payment to support review instead of leaving it waiting |
