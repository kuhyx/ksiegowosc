// The phone's backup copy: when to fetch, what to keep, and one sync with a
// made-up server and folder.
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/backup_copy.dart';

const a = '20261130T013000Z.tar.zst.age';
const b = '20261201T013000Z.tar.zst.age';
const c = '20261207T013000Z.tar.zst.age';
const d = '20261208T013000Z.tar.zst.age';

class MemStore implements PackStore {
  new({this.wifi = true});

  final bool wifi;
  final files = <String, List<int>>{};

  @override
  bool get supported => true;

  @override
  Future<bool> unmetered() async => wifi;

  @override
  Future<List<String>> names() async => files.keys.toList();

  @override
  Future<void> save(String name, Stream<List<int>> bytes) async =>
      files[name] = [for (final chunk in await bytes.toList()) ...chunk];

  @override
  Future<void> delete(String name) async => files.remove(name);

  @override
  Future<List<int>?> read(String name) async => files[name];

  @override
  Future<String> where() async => '/Documents/ksiegowosc';
}

void main() {
  test('fetch: none yet, a new month, or a week newer; not the same one', () {
    expect(shouldFetch([], c), isTrue);
    expect(shouldFetch([a], b), isTrue);
    expect(shouldFetch([b], c), isFalse);
    expect(shouldFetch([b], '20261208T013000Z.tar.zst.age'), isTrue);
    expect(shouldFetch([c], c), isFalse);
    expect(shouldFetch([], 'secret.txt'), isFalse);
  });

  test('keeps the two newest packs and leaves other files alone', () {
    expect(toDrop([c, a, b, 'notes.txt']), [a]);
    expect(toDrop([a, b]), isEmpty);
  });

  test(
    'one sync: on Wi-Fi it saves the newest pack and drops the oldest',
    () async {
      var served = 0;
      final api = Api(
        Uri.parse('https://books.example.test'),
        native: true,
        client: MockClient((req) async {
          if (req.url.path == '/api/backup') {
            return http.Response(jsonEncode({'name': d, 'size': 5000000}), 200);
          }
          served++;
          expect(req.url.path, '/api/backup/$d');
          expect(req.headers['origin'], 'https://books.example.test');
          return http.Response('age-encryption.org/v1', 200);
        }),
      );
      final store = MemStore()
        ..files[a] = [1]
        ..files[b] = [2];
      final line = await syncBackup(api, store);
      expect(line, contains('$d (5 MB)'));
      expect(store.files.keys, unorderedEquals([b, d]));
      expect(utf8.decode(store.files[d]!), 'age-encryption.org/v1');
      expect(await syncBackup(api, store), isNull);
      expect(await syncBackup(api, MemStore(wifi: false)), isNull);
      expect(served, 1);
    },
  );

  test('the key copy: fetched each sync, saved only when it changed', () async {
    var copy = 'locked-1';
    final api = Api(
      Uri.parse('https://books.example.test'),
      native: true,
      client: MockClient((req) async {
        if (req.url.path == '/api/backup') {
          return http.Response(
            jsonEncode({'name': d, 'size': 1, 'keyCopy': true}),
            200,
          );
        }
        if (req.url.path == '/api/backup/$keyCopy') {
          return http.Response(copy, 200);
        }
        return http.Response('pack', 200);
      }),
    );
    final store = MemStore()..files[d] = [1];
    expect(await syncBackup(api, store), contains('Kopia: restore-line.age'));
    expect(utf8.decode(store.files[keyCopy]!), 'locked-1');
    expect(await syncBackup(api, store), isNull);
    copy = 'locked-2';
    expect(await syncBackup(api, store), isNotNull);
    expect(utf8.decode(store.files[keyCopy]!), 'locked-2');
    expect(toDrop([a, b, c, keyCopy]), [a]);
  });
}
