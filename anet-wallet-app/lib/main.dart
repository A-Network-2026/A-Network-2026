// ANET Core Wallet for Android and iOS: the browser extension's tested wallet page (assets/web, copied from
// anet-extension by tool/sync_web.mjs) in a WebView, with the app providing storage in Android Keystore / iOS
// Keychain, Layer 1 POSTs, the clipboard and links (web/bridge.js is the page's side).
import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

// Where the wallet posts through the app: the Layer 1 nodes (mainnet, and the testnet once test networks are
// shown), the RPC relay for the other networks, and the testnet faucet.
const _posts = [
  'https://explorer.a-network.net/',
  'https://testnet.a-network.net/',
  'https://rpc.a-network.net/rpc/',
  'https://api.a-network.net/faucet/',
];
const _stores = {'local', 'ls'}; // chrome.storage.local and localStorage of the wallet page

// Device check, compiled in only with --dart-define=ANET_SELFTEST=true: WebCrypto in the WebView, a wallet saved in
// secure storage, Layer 1 reads, a Layer 1 POST through the app, BNB Smart Chain, and the RPC relay and the testnet faucet
// through the app.
const _selfTest = bool.fromEnvironment('ANET_SELFTEST');
const _selfTestJs = '''
(async () => {
  for (let i = 0; i < 100 && !(window.AnetKeyring && window.AnetWallet); i++) await new Promise((r) => setTimeout(r, 100));
  const r = { secure: window.isSecureContext, subtle: !!(window.crypto && crypto.subtle) };
  try {
    await AnetKeyring.create('selftest-password-1');
    r.anet = AnetWallet.currentAddress(); r.evm = AnetKeyring.evmAddress(); r.saved = !!localStorage.getItem('anet:web:keystore:v1');
  } catch (e) { r.createError = String((e && e.message) || e); }
  try { r.chain = (await (await fetch('https://explorer.a-network.net/sync/head')).json()).chain_id; } catch (e) { r.readError = String((e && e.message) || e); }
  try { r.post = (await fetch('https://explorer.a-network.net/transactions', { method: 'POST', body: '{}' })).status; } catch (e) { r.postError = String((e && e.message) || e); }
  try { r.bsc = await AnetEvmCore.rpc(56, 'eth_chainId', []); } catch (e) { r.bscError = String((e && e.message) || e); }
  try { r.relay = (await (await fetch('https://rpc.a-network.net/rpc/8453', { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' })).json()).result; } catch (e) { r.relayError = String((e && e.message) || e); }
  try { r.faucet = (await fetch('https://api.a-network.net/faucet/testnet', { method: 'POST', body: '{}' })).status; } catch (e) { r.faucetError = String((e && e.message) || e); }
  AnetNative.postMessage(JSON.stringify({ id: 0, op: 'selftest', args: r }));
})();
''';

// A storage error must never erase the encrypted wallet: resetOnError stays off.
const _secure = FlutterSecureStorage(
  aOptions: AndroidOptions(resetOnError: false),
  iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
);

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const WalletApp());
}

class WalletApp extends StatelessWidget {
  const WalletApp({super.key});

  @override
  Widget build(BuildContext context) => const MaterialApp(
        title: 'ANET Core Wallet',
        debugShowCheckedModeBanner: false,
        home: WalletPage(),
      );
}

class WalletPage extends StatefulWidget {
  const WalletPage({super.key});

  @override
  State<WalletPage> createState() => _WalletPageState();
}

class _WalletPageState extends State<WalletPage> with WidgetsBindingObserver {
  late final WebViewController _web;
  Future<void> _writes = Future.value(); // saves run in the order the page made them
  bool _covered = false; // hides the wallet in the app switcher

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _web = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..addJavaScriptChannel('AnetNative', onMessageReceived: (m) => _handle(m.message))
      ..setNavigationDelegate(NavigationDelegate(onPageFinished: (_) {
        if (_selfTest) _web.runJavaScript(_selfTestJs);
      }, onNavigationRequest: (request) {
        if (request.url.startsWith('file:') || request.url == 'about:blank') return NavigationDecision.navigate;
        _open(request.url);
        return NavigationDecision.prevent;
      }))
      ..setOnJavaScriptAlertDialog((request) => _alert(request.message))
      ..setOnJavaScriptConfirmDialog((request) => _confirm(request.message))
      ..setOnJavaScriptTextInputDialog((request) => _prompt(request.message))
      ..loadFlutterAsset('assets/web/index.html');
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    setState(() => _covered = state != AppLifecycleState.resumed);
    if (state == AppLifecycleState.resumed) {
      _web.runJavaScript('window.__anetBridge && window.__anetBridge.resumed()');
    }
  }

  Future<void> _handle(String raw) async {
    final message = jsonDecode(raw) as Map<String, dynamic>;
    final id = message['id'];
    try {
      final value = await _run(message['op'] as String, message['args']);
      await _reply(id, true, value);
    } catch (e) {
      await _reply(id, false, e.toString());
    }
  }

  Future<void> _reply(Object? id, bool ok, Object? value) =>
      _web.runJavaScript('window.__anetBridge.resolve(${jsonEncode(id)}, $ok, ${jsonEncode(value)})');

  Future<Object?> _run(String op, Object? args) async {
    switch (op) {
      case 'init':
        final info = await PackageInfo.fromPlatform();
        return {'version': info.version, 'local': await _read('local'), 'ls': await _read('ls')};
      case 'save':
        final a = args as Map<String, dynamic>;
        final key = a['key'] as String;
        if (!_stores.contains(key)) throw ArgumentError('unknown store $key');
        final value = jsonEncode(a['value']);
        final write = _writes.then((_) => _secure.write(key: key, value: value));
        _writes = write.catchError((_) {});
        await write;
        return null;
      case 'clipboard':
        await Clipboard.setData(ClipboardData(text: args as String));
        return null;
      case 'open':
        await _open(args as String);
        return null;
      case 'selftest':
        if (_selfTest) debugPrint('ANET_SELFTEST ${jsonEncode(args)}');
        return null;
      case 'post':
        final a = args as Map<String, dynamic>;
        final url = a['url'] as String;
        if (!_posts.any(url.startsWith)) throw ArgumentError('the wallet does not post to $url');
        final res = await http.post(Uri.parse(url), headers: {'content-type': 'application/json'}, body: a['body'] as String);
        return {'status': res.statusCode, 'body': res.body};
    }
    throw ArgumentError('unknown operation $op');
  }

  Future<Map<String, dynamic>> _read(String key) async {
    final raw = await _secure.read(key: key);
    return raw == null ? <String, dynamic>{} : (jsonDecode(raw) as Map<String, dynamic>);
  }

  Future<void> _open(String url) async {
    final uri = Uri.tryParse(url);
    if (uri != null && (uri.scheme == 'https' || uri.scheme == 'http' || uri.scheme == 'mailto')) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _alert(String message) => showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          content: Text(message),
          actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))],
        ),
      );

  Future<bool> _confirm(String message) async =>
      await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          content: Text(message),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
            TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('OK')),
          ],
        ),
      ) ??
      false;

  // The wallet asks for its password this way (Back up); the text is hidden.
  Future<String> _prompt(String message) async {
    final field = TextEditingController();
    final value = await showDialog<String>(
      context: context,
      builder: (c) => AlertDialog(
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(message),
          TextField(controller: field, obscureText: true, autofocus: true),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(c, field.text), child: const Text('OK')),
        ],
      ),
    );
    field.dispose();
    return value ?? '';
  }

  @override
  Widget build(BuildContext context) {
    final dark = MediaQuery.platformBrightnessOf(context) == Brightness.dark;
    final background = dark ? const Color(0xFF0B1220) : Colors.white;
    return Scaffold(
      backgroundColor: background,
      body: SafeArea(
        child: Stack(children: [
          WebViewWidget(controller: _web),
          if (_covered)
            Positioned.fill(
              child: ColoredBox(
                color: background,
                child: Center(child: Image.asset('assets/app/logo.png', width: 96, height: 96)),
              ),
            ),
        ]),
      ),
    );
  }
}
