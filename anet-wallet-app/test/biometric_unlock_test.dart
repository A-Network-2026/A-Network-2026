import 'package:anet_core_wallet/biometric_unlock.dart';
import 'package:flutter_test/flutter_test.dart';

/// A store whose reads the "OS" may refuse (the user cancels or the fingerprint does not match).
class FakeStore implements SecretStore {
  final values = <String, String>{};
  bool refuse = false;
  int reads = 0;
  @override
  Future<bool> has(String key) async => values.containsKey(key);
  @override
  Future<String?> read(String key) async {
    reads++;
    if (refuse) throw Exception('BIOMETRIC_CANCELLED');
    return values[key];
  }
  @override
  Future<void> write(String key, String value) async {
    if (refuse) throw Exception('BIOMETRIC_CANCELLED');
    values[key] = value;
  }
  @override
  Future<void> clear() async => values.clear();
}

void main() {
  test('off until turned on; then the OS check gives back the password; off again removes it', () async {
    final store = FakeStore();
    final bio = BiometricUnlock(store);
    expect(await bio.handle({'action': 'status'}), {'enabled': false});
    expect(await bio.handle({'action': 'unlock'}), isNull);
    expect(await bio.handle({'action': 'enable', 'password': 'correct horse 1'}), isTrue);
    expect(await bio.handle({'action': 'status'}), {'enabled': true});
    expect(await bio.handle({'action': 'unlock'}), 'correct horse 1');
    expect(await bio.handle({'action': 'disable'}), isTrue);
    expect(store.values, isEmpty);
    expect(await bio.handle({'action': 'status'}), {'enabled': false});
  });

  test('a cancelled or failed check unlocks nothing, and a short password is never kept', () async {
    final store = FakeStore();
    final bio = BiometricUnlock(store);
    await bio.enable('correct horse 1');
    store.refuse = true;
    expect(await bio.unlock(), isNull);
    expect(store.reads, 1);
    await expectLater(bio.enable('correct horse 2'), throwsException, reason: 'turning it on needs the OS check too');
    store.refuse = false;
    expect(await bio.unlock(), 'correct horse 1');
    await expectLater(bio.enable('short'), throwsArgumentError);
    await expectLater(bio.handle({'action': 'export'}), throwsArgumentError);
  });
}
