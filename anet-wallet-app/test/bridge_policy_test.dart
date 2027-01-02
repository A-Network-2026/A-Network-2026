import 'package:anet_core_wallet/bridge_policy.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('the page posts only to the Layer 1 nodes, the RPC relay, the faucet and the P2P market, over HTTPS', () {
    for (final ok in [
      'https://explorer.a-network.net/transactions',
      'https://testnet.a-network.net/htlc/lock',
      'https://rpc.a-network.net/rpc/56',
      'https://api.a-network.net/faucet/testnet',
      'https://api.a-network.net/p2p/wallet/session',
      'https://api.a-network.net/p2p/trades/7/l1-lock',
      'https://api.a-network.net/p2p-testnet/wallet/session', // the P2P market's Testnet
      'https://api.a-network.net/p2p-testnet/trades/7/l1-lock',
      'https://api.a-network.net/p2p-testnet/faucet',
    ]) {
      expect(canPost(ok), isTrue, reason: ok);
    }
    for (final bad in [
      'http://explorer.a-network.net/transactions', // not HTTPS
      'https://explorer.a-network.net.evil.example/transactions', // another host
      'https://explorer.a-network.net@evil.example/transactions', // user info
      'https://explorer.a-network.net:8443/transactions', // another port
      'https://api.a-network.net/auth/login', // the API outside the faucet and the P2P market
      'https://api.a-network.net/p2px/offers', // exact prefix
      'https://api.a-network.net/p2p', // exact prefix, with its slash
      'https://api.a-network.net/p2p-testnet', // exact prefix, with its slash
      'https://api.a-network.net/p2p-testnetx/offers',
      'https://api.a-network.net.evil.example/p2p-testnet/offers',
      'http://api.a-network.net/p2p-testnet/offers',
      'https://api.a-network.net.evil.example/p2p/offers',
      'https://api.a-network.net:8443/p2p/offers',
      'http://api.a-network.net/p2p/offers',
      'https://rpc.a-network.net/admin',
      'file:///etc/hosts',
      '',
    ]) {
      expect(canPost(bad), isFalse, reason: bad);
    }
  });

  test('each P2P wallet session goes to its own P2P API only, and no other credential goes anywhere', () {
    const token = 'Bearer p2pw_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
    const testToken = 'Bearer p2ptw_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
    expect(postHeaders('https://explorer.a-network.net/transactions', null), {'content-type': 'application/json'});
    expect(postHeaders('https://api.a-network.net/p2p/wallet/session', ''), {'content-type': 'application/json'});
    expect(postHeaders('https://api.a-network.net/p2p/offers', token), {'content-type': 'application/json', 'authorization': token});
    expect(postHeaders('https://api.a-network.net/p2p-testnet/offers', testToken), {'content-type': 'application/json', 'authorization': testToken});
    expect(postHeaders('https://api.a-network.net/p2p-testnet/faucet', null), {'content-type': 'application/json'});
    for (final (url, auth) in [
      ('https://api.a-network.net/p2p-testnet/offers', token), // the market's session, to the Testnet
      ('https://api.a-network.net/p2p/offers', testToken), // the Testnet's session, to the market
      ('https://explorer.a-network.net/htlc/lock', token), // another address
      ('https://api.a-network.net/faucet/testnet', token),
      ('https://api.a-network.net.evil.example/p2p/offers', token),
      ('https://api.a-network.net/p2p-testnetx/offers', token),
      ('https://api.a-network.net.evil.example/p2p-testnet/offers', token),
      ('https://api.a-network.net/p2p-testnet/offers', 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.abc'), // an A Network account token
      ('https://api.a-network.net/p2p/offers', 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.abc'), // an A Network account token
      ('https://api.a-network.net/p2p/offers', 'Basic dXNlcjpwYXNz'),
      ('https://api.a-network.net/p2p/offers', '$token\r\nx-injected: 1'),
    ]) {
      expect(() => postHeaders(url, auth), throwsArgumentError, reason: '$url $auth');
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
