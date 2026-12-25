# ANET Core Wallet (Android and iOS)

Self-custody wallet for ANET Layer 1, BNB Smart Chain and Ethereum, published by A Network LLC
as `com.anetwork.wallet`.

The app runs the same tested wallet page as the Chrome extension ([../anet-extension](../anet-extension))
inside a WebView. Flutter adds only what a phone needs:

- Wallet data (already encrypted with the user's password by the wallet page) is kept in the
  iOS Keychain / Android Keystore via `flutter_secure_storage`. No cloud backup.
- Screenshots and the app switcher preview are blocked (Android `FLAG_SECURE`, iOS privacy cover).
- The wallet locks again after the auto-lock time when the app returns from the background.
- Signed ANET transactions are posted natively, only to `https://explorer.a-network.net`.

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
