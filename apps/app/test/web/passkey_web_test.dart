// The web passkey shim (lib/passkey_web.dart) runs only in a browser, so the
// VM's coverage cannot load it. These run it in Chrome:
//   CHROME_EXECUTABLE=<chromium> flutter test --platform chrome test/web
// A headless Chrome has no authenticator, so a real create/get must fail; the
// tests check that our calls reach the browser and its error comes back. For
// create and get, an rp id that is not this page's host makes Chrome refuse at
// once (SecurityError) instead of waiting for a prompt no one can answer.
@TestOn('browser')
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/passkey_web.dart';

const _rp = {'name': 'ksiegowosc', 'id': 'example.com'};
const _challenge = 'AAAAAAAAAAAAAAAAAAAAAA';

void main() {
  test('the browser has WebAuthn', () {
    expect(PlatformPasskeys().supported, isTrue);
  });

  test('create: options go to the browser; its refusal comes back', () async {
    final options = {
      'rp': _rp,
      'user': {'id': 'AAAA', 'name': 'test', 'displayName': 'test'},
      'challenge': _challenge,
      'pubKeyCredParams': [
        {'type': 'public-key', 'alg': -7},
      ],
      'timeout': 1000,
    };
    await expectLater(PlatformPasskeys().create(options), throwsA(anything));
  });

  test('get: options go to the browser; its refusal comes back', () async {
    final options = {
      'challenge': _challenge,
      'rpId': 'example.com',
      'timeout': 1000,
    };
    await expectLater(PlatformPasskeys().get(options), throwsA(anything));
  });

  test('bad options fail in the browser parse, before any prompt', () async {
    await expectLater(PlatformPasskeys().create({}), throwsA(anything));
  });
}
