// The phone's copy (offline.dart) and how the client uses it (api.dart):
// each answer kept, given back when the PC does not answer, dropped when
// the session goes (docs/offline.md).
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/offline.dart';

import 'fake_store.dart';

/// A PC that answers `ok` while [up], and is gone (no answer at all,
/// as when it is off) otherwise.
class Pc {
  bool up = true;

  /// The proxy's own 502 (empty body) instead of no answer.
  bool proxyDown = false;
  final seen = <String>[];

  Future<http.Response> call(http.Request r, http.Response Function() ok) {
    seen.add('${r.method} ${r.url.path}');
    if (!up) {
      if (proxyDown) return Future.syncValue(http.Response('', 502));
      throw const SocketExceptionLike();
    }
    return Future.syncValue(ok());
  }
}

class SocketExceptionLike implements Exception {
  const new();
}

final day = DateTime.utc(2026, 12, 13, 8, 5);

void main() {
  test('keyOf: FNV-1a 64 of the path, the same on every platform', () {
    expect(keyOf(''), 'cbf29ce484222325');
    expect(keyOf('a'), 'af63dc4c8601ec8c');
    expect(keyOf('/api/due?days=90'), '70fbb34750584e37');
    expect(keyOf('/api/files/Z telefonu/ą.pdf/page/3'), '0895d6f156251a35');
  });

  test('the bar line: why, and from when', () {
    expect(const Offline().line, 'Komputer nie odpowiada');
    expect(const Offline(network: true).line, 'Komputer nie odpowiada');
    expect(
      Offline(network: false, at: DateTime(2026, 3, 4, 9, 5)).line,
      'Telefon nie ma internetu · dane z 04.03 09:05',
    );
  });

  test('Copy: gateway, mapOf', () {
    expect(Copy.gateway(502, const {}), isTrue);
    expect(Copy.gateway(504, const {}), isTrue);
    expect(Copy.gateway(503, const {'error': 'agent off'}), isFalse);
    expect(Copy.gateway(500, const {}), isFalse);
    expect(Copy.mapOf('[1]'), isEmpty);
    expect(Copy.mapOf('<html>'), isEmpty);
    expect(Copy.mapOf('{"a":1}'), {'a': 1});
  });

  group('the client with a copy', () {
    late MemStore store;
    late Pc pc;
    late Api api;
    var now = day;
    var network = <bool?>[];

    setUp(() {
      store = MemStore();
      pc = Pc();
      now = day;
      network = [];
      api = Api(
        Uri.parse('https://books.example.test'),
        client: MockClient(
          (r) => pc.call(r, () {
            final p = r.url.path;
            if (p == '/api/files/a.png') {
              return http.Response.bytes([1, 2, 3], 200);
            }
            if (p == '/api/files/gone.png') return http.Response('', 404);
            if (p == '/api/auth/status') {
              return http.Response(
                jsonEncode({
                  'signedIn': true,
                  'passkeys': 1,
                  'canAddFirst': false,
                }),
                200,
              );
            }
            if (p == '/api/bank') return http.Response('{"error":"no"}', 401);
            if (p == '/api/ask') return http.Response('{"error":"x"}', 503);
            return http.Response(
              jsonEncode({'path': p, 'today': '2026-12-13', 'n': 1}),
              200,
            );
          }),
        ),
        copy: store,
        network: () async {
          network.add(null);
          return false;
        },
        clock: () => now,
      );
    });

    test('a GET is kept; with the PC off its copy comes back', () async {
      expect((await api.json('/api/due'))['n'], 1);
      expect(api.offline.value, isNull);
      expect(store.files.keys, ['get/${keyOf('/api/due')}']);
      pc.up = false;
      now = DateTime.utc(2026, 12, 15, 10);
      final j = await api.json('/api/due');
      // Its day moves on to the phone's: what is due today shows as today.
      expect(j['today'], '2026-12-15');
      expect(api.offline.value!.at, day);
      await pumpEventQueue();
      expect(api.offline.value!.network, isFalse);
      expect(network, hasLength(1));
      // The proxy's own 502 is the same as no answer.
      pc.proxyDown = true;
      expect((await api.json('/api/due'))['n'], 1);
      expect(network, hasLength(1));
    });

    test('an older copy shows on the bar; a newer one does not', () async {
      await api.json('/api/due');
      now = day.add(const Duration(hours: 1));
      await api.json('/api/pay');
      pc.up = false;
      await api.json('/api/pay');
      expect(api.offline.value!.at, now);
      await api.json('/api/due');
      expect(api.offline.value!.at, day);
      await api.json('/api/pay');
      expect(api.offline.value!.at, day);
    });

    test('a day already past the phone is left', () async {
      now = DateTime.utc(2026, 12, 10);
      await api.json('/api/due');
      pc.up = false;
      expect((await api.json('/api/due'))['today'], '2026-12-13');
    });

    test('no copy, or a POST: the error, status 0', () async {
      pc.up = false;
      await expectLater(
        api.json('/api/pay'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.unreachable, 'unreachable', isTrue)
              .having((e) => '$e', 'text', contains('jeszcze nie ma')),
        ),
      );
      await expectLater(
        api.ask('q', const []),
        throwsA(isA<ApiException>().having((e) => '$e', 'text', noServer)),
      );
      expect(api.offline.value!.at, isNull);
    });

    test('a clash of keys reads as no copy', () async {
      await store.write(
        'get/${keyOf('/api/pay')}',
        utf8.encode(
          jsonEncode({'path': '/api/other', 'at': '2026-12-13', 'body': '{}'}),
        ),
      );
      pc.up = false;
      await expectLater(api.json('/api/pay'), throwsA(isA<ApiException>()));
    });

    test('the server says why (503 with an error): no copy', () async {
      await expectLater(
        api.ask('q', const []),
        throwsA(isA<ApiException>().having((e) => e.status, 'status', 503)),
      );
      expect(api.offline.value, isNull);
    });

    test('the official numbers and the backup are never kept', () async {
      await api.json('/api/official/ids');
      await api.json('/api/backup');
      await api.json('/api/health');
      expect(store.files, isEmpty);
    });

    test('bytes: kept, then given back; a 404 stays an error', () async {
      expect(await api.bytes('/api/files/a.png'), [1, 2, 3]);
      await expectLater(
        api.bytes('/api/files/gone.png'),
        throwsA(isA<ApiException>().having((e) => e.status, 'status', 404)),
      );
      pc.up = false;
      expect(await api.bytes('/api/files/a.png'), [1, 2, 3]);
      expect(api.offline.value, isNotNull);
      await expectLater(
        api.bytes('/api/files/b.png'),
        throwsA(isA<ApiException>().having((e) => e.status, 'status', 0)),
      );
      pc.proxyDown = true;
      expect(await api.bytes('/api/files/a.png'), [1, 2, 3]);
      await expectLater(api.upload('x', Uint8List(1)), throwsA(anything));
      await expectLater(api.backupPack('p'), throwsA(isA<ApiException>()));
      pc.proxyDown = false;
      await expectLater(
        api.backupPack('p'),
        throwsA(isA<ApiException>().having((e) => e.status, 'status', 0)),
      );
    });

    test('retry: true once the PC answers; the bar goes', () async {
      pc.up = false;
      expect(await api.retry(), isFalse);
      expect(api.offline.value, isNotNull);
      pc.up = true;
      expect(await api.retry(), isTrue);
      expect(api.offline.value, isNull);
      expect(pc.seen.last, 'GET /api/health');
    });

    test('retry: any answer of the server counts', () async {
      final other = Api(
        Uri.parse('https://books.example.test'),
        client: MockClient((_) async => http.Response('{"error":"x"}', 500)),
      );
      expect(await other.retry(), isTrue);
    });

    test(
      'the session ends: a 401, a sign-out, signed out on the server',
      () async {
        Future<void> fill() async {
          await api.json('/api/due');
          await api.bytes('/api/files/a.png');
          await store.write('meta/prefetch', [1]);
          await store.write('out/1.json', [1]);
        }

        {
          await fill();
          await expectLater(api.bank(), throwsA(isA<ApiException>()));
          expect(store.files.keys, ['out/1.json']);
          await fill();
          await api.logout();
          expect(store.files.keys, ['out/1.json']);
          // Signed out on the server: the status says so.
          await fill();
          final out = Api(
            Uri.parse('https://books.example.test'),
            client: MockClient(
              (r) async => http.Response(
                jsonEncode({
                  'signedIn': false,
                  'passkeys': 1,
                  'canAddFirst': false,
                }),
                200,
              ),
            ),
            copy: store,
          );
          expect((await out.status()).signedIn, isFalse);
          expect(store.files.keys, ['out/1.json']);
          // The PC off: a sign-out drops the copy all the same.
          await fill();
          pc.up = false;
          await expectLater(api.logout(), throwsA(isA<ApiException>()));
          expect(store.files.keys, ['out/1.json']);
        }
      },
    );

    test('the kept status keeps you in while the PC is off', () async {
      expect((await api.status()).signedIn, isTrue);
      pc.up = false;
      expect((await api.status()).signedIn, isTrue);
      expect(api.outbox, isNotNull);
    });
  });

  test('no copy (the page on the PC): nothing kept, no outbox', () async {
    var n = 0;
    final api = Api(
      Uri.parse('http://localhost:8787'),
      client: MockClient((_) async {
        if (n++ > 0) throw const SocketExceptionLike();
        return http.Response('{"a":1}', 200);
      }),
    );
    expect(api.outbox, isNull);
    await api.json('/api/due');
    await expectLater(
      api.json('/api/due'),
      throwsA(isA<ApiException>().having((e) => '$e', 'text', noServer)),
    );
    await expectLater(api.bytes('/x'), throwsA(isA<ApiException>()));
    expect(api.offline.value, const TypeMatcher<Offline>());
    await api.kept.forget();
  });
}
