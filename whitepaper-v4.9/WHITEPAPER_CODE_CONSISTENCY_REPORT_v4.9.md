# Whitepaper v4.9 — Code Consistency Report

Each technical claim in the v4.9 section, the code that implements it, and the evidence that it behaves as stated. Paths are in `A-Network-2026/anet-chain` unless noted; `rmp-site` is the backend served at `api.a-network.net`, and "website" is this repository.

| Claim (v4.9 part) | Implementation | Evidence |
|---|---|---|
| Fixed fee of exactly 25,000 ANTS (0.00025 ANET), in integer ANTS (A) | `src/fee.rs` `FIXED_NETWORK_FEE_ANTS = 25_000`; `rpc.rs` `network_fee_rules` publishes `fixed_fee_ants` and `fixed_fee_anet` | Live `/network/fee`: `fixed_fee_ants` 25000, `fixed_fee_anet` "0.00025000"; 25,000 ÷ 100,000,000 = 0.00025 |
| Activation at block height 44,650; earlier rules below it (A, B, C) | `fee.rs` `AMENDMENTS` (`anet-private-mainnet-1`: `44_650`), `is_active`, `check_block`; `state.rs` `amendment_active` (judged on `next_block_height`) | Live `/network/fee` and `/network/consensus`: `activation_height` 44650, `active` false; unit tests `fee::tests::transfers_pay_exactly_the_fixed_fee_from_the_amendment_height`, `action_fees_are_authorized_counted_once_and_only_after_activation` |
| Transfers pay exactly 25,000 ANTS, replacing the 1,000 ANTS minimum (A, B) | `state.rs` `queue_transaction` (exact fee once active); `fee::check_block` (every signed transaction) | Live `legacy_min_fee_ants` 1000 and `transfers`: "signed fee_ants must equal fixed_fee_ants"; unit test `transfers_pay_exactly_the_fixed_fee_from_the_amendment_height` |
| 20 fee routes; the signer authorizes `"network_fee_ants": 25000` in the signed payload; the key is absent before activation (A) | `fee.rs` `FEE_ROUTES`, `PAYLOAD_KEY`, `check_payload`; `rpc.rs` `verify_bound_action` adds the key to the expected payload once active | The 20 routes of part A equal the live `fee_routes`, in the same order (checked by script); unit test `payload_must_sign_exactly_the_fee_once_active` |
| The signer pays; the charge is atomic; rejected or failed actions pay nothing; the fee must be spendable (A) | `state.rs` `with_network_fee` wraps the DEX (6 routes), `bridge_burn`, `portal_lock`, ANRC-20 (3) and `.ant` handlers of `rpc.rs`: debit under the state lock, restore on failure, `NetworkFee` event on success | Code review; live exemption `rejected_or_failed_actions` |
| One `NetworkFee` record per paid action, never twice; an ANRC-20 or `.ant` fee cannot be bypassed (A, B) | `fee::event`; `fee::check_block` (`charged` set; `sealed_authorization` for `TokenTransferred` create/mint/transfer and `AntDomain`) | Unit test `action_fees_are_authorized_counted_once_and_only_after_activation`; ledger test `followers_enforce_the_network_fee_and_nft_identity_records` ("fee cannot be bypassed") |
| Counted in `total_fees_ants`, split over `block.miners`, remainder to the fee reserve; a fee never creates ANET (A, B) | `block.rs` `Block::new` and `validate_structure` add `fee::sealed_total`; `fee_per_miner = total_fees_ants / miners` | Unit test `stored_blocks_must_count_network_fees_in_total_fees`; ledger test ("a fee cannot create ANET", supply unchanged); live `distribution` |
| The network fee replaces the 1,000 ANTS bridge validator fee, never both (A) | `state.rs` `bridge_burn_anet`: legacy fee 0 once active, network fee through `with_network_fee` | Code review; `bridge_burn_fee_flows_to_reserve_without_validators` covers the legacy fee below the height |
| The swap-out vesting check is unchanged (A) | `state.rs` `ensure_vested_for_swap_out` adds back the fee in flight | Code review |
| Exemptions (A) | No fee path for sessions, activation, sign-in, reads or system events; `NftIdentity` records carry no fee | Live `exempt` list (6 entries) equals part A; live `nft_identity.network_fee_ants` 0 |
| A 0.3.x follower rejects the first block with a `NetworkFee` record (C) | 0.3.0 `block.rs` computes `total_fees_ants` from transactions only, so a block that counts action fees fails its check | `git show 8af1f55:src/block.rs` |
| History unchanged and valid under 0.4.0 (C, M) | `validate_amendment_rules` applies only at and above the height | 0.4.0 verifier against the producer at 03:52 UTC: PASSED, 44,372 blocks, native supply 25,189,021,715 ANTS (251.89021715 ANET) |
| `NftIdentity` record; id = `ANID-` + 20 uppercase hex of `sha256("anet-nft-identity-v1|" + OWNER)`; owner-signed `nft_identity_claim` with the exact 5-key payload (D) | `src/nft_identity.rs` `identity_id_for`, `IdentityRegistry::prepare`, `CLAIM_ACTION`, `STANDARD` | Unit tests `identity_ids_are_derived_from_the_owner_wallet`, `claims_must_be_signed_by_their_owner_for_their_own_id`; `shasum` gives `ANID-CC434C2D94E2397B89B3` for `ANET000000000000000000000000000000000001`, the id the live owner route reports |
| One per wallet; non-transferable; moves no ANET; no fee; nothing below 44,650 (D, L) | `IdentityRegistry` (`by_owner`, `owner_by_id`); no transfer operation; `validate_amendment_rules` | Unit test `sealed_records_are_unique_and_tamper_evident`; ledger test ("not before the amendment height", "one NFT Identity per wallet"); live `nft_identity`: `per_wallet` 1, `transferable` false, `native_anet_moved` 0 |
| Issued only after the backend verifies the 20 PI payment; the producer pages the queue and reports unreadable claims as `rejected` (D, J) | `db.rs` `load_ready_nft_identity_claims` (cursor paging, status `ready`); `main.rs` sync loop; `state.rs` `queue_nft_identity_claims`; rmp-site `routes/nftIdentity.js` (Pi Platform API and Horizon checks) | Code review; the medium finding of the security review, fixed before deployment |
| Reads on the producer and on followers (D, K) | `rpc.rs` and `follower.rs` routes `/identity/nft/id/:identity_id`, `/identity/nft/owner/:wallet` | Live producer: 404 for an unissued id, 400 for an invalid wallet |
| Deterministic SVG certificate with a selectable theme and frame (D) | rmp-site `utils/nftArtwork.js` | Live `/nft-identity/config` publishes the theme and frame options |
| 20 PI once, Pi Mainnet through the Pi SDK in Pi Browser, receiving wallet, non-refundable after issuance, three mandatory checkboxes (E) | rmp-site `routes/nftIdentity.js` (`NFT_PRICE_PI` '20', `HORIZON_AMOUNT` '20.0000000', receiving-wallet check); website `identity/index.html` and `assets/js/identity-portal.js` | Live config: price "20", currency PI, network Pi Mainnet, `receiving_wallet` `GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5`, `one_time` true; checkbox texts quoted verbatim from `identity/index.html`; the portal refuses checkout unless all three are ticked |
| Payments disabled; no in-app purchase; no minimum sessions (E) | rmp-site `NFT_PAYMENTS_ENABLED` (default false) → HTTP 409 `payments_disabled` | Live config: `payments_enabled` false, `mobile_purchase_enabled` false, `min_sessions` 0 |
| Blue when issued, Gold with 1,000 verified sessions, automatic and free, value from the backend (F) | rmp-site `utils/badge.js` (`GOLD_SESSIONS` 1000; no badge without an issued, unrevoked identity) | Live config `gold_sessions` 1000; Badge Policy sections 1 and 3 |
| ANET Auth: OAuth 2.0 code flow with PKCE S256, discovery, two clients, four scopes, 30-minute tokens stored hashed (G) | rmp-site `routes/anetAuth.js` (`CLIENTS` `anet-dex`, `anet-nft-portal`; `SCOPES`; `ACCESS_TOKEN_TTL_S = 30 * 60`; S256 required; tokens stored as SHA-256 hashes) | Live discovery document: response type `code`, grant `authorization_code`, `S256`, scopes `openid profile wallet nft`; website `tests/frontend/anet-auth.test.mjs` |
| DEX: no seed-phrase import, network fee shown, MetaMask mobile deep link (H) | website `assets/js/dex.js` (import-removed notice, `networkFeeText`, `metaMaskDappUrl`) | Website `tests/frontend/dex-wallet.test.mjs`; `dex.html` 200 |
| SDK 0.3.0 with `withNetworkFee` and `networkFee` (H) | `sdk/typescript/src` `withNetworkFee`, `AnetClient.networkFee`, `FIXED_NETWORK_FEE_ANTS`, `FEE_ROUTES` | `sdk/typescript/package.json` 0.3.0; `@a-network/anet-sdk` is not on npm (registry 404) |
| Banned and flagged accounts excluded from activation (correction of record) | `db.rs` `load_genesis_accounts` (`is_banned = false AND is_flagged = false`) | Code review; verifier `activation_credited_ants=0` (no activation yet) |
| The node repository is not public (H, K, L) | Visibility of `anet-chain` | `https://github.com/A-Network-2026/anet-chain` returns HTTP 404 to visitors who are not signed in (checked December 2, 2026) |

## Figures checked

Every occurrence of the release's key figures was extracted from the published material and compared with the verified value. All occurrences match; no other value appears for any of them.

| Figure | Verified value | Live source |
|---|---|---|
| Network fee | 25,000 ANTS = 0.00025 ANET (`network_fee_ants`: 25000) | `/network/fee` `fixed_fee_ants`, `fixed_fee_anet` |
| Activation | block height 44,650 | `/network/fee` and `/network/consensus` `activation_height` |
| NFT Identity price | 20 PI, one time (Horizon amount `20.0000000`) | `/nft-identity/config` `price`, `currency`, `one_time` |
| Session threshold | 1,000 verified sessions (Genesis Unlock, Gold badge) | `/nft-identity/config` `gold_sessions` |
| Vesting | a 6-month cliff, then 25% every 3 months | Version 4.3 |
| Receiving wallet | `GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5` | `/nft-identity/config` `receiving_wallet` |

Occurrences checked, by location:

| Location | 25,000 ANTS / 25000 | 0.00025 ANET | 44,650 | 20 PI | 1,000 sessions | Vesting | Wallet |
|---|---|---|---|---|---|---|---|
| `whitepaper.html`: v4.9 section | 11 | 3 | 13 | 6 | 10 | 2 | 1 |
| `whitepaper.html`: body notes (§ SC, Sections 10, 11, 13, 14) | 3 | 3 | 5 | 2 | 3 | 1 | 0 |
| `whitepaper.html`: meta description | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| Diagram `whitepaper-v4.9-network-fee-and-identity.svg` | 5 | 1 | 3 | 3 | 1 | 0 | 0 |
| `WHITEPAPER_v4.9.md` (whole paper) | 14 | 6 | 19 | 9 | 60 | 3 | 1 |
| `CHANGELOG_v4.9.md` | 2 | 1 | 6 | 1 | 3 | 1 | 1 |
| `TECHNICAL_VERIFICATION_APPENDIX_v4.9.md` | 5 | 2 | 8 | 0 | 1 | 0 | 2 |
| `PI_INTEGRATION.md` | 0 | 0 | 0 | 1 | 1 | 0 | 1 |
| Published node documents (amendment, ANRC-20, `.ant`, developer guide) | 9 | 2 | 1 | 1 | 2 | 0 | 0 |
| Portal and policies (`identity/`, NFT Identity Terms, Payment Policy, Badge Policy, Terms) | 1 | 1 | 0 | 12 | 15 | 0 | 4 |

The PDF was checked the same way, from its extracted text. Earlier sections of the paper keep their own figures (for example the 0.00001 ANET bridge validator fee of Version 4.6, which applies below height 44,650); v4.9 restates them only as the rules it replaces.

## Statements that are deliberately limited

- "Scheduled, not yet active": during the checks `/network/fee` reported `active: false`, with the next block between 44,363 and 44,374. No block at or above 44,650 existed, so charging, sealing and follower verification of the fee and of NFT Identity records are shown by the unit and follower tests above, not on mainnet.
- "No NFT Identity has been issued" and "no badge is shown yet": payments are disabled (`payments_enabled: false`), and no record can be sealed below 44,650.
- The independent follower verification (44,366 blocks) and the verifier run of this report (44,372 blocks at tip height 44,364) were made at different times on the same chain.
- The activation date (around December 3, 2026, 07:00 UTC) is an estimate from about 250 blocks per day; the height is authoritative.
- Part G says every signature is approved by the user in the A Network app, or in the ANET Wallet browser extension when the extension holds the account wallet: the portal and the DEX then ask the extension to sign, and the user approves it there (`identity/index.html`, step 2).
- ANET Wallet extension 1.2.0 and mobile app 1.0.128 (build 193) are described as rolling out, pending store review and publication, not as available.
- The PI/ANET integration for NFT Identity is planned for 2027 and is not live.
- The code paths above are in repositories that are not public (`anet-chain`, `rmp-site`, `anet-mobile-app`). The public can check the published specifications, the block data, and the live configuration endpoints (appendix, section 2).
