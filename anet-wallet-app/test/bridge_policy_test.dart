import 'package:anet_core_wallet/bridge_policy.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('the page posts only to the Layer 1 nodes, the RPC relay and the faucet, over HTTPS', () {
    for (final ok in [
      'https://explorer.a-network.net/transactions',
      'https://testnet.a-network.net/htlc/lock',
      'https://rpc.a-network.net/rpc/56',
      'https://api.a-network.net/faucet/testnet',
    ]) {
      expect(canPost(ok), isTrue, reason: ok);
    }
    for (final bad in [
      'http://explorer.a-network.net/transactions', // not HTTPS
      'https://explorer.a-network.net.evil.example/transactions', // another host
      'https://explorer.a-network.net@evil.example/transactions', // user info
      'https://explorer.a-network.net:8443/transactions', // another port
      'https://api.a-network.net/auth/login', // the API outside the faucet
      'https://rpc.a-network.net/admin',
      'file:///etc/hosts',
      '',
    ]) {
      expect(canPost(bad), isFalse, reason: bad);
    }
  });

  test('only the two page stores are written', () {
    expect(walletStores, {'local', 'ls'});
  });

  test('only the bundled page loads in the WebView; web and mail links leave the app; other schemes go nowhere', () {
    expect(staysInWebView('file:///android_asset/flutter_assets/assets/web/index.html'), isTrue);
    expect(staysInWebView('about:blank'), isTrue);
    expect(staysInWebView('https://a-network.net/'), isFalse);
    expect(opensOutside('https://a-network.net/wallet/fees.html'), isTrue);
    expect(opensOutside('mailto:info@a-network.net'), isTrue);
    for (final bad in ['javascript:alert(1)', 'intent://scan#Intent;end', 'file:///sdcard/x', 'tel:123']) {
      expect(opensOutside(bad), isFalse, reason: bad);
    }
  });
}
