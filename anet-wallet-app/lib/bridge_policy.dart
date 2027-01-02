// What the wallet page in the WebView may ask the app to do. Kept apart from main.dart so it is unit-tested.

/// Where the wallet posts through the app: the Layer 1 nodes (mainnet, and the testnet once test networks are
/// shown), the RPC relay for the other networks, the testnet faucet and the P2P market (and its Testnet).
const walletPosts = [
  'https://explorer.a-network.net/',
  'https://testnet.a-network.net/',
  'https://rpc.a-network.net/rpc/',
  'https://api.a-network.net/faucet/',
  ...p2pApis,
];

/// The P2P market's API: the only address the app sends the page's P2P wallet session to.
const p2pApi = 'https://api.a-network.net/p2p/';

/// The P2P market's Testnet (test tokens, no value): its own API and wallet sessions.
const p2pTestnetApi = 'https://api.a-network.net/p2p-testnet/';
const p2pApis = [p2pApi, p2pTestnetApi];

/// Each API's wallet session: `p2pw_…` for the market, `p2ptw_…` for its Testnet.
final _p2pSessions = {
  p2pApi: RegExp(r'^Bearer p2pw_[A-Za-z0-9_-]{20,128}$'),
  p2pTestnetApi: RegExp(r'^Bearer p2ptw_[A-Za-z0-9_-]{20,128}$'),
};

/// chrome.storage.local and localStorage of the wallet page.
const walletStores = {'local', 'ls'};

/// A POST the app makes for the page: HTTPS only, to one of [walletPosts], with no user info or port tricks.
bool canPost(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null || uri.scheme != 'https' || uri.userInfo.isNotEmpty || uri.hasPort) return false;
  return walletPosts.any((prefix) => url.startsWith(prefix) && uri.host == Uri.parse(prefix).host);
}

/// The headers of a POST the app makes for the page: JSON, plus a P2P wallet session for its own API only (`p2pw_…`
/// to the market's, `p2ptw_…` to the Testnet's). Any other credential, or one for another address, is refused.
Map<String, String> postHeaders(String url, String? authorization) {
  const json = {'content-type': 'application/json'};
  if (authorization == null || authorization.isEmpty) return json;
  RegExp? session;
  if (canPost(url)) {
    for (final api in p2pApis) {
      if (url.startsWith(api)) session = _p2pSessions[api];
    }
  }
  if (session == null || !session.hasMatch(authorization)) {
    throw ArgumentError('the wallet sends no credentials to $url');
  }
  return {...json, 'authorization': authorization};
}

/// The wallet page itself (bundled files) loads inside the WebView; nothing else does.
bool staysInWebView(String url) => url.startsWith('file:') || url == 'about:blank';

/// Links the page opens leave the app for the browser or mail app; any other scheme is ignored.
bool opensOutside(String url) {
  final uri = Uri.tryParse(url);
  return uri != null && (uri.scheme == 'https' || uri.scheme == 'http' || uri.scheme == 'mailto');
}
