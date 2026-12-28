# ANET Core Wallet app — Google Play and App Store

**Google Play:** "ANET Core Wallet" (`com.anetwork.wallet`), app id 4974678083663281287, in the "A Network Dev"
developer account, an organization account (A NETWORK LLC, verified; trader) since 26 December 2026. Internal testing: 1.5.0 (8)
(USD prices and charts, approvals, portfolio and privacy mode, biometric or screen-lock unlock), 29 December 2026, for the account's tester list:
https://play.google.com/apps/internaltest/4699841124475458367. Closed testing (Alpha): release 3 (1.1.0), available to
the selected testers in 178 countries / regions since 26 December 2026 (financial features: cryptocurrency wallet,
non-custodial, for every listed country).
App content → Sign in details tells reviewers there is no account: they create a wallet on the device (steps and a
sample password there). The app-level trader status (the account is a trader; no separate Terms of Service URL, as terms.html is
not specific to the app) and the 1.4.0 store listing below were approved and published on 26 December 2026.
**Production: release 6 (1.4.0), live on Google Play since 26 December 2026** (owner-approved; full rollout in 178
countries / regions; organization accounts have no 12-tester, 14-day test rule). **1.5.0 (8) sent to Google's review
for Production on 29 December 2026** (owner-approved after the phone test; full rollout; managed publishing off, so it
goes live on approval):
https://play.google.com/store/apps/details?id=com.anetwork.wallet
Testers join at https://play.google.com/apps/testing/com.anetwork.wallet. Upload key:
`~/.secrets/android/anet-core-wallet-upload.jks`, outside the repository; Google Play holds the app signing key (Play
App Signing).

**App Store:** app id 6852229539 (`com.anetwork.wallet`, SKU anetcorewallet001) on team L792KSQ9VC (an organization
account: the live "A Network" app's App Store seller is A Network LLC, which App Review guideline 3.1.5(b)(i) requires
for wallets; the distribution certificate still shows the name it was issued under), profile "ANET Core Wallet App
Store". iPhone only. TestFlight: builds 1 to 8 (7 and 8 = 1.5.0) for the internal group "A Network Testers" (three team
members); builds 4 (1.2.0), 5 (1.3.0) and 6 (1.4.0) approved in beta review for the external group "ANET Core Wallet
Testers" (two testers and the public link https://testflight.apple.com/join/jekcMAaX); 7 and 8 go to the external group after Apple's beta review (29 Dec).
Upload: `flutter build ipa --release --export-options-plist=ios/ExportOptions.plist`, then `xcrun altool --upload-app`
with the App Store Connect API key. **1.5.0 (8) submitted to App Review on 29 December 2026, releases on approval**
(owner-approved). Listing: version 1.5.0, Finance, age rating
answered, and the description, keywords, promotional text, subtitle and URLs set through the API: the full description
below with "iPhone" for "phone", the Keychain for secure storage, the 1.5.0 features, and no screenshot-blocking claim
(only Android blocks screenshots; iOS hides balances in the app switcher); price Free; the same 164 territories as the A
Network app (the same 11 off); five 1320 × 2868 screenshots of 1.5.0 from the iPhone 17 Pro Max simulator (a throwaway
wallet); App Privacy "Data Not Linked to You: Other Financial Info" (app functionality, no tracking) and content rights
"uses third-party content" (logos, prices, swap quotes), both owner-approved.

## Store listing

**Name:** ANET Core Wallet · **Category:** Finance · **Contact:** info@a-network.net ·
**Website:** https://a-network.net/wallet/ · **Privacy policy:** https://a-network.net/wallet-extension-privacy.html#app

The rule for every store text (Chrome Web Store 1.8.0 was rejected for it): say what the wallet does, and never list
networks, tokens, explorers or other brands one after another.

**Short description** (62 of 80 characters):
Self-custody wallet for A Network Layer 1 and 11 EVM networks.

**Full description** (1.4.0, pasted as is; bullets are "•"):

ANET Core Wallet is A Network's own self-custody wallet for ANET Layer 1 and 11 EVM networks: the same wallet as the ANET Core Wallet browser extension, on your phone.

• Your keys stay on your phone. Create a wallet (a 12-word recovery phrase) or import a recovery phrase or private key. They are encrypted with your password (PBKDF2-SHA256 and AES-256-GCM) and kept in the phone's secure storage. They never leave your phone, and A Network cannot see or recover them.
• Accounts. Add accounts from your recovery phrase or import other wallets by phrase or private key, name them, and switch in one tap.
• One phrase, standard addresses. Your ANET address is the one the A Network app shows for the same phrase; your EVM address is the standard one (m/44'/60'/0'/0/0) that other wallets show for it, the same on every EVM network.
• Many networks in one place. Switch between ANET Layer 1 and the EVM networks, and show their test networks in Settings. See ANET (spendable and locked), each network's coin and its main tokens; send and receive on every network; send ANET to a .ant name; import any token by its contract address, or ANRC-20 tokens on Layer 1 by their symbol.
• Swap in the wallet. On ANET Layer 1 through its native pools; on most EVM networks through the KyberSwap aggregator, and on BNB Smart Chain through A Network's fee router on PancakeSwap V2. On the EVM networks a 0.875 % A Network fee is taken inside the swap and shown before you confirm, with the minimum you will receive. Token approvals are for the exact amount, never unlimited.
• Your full history. Activity shows your past transactions on each network, each linked to that network's block explorer. Only your public address is sent to read it.
• Trade in one place. Swap here, or open the A Network DEX P2P market for ANET, the DEX and the wANET chart in your browser.
• Test networks. On the ANET testnet, Get test ANET sends 1 test ANET (no value) to an address once a year.
• Fees shown before you send. Every send opens a confirm screen with the network, the recipient, the amount, the network fee and the total. On ANET Layer 1, ANET Core Wallet charges a wallet fee of 0.00025 ANET (25,000 ANTS) per send, token send and swap, paid to A Network as a second transfer right after yours, with its own Layer 1 network fee; it is sent only after Layer 1 accepts your transaction. Sends in the A Network app have no wallet fee.
• Private by design. Screenshots of the wallet are blocked, the app switcher shows no balances, and the wallet locks itself after the time you choose.
• Clear and familiar. A home screen with Trade, Swap, Send and Receive, your tokens with their logos, a menu with Networks, Settings and support, and a guided setup that hides your recovery phrase until you reveal it and checks three of its words.

No analytics, no tracking, no ads. Privacy policy: https://a-network.net/wallet-extension-privacy.html#app

## Graphics (`store/`)

- `play-icon-512.png`: 512×512 store icon (the app icon).
- `feature-graphic.png`: 1024×500.
- `phone-1-welcome`, `phone-2-home`, `phone-3-fees`, `phone-4-receive`: 1080×1920, real screens of 1.0.0 on Android
  (a fresh wallet, no funds), status bar removed.
