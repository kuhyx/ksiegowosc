import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/legal/base.dart';
import 'package:ksiegowosc_app/legal/query.dart';
import 'package:ksiegowosc_app/legal/store_native.dart';
import 'package:ksiegowosc_app/legal/store_web.dart' as web;
import 'package:sqlite3/sqlite3.dart';

/// The cases the PC's search is tested with too.
final Map<String, Object?> cases = jsonDecode(
  File('../../tools/legal-rag/search-cases.json').readAsStringSync(),
) as Map<String, Object?>;

List<Map<String, Object?>> rows() =>
    (cases['rows']! as List<Object?>).cast<Map<String, Object?>>();

/// A library of the made-up rows, as db.ts makes one.
File library(Directory dir) {
  final file = File('${dir.path}/made.db');
  final db = sqlite3.open(file.path)
    ..execute(
      'CREATE TABLE units (id INTEGER PRIMARY KEY, kind TEXT, source TEXT, '
      'cite TEXT UNIQUE, ref TEXT, url TEXT, date TEXT, text TEXT)',
    )
    ..execute(
      'CREATE VIRTUAL TABLE units_fts USING fts5(cite, text, '
      "content='units', content_rowid='id', "
      "tokenize='unicode61 remove_diacritics 2')",
    );
  for (final r in rows()) {
    db.execute(
      'INSERT INTO units (kind, source, cite, ref, url, date, text) '
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        for (final k in [
          'kind',
          'source',
          'cite',
          'ref',
          'url',
          'date',
          'text',
        ])
          r[k],
      ],
    );
  }
  db
    ..execute("INSERT INTO units_fts(units_fts) VALUES ('rebuild')")
    ..close();
  return file;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late Directory dir;
  setUp(() => dir = Directory.systemTemp.createTempSync('legal'));
  tearDown(() => dir.deleteSync(recursive: true));

  test('words, hits and citations are the PC’s', () {
    final db = sqlite3.open(library(dir).path);
    for (final c
        in (cases['cases']! as List<Object?>).cast<Map<String, Object?>>()) {
      final q = '${c['q']}';
      expect(ftsQuery(q), c['or'], reason: q);
      expect(ftsQuery(q, 'AND'), c['and'], reason: q);
      if (c['kind'] != null) continue;
      expect(
        [for (final u in search(db, q, k: c['k']! as int)) u.cite],
        c['cites'],
        reason: q,
      );
    }
    db.close();
    for (final r in rows()) {
      expect(Unit.fromRow(r).citation, r['citation']);
    }
  });

  test('a named unit is found in a sentence', () {
    expect(namedIn('co mówi art. 22p ust. 4 PIT, a § 2 RMF-odsetki?'), [
      'art. 22p ust. 4 PIT',
      '§ 2 RMF-odsetki',
    ]);
    expect(citeQuery('co to'), isNull);
  });

  group('the copy', () {
    late Uint8List served;
    late String sha;
    var wrong = false;
    var none = false;
    var asked = <String>[];
    var now = DateTime(2026, 12, 27);
    late Api api;
    late LegalStore store;

    setUp(() {
      served = library(dir).readAsBytesSync();
      sha = sha256.convert(served).toString();
      wrong = none = false;
      asked = [];
      now = DateTime(2026, 12, 27);
      api = Api(
        Uri.parse('http://pc'),
        client: MockClient((r) async {
          asked.add(r.url.path);
          if (none) return http.Response('{"error":"none"}', 404);
          if (r.url.path == '/api/legal') {
            return http.Response(
              jsonEncode({'sha256': sha, 'size': served.length}),
              200,
            );
          }
          return http.Response.bytes(wrong ? [1, 2, 3] : served, 200);
        }),
      );
      store = LegalStore(
        () async => Directory('${dir.path}/legal'),
        clock: () => now,
      );
    });

    test('nothing off Wi-Fi, and no units without a copy', () async {
      await store.sync(api, unmetered: () async => false);
      expect(asked, isEmpty);
      expect(await store.units('małżonkowie'), isEmpty);
      none = true;
      await store.sync(api);
      expect(await store.units('małżonkowie'), isEmpty);
    });

    test('fetched once a day, checked, and swapped in whole', () async {
      await store.sync(api, unmetered: () async => true);
      expect(await store.units('art. 6 ust. 2 PIT'), isNotEmpty);
      asked.clear();
      await store.sync(api);
      expect(asked, isEmpty);

      final old = sha;
      served = Uint8List.fromList([...served, 0]);
      sha = sha256.convert(served).toString();
      wrong = true;
      now = now.add(const Duration(days: 2));
      await expectLater(store.sync(api), throwsFormatException);
      expect(File('${dir.path}/legal/$old.db').existsSync(), isTrue);
      expect(File('${dir.path}/legal/new.part').existsSync(), isFalse);
      wrong = false;
      await store.sync(api);
      expect(File('${dir.path}/legal/$sha.db').existsSync(), isTrue);
      expect(File('${dir.path}/legal/$old.db').existsSync(), isFalse);
    });

    test('a name that is no SHA-256 is refused', () async {
      sha = '../x';
      await expectLater(store.sync(api), throwsFormatException);
    });

    test('a copy that cannot be read is no copy', () async {
      await store.sync(api);
      File('${dir.path}/legal/$sha.db').writeAsStringSync('not a database');
      expect(await store.units('małżonkowie'), isEmpty);
    });
  });

  test('kept only on Android, in the session folder', () async {
    expect(web.platformLegal(), isNull);
    expect(platformLegal(android: false), isNull);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
          const MethodChannel('ksiegowosc/session'),
          (_) async => dir.path,
        );
    expect(await platformLegal(android: true)!.units('x'), isEmpty);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
          const MethodChannel('ksiegowosc/session'),
          (_) async => null,
        );
    await expectLater(
      platformLegal(android: true)!.units('x'),
      throwsStateError,
    );
  });
}
