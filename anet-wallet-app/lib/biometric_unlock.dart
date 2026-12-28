// Biometric unlock (Phase 2 directive §4). When the user turns it on, the wallet password is kept in a store of its own
// that the operating system opens only after a fingerprint, a face or the device PIN: an Android Keystore key that needs
// user authentication for every use and is invalidated when a new biometric is enrolled, or an iOS Keychain item with
// user presence on this device only. The OS does the matching; the app never sees a biometric image or template, only
// success or failure. The password still unlocks and the recovery phrase still restores: biometrics only stand in for
// typing the password on this device and never change who owns the wallet.
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// What [BiometricUnlock] needs from a secret store (a fake in tests).
abstract class SecretStore {
  Future<bool> has(String key);
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> clear();
}

/// The biometric-bound store, isolated from the wallet's own store (its own namespace and Keychain account).
class BiometricStore implements SecretStore {
  static const _storage = FlutterSecureStorage(
    aOptions: AndroidOptions.biometric(
      enforceBiometrics: true,
      requireBiometricsPerOperation: true,
      resetOnError: false,
      migrateOnAlgorithmChange: false,
      storageNamespace: 'anet_bio',
      biometricPromptTitle: 'ANET Core Wallet',
      biometricPromptSubtitle: 'Confirm it is you',
    ),
    iOptions: IOSOptions(
      accountName: 'anet_bio',
      accessibility: KeychainAccessibility.passcode,
      accessControlFlags: [AccessControlFlag.userPresence],
    ),
  );

  @override
  Future<bool> has(String key) => _storage.containsKey(key: key);
  @override
  Future<String?> read(String key) => _storage.read(key: key);
  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);
  @override
  Future<void> clear() => _storage.deleteAll();
}

class BiometricUnlock {
  BiometricUnlock(this.store);

  static const key = 'unlock';
  final SecretStore store;

  Future<bool> enabled() async {
    try {
      return await store.has(key);
    } catch (_) {
      return false;
    }
  }

  /// Turns it on with the password the page has just checked; the OS asks for the fingerprint, face or PIN.
  Future<void> enable(String password) async {
    if (password.length < 8) throw ArgumentError('The wallet password has at least 8 characters.');
    await store.write(key, password);
  }

  /// The password once the OS confirmed the user; null when they cancel or the check fails.
  Future<String?> unlock() async {
    try {
      final password = await store.read(key);
      return password == null || password.isEmpty ? null : password;
    } catch (_) {
      return null;
    }
  }

  Future<void> disable() async {
    try {
      await store.clear();
    } catch (_) {}
  }

  /// One page request: {action: status | enable | unlock | disable, password?}.
  Future<Object?> handle(Map<String, dynamic> args) async {
    switch (args['action']) {
      case 'status':
        return {'enabled': await enabled()};
      case 'enable':
        await enable((args['password'] ?? '') as String);
        return true;
      case 'unlock':
        return unlock();
      case 'disable':
        await disable();
        return true;
    }
    throw ArgumentError('unknown biometric action ${args['action']}');
  }
}
