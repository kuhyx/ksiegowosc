// The Android app's calls: our origin on each request, the session cookie
// kept from the answer and sent back, and dropped on sign out.
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';

void main() {
  test(
    'native: origin, then the cookie it was given, until sign out',
    () async {
      final seen = <Map<String, String>>[];
      final client = MockClient((req) async {
        seen.add(req.headers);
        final set = switch (req.url.path) {
          '/api/auth/login/verify' => 'ks_sid=abc; Path=/; HttpOnly; Secure',
          '/api/auth/logout' => 'ks_sid=; Max-Age=0; Path=/',
          _ => null,
        };
        return http.Response(
          jsonEncode({'ok': true}),
          200,
          headers: {'set-cookie': ?set},
        );
      });
      final api = Api(
        Uri.parse('https://books.example.test'),
        client: client,
        native: true,
      );
      await api.loginVerify({'id': 'k1'});
      await api.logout();
      await api.logout();
      expect(seen[0]['origin'], 'https://books.example.test');
      expect(seen[0]['cookie'], isNull);
      expect(seen[1]['cookie'], 'ks_sid=abc');
      expect(seen[2]['cookie'], isNull);
    },
  );

  test('web: no origin or cookie by hand (the browser does it)', () async {
    Map<String, String>? seen;
    final client = MockClient((req) async {
      seen = req.headers;
      return http.Response('{}', 200);
    });
    await Api(Uri.parse('http://localhost:8787'), client: client).logout();
    expect(seen!.containsKey('origin'), isFalse);
  });

  test('errors: a non-JSON body, a failed backup check or pack', () async {
    final api = Api(
      Uri.parse('https://books.example.test'),
      client: MockClient((req) async {
        return switch (req.url.path) {
          '/api/backup' => http.Response('{"error":"disk"}', 500),
          '/api/backup/x.age' => http.Response('no', 403),
          _ => http.Response('<html>teapot</html>', 418),
        };
      }),
    );
    await expectLater(
      api.status(),
      throwsA(
        isA<ApiException>()
            .having((e) => e.status, 'status', 418)
            .having((e) => e.signedOut, 'signedOut', isFalse)
            .having((e) => '$e', 'message', 'HTTP 418'),
      ),
    );
    await expectLater(
      api.backupInfo(),
      throwsA(isA<ApiException>().having((e) => '$e', 'message', 'disk')),
    );
    await expectLater(
      api.backupPack('x.age'),
      throwsA(isA<ApiException>().having((e) => e.status, 'status', 403)),
    );
  });

  test('no client given: the default one (here a fake via the zone)', () async {
    final api = http.runWithClient(
      () => Api(Uri.parse('https://books.example.test')),
      () => MockClient((req) async => http.Response('', 404)),
    );
    expect(await api.backupInfo(), isNull);
  });
}
