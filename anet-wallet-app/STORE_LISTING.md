# ANET Core Wallet app — Google Play and App Store

**Google Play:** "ANET Core Wallet" (`com.anetwork.wallet`), app id 4974678083663281287, in the "A Network Dev"
developer account (a personal account). Internal testing: release 4 (1.2.0: ANRC-20 tokens, Swap on Layer 1, Trade, testnet), 26 December 2026, for the account's
tester list (18 testers): https://play.google.com/apps/internaltest/4699841124475458367. Closed testing (Alpha): release
2 (1.0.0) for the same list in all countries, sent to Google for review with the store listing and app content on 26
December 2026 (financial features: cryptocurrency wallet, non-custodial, for every listed country). App content → Sign in
details tells reviewers there is no account: they create a wallet on the device (steps and a sample password there).
Testers join at
https://play.google.com/apps/testing/com.anetwork.wallet once it is approved. Production requires that closed test to
have at least 12 testers opted in for 14 days in a row (rule for personal accounts); then apply for production access.
Upload key: `~/.secrets/android/anet-core-wallet-upload.jks`, outside the repository; Google Play holds the app
signing key (Play App Signing).

**App Store:** app id 6852229539 (`com.anetwork.wallet`, SKU anetcorewallet001) on team L792KSQ9VC (A Network LLC
in App Store Connect; the team that signs the A Network app), profile "ANET Core Wallet App Store". Builds 1, 2 (1.0.0),
3 (1.1.0) and 4 (1.2.0) are in TestFlight for the internal group "A Network Testers" (three team members). Upload: `flutter build ipa --release
--export-options-plist=ios/ExportOptions.plist`, then `xcrun altool --upload-app` with the App Store Connect API key.
The App Store listing, screenshots and review submission come before production.

## Store listing

**Name:** ANET Core Wallet · **Category:** Finance · **Contact:** info@a-network.net ·
**Website:** https://a-network.net/wallet/ · **Privacy policy:** https://a-network.net/wallet-extension-privacy.html#app

**Short description** (67 of 80 characters):
Self-custody wallet for ANET Layer 1, BNB Smart Chain and Ethereum.

**Full description:**

ANET Core Wallet is A Network's own self-custody wallet for ANET Layer 1, BNB Smart Chain and Ethereum: the same
wallet as the ANET Core Wallet browser extension, on your phone.

- Your keys stay on your phone. Create a wallet (a 12-word recovery phrase) or import a recovery phrase or private
  key. They are encrypted with your password (PBKDF2-SHA256 and AES-256-GCM) and kept in the phone's secure storage.
  They never leave your phone, and A Network cannot see or recover them.
- One phrase, standard addresses. Your ANET address is the one the A Network app shows for the same phrase; your
  BNB Smart Chain and Ethereum address is the standard one (m/44'/60'/0'/0/0) that other wallets show for it.
- Three networks in one place. Switch between ANET L1, BNB Smart Chain and Ethereum. See ANET (spendable and
  locked), BNB, ETH, wANET, USDT and USDC; send and receive on each network; send ANET to a .ant name.
- Swap on BNB Smart Chain. Swap BNB, wANET, USDT and USDC on PancakeSwap V2, with the price read from the chain, a
  minimum you will receive and a confirm screen before anything is signed. Swaps go through A Network's fee router
  and include a 0.875 % A Network fee, shown before you confirm. Token approvals are for the exact amount, never
  unlimited.
- Swap on A Network Layer 1. Swap ANET for ANRC-20 tokens through Layer 1's own pools, with the quote, the minimum
  you receive, the pool fee and every fee shown first.
- Tokens. Import and send ANRC-20 tokens on Layer 1 by their symbol, and add any ERC-20 / BEP-20 token on BNB Smart
  Chain and Ethereum by its contract address: the wallet reads the token from the chain, then shows its balance.
- Trade. Swap here, or open the A Network P2P market, where miners sell mined ANET for USDT, USDC or wANET in atomic
  swaps, the DEX and the chart in your browser.
- Activity with links. Every transaction opens on AnetScan, BscScan or Etherscan.
- Test networks. Show the ANET testnet in Settings to try everything with free test ANET.
- Fees shown before you send. Every send opens a confirm screen with the network, the recipient, the amount, the
  network fee and the total. On ANET Layer 1, ANET Core Wallet charges a wallet fee of 0.00025 ANET (25,000 ANTS)
  per send, paid to A Network as a second transfer right after yours, with its own Layer 1 network fee; it is sent
  only after Layer 1 accepts your transfer. Sends in the A Network app have no wallet fee.
- Private by design. Screenshots of the wallet are blocked, the app switcher shows no balances, and the wallet locks
  itself after the time you choose.
- Clear and familiar. A home screen with Trade, Swap, Send and Receive, your tokens with their official logos and your ANET
  activity, and a guided setup that hides your recovery phrase until you reveal it and checks three of its words.

No analytics, no tracking, no ads. Privacy policy: https://a-network.net/wallet-extension-privacy.html#app

## Graphics (`store/`)

- `play-icon-512.png`: 512×512 store icon (the app icon).
- `feature-graphic.png`: 1024×500.
- `phone-1-welcome`, `phone-2-home`, `phone-3-fees`, `phone-4-receive`: 1080×1920, real screens of 1.0.0 on Android
  (a fresh wallet, no funds), status bar removed.
