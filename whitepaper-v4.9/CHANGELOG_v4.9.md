# Whitepaper v4.9 — Change Log

**Published:** December 2, 2026, as the official `whitepaper.html`. It replaces v4.8. The SHA-256 of the published file is listed in the [verification appendix](TECHNICAL_VERIFICATION_APPENDIX_v4.9.md#3-publication-hash-and-on-chain-attestation).

**Baseline:** v4.8 of November 16, 2026 (revised the same day), as served at a-network.net.

**Amendment:** protocol amendment v4.9, released as `anet-chain` node 0.4.0. It is a consensus amendment, logged as an approved exception in the protocol feature-freeze log (`anet-chain/FREEZE.md`, December 2, 2026). The specification is published in this folder: [AMENDMENT_v4.9_NETWORK_FEE_AND_NFT_IDENTITY.md](AMENDMENT_v4.9_NETWORK_FEE_AND_NFT_IDENTITY.md).

## Added

- Section "Version 4.9: Fixed Network Fee and Native NFT Identity", placed before the v4.8 changelog, as in earlier versions. It contains:
  - a notice that the fee rule is scheduled and not yet active (block height 44,650) and that NFT Identity payments are disabled;
  - a component status table (live, scheduled, deployed with payments disabled, rolling out, planned);
  - A. Fixed network fee; B. Consensus rules enforced by every node, with the diagram `whitepaper-v4.9-network-fee-and-identity.svg`; C. Activation and upgrade; D. Native NFT Identity records; E. NFT Identity service: payment and policies, quoting the three mandatory acceptance checkboxes; F. Profile badges; G. ANET Auth ("Continue with A Network"); H. Wallets, DEX and developer tools; I. Relationship to earlier versions; J. Security review; K. Public APIs and integration requirements; L. Technical limitations; M. Deployment and network activation status;
  - a correction of record and "What did NOT change".
- Version 4.9 notes in the body, added next to the existing text, which is unchanged:
  - § SC, native protocol fees: the published fee schedule;
  - Section 10, transaction fees: the fee rule below and from block 44,650;
  - Section 11, identity: NFT Identity and profile badges, and how they differ from the decentralized identity described there;
  - Section 13, authentication architecture: ANET Auth;
  - Section 14, roadmap: a status table after Version 4.9, including the PI/ANET integration planned for 2027.
- Navigation entry "v4.9 Network Fee & NFT Identity".
- This folder: PDF and Markdown renditions, this change log, the verification appendix, the consistency report, a Pi integration note for the NFT Identity payment, and published copies of four node documents at node 0.4.0, because the node repository is still not public: `AMENDMENT_v4.9_NETWORK_FEE_AND_NFT_IDENTITY.md`, `ANRC20_SPEC.md`, `ANT_DOMAINS_SPEC.md` and `DEVELOPER_GUIDE.md`.

## Changed

- Title, description, Open Graph tags, header line, hero badge, hero version and publication fields and footer now name v4.9, December 2, 2026.
- `reserves.html` / `assets/js/reserves.js` label the hashed document as Version 4.9.
- `README.md` names v4.9 as the official whitepaper and links the `.ant` specification copy in this folder.
- Fee rules, from block height 44,650 only (Version 4.9, parts A and I):
  - native transfers pay exactly 25,000 ANTS (0.00025 ANET), replacing the minimum of 1,000 ANTS;
  - ANRC-20 operations (Version 4.7, part A: "no fee") and `.ant` actions (Version 4.8, part M: "no network fee") pay the same fixed fee;
  - the network fee replaces the 1,000 ANTS (0.00001 ANET) bridge validator fee of Version 4.6.

  The earlier sections are kept as published. They describe the rules below height 44,650.

## Unchanged

All v4.8 content, every earlier changelog, Sections 1–15, § EA, § SC, § OL, the Decentralization Status Tracker and all economic figures; the body notes listed above are additions. The supply rules, ANTS denomination, mining and activation schedule, the 1,000-session threshold, vesting (a 6-month cliff, then 25% every 3 months), the one-way bridge and the separation of wANET from native ANET are restated, not modified. Genesis Unlock is unchanged. `.ant` names still have no registration fee, no renewal fee and no marketplace commission, and AMM liquidity-provider fees are unchanged.

## Corrections of record introduced

1. The whitepaper states that banned accounts cannot claim ANET conversion (Section 8), but before node 0.4.0 the producer's activation query did not exclude banned or flagged accounts. From 0.4.0 activation skips them. No account had reached 1,000 sessions, so no activation was affected.

## Decisions

Made by the owner on December 2, 2026, and logged in `anet-chain/FREEZE.md`:

- Approve amendment v4.9 as an exception to the Layer 1 feature freeze.
- A fixed network fee of 25,000 ANTS.
- Activation at a published height about one day after deployment and before the first Genesis Unlock: block 44,650.
- NFT Identity as a native, non-transferable Layer 1 record.
- Exclude banned and flagged accounts from activation.

Operating decisions recorded in the published policies and the live configuration:

- NFT Identity costs 20 PI, once, paid on Pi Mainnet with the official Pi SDK in Pi Browser to A Network's wallet `GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5`, and is non-refundable after issuance under the NFT Payment and Non-Refundable Policy.
- NFT Identity payments stay disabled until A Network completes legal review (`payments_enabled: false`).
- No in-app (mobile) purchase (`mobile_purchase_enabled: false`).
- No minimum number of mining sessions for NFT Identity; Gold badge at 1,000 verified mining sessions.

## Open after publication

1. Fee activation: at block height 44,650 (estimated around December 3, 2026, 07:00 UTC; the height is authoritative), confirm that `GET /network/fee` reports `active: true` and that a 0.4.0 follower accepts the first blocks at and above the height.
2. Legal review: NFT Identity payments stay disabled until A Network completes legal review. This revision has not had a separate legal review. Version 4.9 introduces a network fee and a paid service, cases for which Section 15 requires counsel review.
3. Store publication: ANET Wallet extension 1.2.0 and mobile app 1.0.128 (build 193) are rolling out, pending store review and publication.
4. On-chain attestation: the operator seals the published file's SHA-256 with the admin key (appendix, section 3). No `ProtocolUpdate` event has been sealed for v4.7 or v4.8 either.
5. Node repository: still not public. Until it is, the node source, the follower software and SDK 0.3.0 cannot be downloaded, and the verification steps that need them (appendix, section 2, steps 5–7) are open only to those with access.
6. PI/ANET integration for NFT Identity: planned for 2027, not live. Existing holders will not pay another identity creation fee for it.
