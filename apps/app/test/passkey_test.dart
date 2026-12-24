// Passkeys off a real device: Android's channel answered by a fake, and the
// browser's JSON flow (passkey.dart) driven with made-up WebAuthn calls.
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/passkey.dart';
import 'package:ksiegowosc_app/passkey_native.dart';

const channel = MethodChannel('ksiegowosc/passkeys');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

  test('this VM is not Android: no passkeys, and calls refuse', () async {
    expect(platformPasskeys().supported, isFalse);
    expect(PlatformPasskeys().supported, isFalse);
    await expectLater(
      PlatformPasskeys().create(const {}),
      throwsUnsupportedError,
    );
  });

  test('Android: options go out as JSON, the answer comes back', () async {
    final calls = <String>[];
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add('${call.method} ${call.arguments}');
      return jsonEncode({'id': 'k-${call.method}'});
    });
    final k = PlatformPasskeys(android: true);
    expect(k.supported, isTrue);
    expect(await k.create({'challenge': 'c1'}), {'id': 'k-create'});
    expect(await k.get({'challenge': 'c2'}), {'id': 'k-get'});
    expect(calls, ['create {"challenge":"c1"}', 'get {"challenge":"c2"}']);
  });

  test('Android gave no answer', () async {
    messenger.setMockMethodCallHandler(channel, (call) async => null);
    await expectLater(
      PlatformPasskeys(android: true).get(const {}),
      throwsStateError,
    );
  });

  test('the browser flow: JSON text both ways; none chosen fails', () async {
    final sent = <String>[];
    var has = false;
    final k = WebAuthnPasskeys(
      available: () => has,
      create: (o) async {
        sent.add('create $o');
        return '{"id":"k1","type":"public-key"}';
      },
      get: (o) async {
        sent.add('get $o');
        return null;
      },
    );
    expect(k.supported, isFalse);
    has = true;
    expect(k.supported, isTrue);
    expect(await k.create({'challenge': 'c1'}), {
      'id': 'k1',
      'type': 'public-key',
    });
    await expectLater(k.get({'challenge': 'c2'}), throwsStateError);
    expect(sent, ['create {"challenge":"c1"}', 'get {"challenge":"c2"}']);
  });

  test('a failed sign-in in plain words', () {
    PlatformException e(String code, String message) =>
        PlatformException(code: code, message: message);
    expect(
      passkeyError(e('Google Password Manager', '[15] Flow has timed out.')),
      startsWith('Czas minął.'),
    );
    expect(
      passkeyError(e('TYPE_USER_CANCELED', 'x')),
      startsWith('Przerwano.'),
    );
    expect(
      passkeyError(e('TYPE_NO_CREDENTIAL', 'x')),
      startsWith('Ten telefon nie ma passkeya'),
    );
    expect(
      passkeyError(e('wrong_type', 'not a passkey')),
      'Błąd: not a passkey',
    );
    expect(passkeyError(PlatformException(code: 'odd')), 'Błąd: odd');
    expect(passkeyError(StateError('x')), 'Błąd: Bad state: x');
  });
}
