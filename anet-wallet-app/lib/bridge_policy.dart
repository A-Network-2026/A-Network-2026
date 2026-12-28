// What the wallet page in the WebView may ask the app to do. Kept apart from main.dart so it is unit-tested.

/// Where the wallet posts through the app: the Layer 1 nodes (mainnet, and the testnet once test networks are
/// shown), the RPC relay for the other networks, and the testnet faucet.
const walletPosts = [
  'https://explorer.a-network.net/',
  'https://testnet.a-network.net/',
  'https://rpc.a-network.net/rpc/',
  'https://api.a-network.net/faucet/',
];

/// chrome.storage.local and localStorage of the wallet page.
const walletStores = {'local', 'ls'};

/// A POST the app makes for the page: HTTPS only, to one of [walletPosts], with no user info or port tricks.
bool canPost(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null || uri.scheme != 'https' || uri.userInfo.isNotEmpty || uri.hasPort) return false;
  return walletPosts.any((prefix) => url.startsWith(prefix) && uri.host == Uri.parse(prefix).host);
}

/// The wallet page itself (bundled files) loads inside the WebView; nothing else does.
bool staysInWebView(String url) => url.startsWith('file:') || url == 'about:blank';

/// Links the page opens leave the app for the browser or mail app; any other scheme is ignored.
bool opensOutside(String url) {
  final uri = Uri.tryParse(url);
  return uri != null && (uri.scheme == 'https' || uri.scheme == 'http' || uri.scheme == 'mailto');
}
