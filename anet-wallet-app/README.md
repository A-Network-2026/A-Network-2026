# ANET Core Wallet (Android and iOS)

Self-custody wallet for ANET Layer 1, BNB Smart Chain and Ethereum, published by A Network LLC
as `com.anetwork.wallet`.

The app runs the same tested wallet page as the Chrome extension ([../anet-extension](../anet-extension))
inside a WebView. Flutter adds only what a phone needs:

- Wallet data (already encrypted with the user's password by the wallet page) is kept in the
  iOS Keychain / Android Keystore via `flutter_secure_storage`. No cloud backup.
- Screenshots and the app switcher preview are blocked (Android `FLAG_SECURE`, iOS privacy cover).
- The wallet locks again after the auto-lock time when the app returns from the background.
- POSTs go through the app, only to the addresses of `lib/bridge_policy.dart` (`walletPosts`): the Layer 1 nodes,
  the RPC relay, the testnet faucet and the P2P market API (`https://api.a-network.net/p2p/`, and
  `https://api.a-network.net/p2p-testnet/` for its Testnet). The P2P wallet session (`Bearer p2pw_…`) goes to those
  P2P APIs only. Reads (GET) stay in the WebView.
- **P2P market** (1.6.0, Trade → P2P market; the extension's `p2p.js` and `lib/p2p.js`, shown in the app only):
  Buy, Sell and My trades, signed in with the wallet's own key after a confirm screen; every signature or
  transaction has its confirm screen. Each trade is saved on the phone (the buyer's secret encrypted with the
  password), and **Recover** claims, collects or refunds from Layer 1 and BNB Chain without the P2P API. Its GETs
  (`/p2p/offers`, `/p2p/wallet/challenge`, `/p2p/me`, `/p2p/trades/mine`) need the API to allow the page's origin
  (`Origin: null`, the bundled file:// page), preflight with `authorization` included. Its screens speak the
  user's language (20 languages, `lib/p2p-i18n*.js`, bundled by `tool/sync_web.mjs` from `popup.html`): the 🌐 picker
  in the P2P header, the phone's language by default, the choice kept in the wallet's storage. A **Mainnet / Testnet**
  switch (kept in the wallet's storage) practises the same trades with test tokens of no value (`anet-testnet-1`, BNB
  Chain testnet), with a banner on every P2P screen, **Get test tokens**, and its own sign-in, records and Recover;
  its GETs (`/p2p-testnet/…`) need the same `Origin: null` answers from the testnet API.

- **All Networks** (1.7.0, the extension's 1.12.0): the wallet opens on every network's assets in one list, with
  Manage assets and the test networks apart. The balances it keeps (`acw:balances`) are saved with the rest of the
  page's `chrome.storage.local` in the Keychain / Keystore, once per refresh, not once per network.

Fees are identical to the extension: every ANET L1 send pays the 25,000 ANTS network fee plus the
ANET Core Wallet fee (a second 25,000 ANTS transfer to `ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52`,
which pays its own 25,000 ANTS network fee). See https://a-network.net/wallet/fees.html.

## Build

```sh
node tool/sync_web.mjs          # copy the wallet page from ../anet-extension into assets/web
flutter build appbundle --release   # Android (Google Play)
flutter build ipa --release         # iOS (App Store / TestFlight)
```

Run `node tool/sync_web.mjs` before every build so the app ships the current extension code.

## Self-test

```sh
flutter run --dart-define=ANET_SELFTEST=true
```

The app creates a throwaway wallet, saves it to secure storage, reads the ANET chain and BSC,
posts a dummy transaction to the node and prints one `ANET_SELFTEST {...}` line.
