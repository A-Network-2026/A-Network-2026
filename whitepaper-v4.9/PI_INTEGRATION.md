# Pi integration note

This companion to [whitepaper v4.9](WHITEPAPER_v4.9.md) documents how the NFT Identity service uses Pi Network. The published, attested whitepaper remains the reference for protocol and economic rules. See its [publication hash and attestation](TECHNICAL_VERIFICATION_APPENDIX_v4.9.md#3-publication-hash-and-on-chain-attestation).

## NFT Identity payment

**Status: payments are disabled.** Checkout returns `payments_disabled` until A Network completes legal review, and no NFT Identity has been issued. In-app (mobile) purchase is not offered.

- **Price:** 20 PI, one time. No subscription and no recurring charge.
- **Network:** Pi Mainnet, paid in Pi Browser through the official Pi SDK, on the portal at [a-network.net/identity/](../identity/).
- **Receiving wallet:** `GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5`, A Network's wallet.
- **Before checkout:** the buyer signs in with "Continue with A Network" (ANET Auth), the account wallet signs the `nft_identity_claim`, and the buyer ticks the three mandatory acceptance checkboxes (whitepaper v4.9, part E).
- **Verification:** the A Network backend verifies each payment with the Pi Platform API and on Pi Horizon before it queues the owner-signed claim for sealing on A Network Layer 1. Screenshots, typed transaction hashes and transfers sent to the wallet by hand are not accepted as proof of payment.
- **Refunds:** non-refundable after successful issuance, under the [NFT Payment and Non-Refundable Policy](../nft-payment-policy.html), with its exceptions (duplicate charges, incorrect charges caused by A Network, failure to deliver, verified unauthorized payments, and where the law requires a refund).

The payment buys the issuance of an optional, non-transferable NFT Identity record and its profile badge. It is not a purchase of PI, ANET or any other token, not KYC, not a legal identity and not an investment, and it has no financial returns. It is separate from Genesis Unlock: it does not bypass the 1,000-session requirement and does not change vesting. Issuing the record moves no ANET and pays no ANET network fee.

A PI/ANET integration for NFT Identity is planned for 2027. It is not live. Existing holders will not pay another identity creation fee for it.

Policies: [NFT Identity Terms and Conditions](../nft-identity-terms.html), [NFT Payment and Non-Refundable Policy](../nft-payment-policy.html), [Digital Identity and Profile Badge Policy](../badge-policy.html), [Privacy Policy](../privacy.html) and [Terms of Service](../terms.html), versions dated December 2, 2026.

## Pi Order Book and A Network utilities

Unchanged by v4.9. See the [v4.8 Pi integration note](../whitepaper-v4.8/PI_INTEGRATION.md).
