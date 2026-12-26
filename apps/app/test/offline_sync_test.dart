// What waits on the phone (outbox.dart) and the copy kept whole
// (offline_sync.dart): prefetch of each tab, then what waited goes.
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/offline.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/outbox.dart';

import 'fake_store.dart';

class Gone implements Exception {
  const new();
}

/// The PC's server for the sync: [down] paths get no answer at all.
class Server {
  final seen = <String>[];
  final down = <String>{};
  final broken = <String>{};
  bool all = false;
  Map<int, bool> years = <int, bool>{2026: true, 2025: true, 2024: false};
  http.Response Function(http.Request r)? upload;
  http.Response Function(http.Request r)? ask;

  static http.Response j(Object o) => http.Response(jsonEncode(o), 200);

  Future<http.Response> call(http.Request r) async {
    final p = r.url.path;
    seen.add(r.url.query.isEmpty ? p : '$p?${r.url.query}');
    if (all || down.contains(p)) throw const Gone();
    if (broken.contains(p)) return http.Response('{"error":"x"}', 500);
    if (p == '/api/books') {
      final y = int.parse(r.url.queryParameters['year'] ?? '2026');
      final sale = {'number': 'F/1', 'date': '', 'party': '', 'net': 1};
      return j({
        'year': y,
        'sales': [if (years[y] ?? false) sale],
        'costs': const <Object?>[],
        'months': const <Object?>[],
        'total': {'income': 0, 'costs': 0, 'gain': 0},
      });
    }
    if (p == '/api/due') {
      return j({
        'today': '2026-12-13',
        'rows': [
          {'date': '2026-12-20', 'kind': 'ZUS', 'what': 'w', 'check': ''},
        ],
      });
    }
    if (stepLists.contains(p)) {
      return j({
        'title': 't',
        'steps': [
          {
            'title': 's',
            'guide': {
              'label': 'g',
              'pages': [
                {'title': 'a', 'shot': 'a.jpg'},
                {'title': 'b'},
              ],
            },
          },
          {'title': 'no guide'},
        ],
      });
    }
    if (p == '/api/files' && r.method == 'GET') {
      Map<String, Object?> f(String name, int size, [int? pages]) => {
        'folder': 'firma',
        'label': 'Firma',
        'name': name,
        'size': size,
        'date': '2026-12-01',
        'pages': ?pages,
      };
      return j({
        'folders': [
          {'folder': 'firma'},
        ],
        'files': [
          f('a.pdf', 10, 40),
          f('b.png', 10),
          f('c.txt', 10),
          f('d.zip', 10),
          f('big.pdf', maxFile, 1),
        ],
      });
    }
    if (p == '/api/files') return upload!(r);
    if (p == '/api/ask') return ask!(r);
    if (p.startsWith('/api/files/') || p.startsWith('/api/guides/')) {
      return http.Response.bytes([1], 200);
    }
    return j(<String, Object?>{});
  }
}

void main() {
  late MemStore store;
  late Server pc;
  late Api api;
  var now = DateTime.utc(2026, 12, 13, 9);

  setUp(() {
    store = MemStore();
    pc = Server();
    now = DateTime.utc(2026, 12, 13, 9);
    api = Api(
      Uri.parse('https://books.example.test'),
      client: MockClient(pc.call),
      copy: store,
      clock: () => now,
    );
  });

  group('outbox', () {
    test('kept in order, counted, bytes beside, answered, removed', () async {
      final box = api.outbox!;
      final f = await box.add(
        OutKind.file,
        'a.pdf',
        {'name': 'a.pdf'},
        bytes: [7],
      );
      final q = await box.add(OutKind.ask, 'Czy?', {'q': 'Czy?'});
      await store.write('out/zz.json', utf8.encode('{"kind":"nope"}'));
      final items = await box.items();
      expect([for (final i in items) i.title], ['a.pdf', 'Czy?']);
      expect(items.first.at, now);
      expect(box.count.value, 2);
      expect(await box.bytes(f), [7]);
      await box.answered(q, {'q': 'Czy?', 'a': 'Tak'});
      expect(box.count.value, 1);
      expect((await box.items()).last.kind, OutKind.answer);
      expect((await box.items()).last.data['a'], 'Tak');
      await box.remove(f);
      expect(await box.bytes(f), isNull);
      expect(box.count.value, 0);
      // It stays when the session goes.
      await api.kept.forget();
      expect(await box.items(), hasLength(1));
    });
  });

  group('prefetch', () {
    test(
      'each tab, the books back to an empty year, the photos once',
      () async {
        expect(await prefetch(api), isTrue);
        expect(
          pc.seen,
          containsAll(['/api/due?days=90', '/api/forms?per=month']),
        );
        expect(pc.seen.where((p) => p.startsWith('/api/books')), [
          '/api/books',
          '/api/books?year=2025',
          '/api/books?year=2024',
        ]);
        expect(pc.seen.where((p) => p.startsWith('/api/guides/')), [
          '/api/guides/a.jpg',
        ]);
        expect(pc.seen, contains('/api/files'));
        expect(pc.seen.where((p) => p.startsWith('/api/files/')), isEmpty);
        // Within the hour: nothing; forced, all again but the kept photo.
        pc.seen.clear();
        now = now.add(const Duration(minutes: 59));
        expect(await prefetch(api), isFalse);
        expect(pc.seen, isEmpty);
        // Within the hour the calendar still gets what is due, from the copy.
        final kept = <Object?>[];
        expect(
          await prefetch(
            api,
            onDue: (d, p) async => kept.addAll([d.rows.single.kind, p?.title]),
          ),
          isFalse,
        );
        expect(kept, ['ZUS', 't']);
        expect(pc.seen, isEmpty);
        // What is due and Kontrola's plan go to the phone's note.
        final got = <Object?>[];
        expect(
          await prefetch(
            api,
            force: true,
            onDue: (d, p) async => got.addAll([d.rows.single.kind, p?.title]),
          ),
          isTrue,
        );
        expect(got, ['ZUS', 't']);
        expect(pc.seen.where((p) => p.startsWith('/api/guides/')), isEmpty);
      },
    );

    test('no books at all: no year before', () async {
      pc.broken.add('/api/books');
      expect(await prefetch(api), isTrue);
      expect(pc.seen.where((p) => p.startsWith('/api/books')), ['/api/books']);
      pc
        ..broken.clear()
        ..seen.clear()
        ..years = {};
      expect(await prefetch(api, force: true), isTrue);
      expect(pc.seen.where((p) => p.startsWith('/api/books?')), [
        '/api/books?year=2025',
      ]);
    });

    test(
      'on Wi-Fi the files: pages, photos, texts; once while the same',
      () async {
        expect(await prefetch(api, wifi: () async => true), isTrue);
        final files = pc.seen
            .where((p) => p.startsWith('/api/files/'))
            .toList();
        expect(files, hasLength(maxPages + 2));
        expect(files.first, '/api/files/firma/a.pdf/page/1');
        expect(files, contains('/api/files/firma/b.png'));
        expect(files, contains('/api/files/firma/c.txt'));
        expect(store.trimmed, [('bin', maxBytes)]);
        pc.seen.clear();
        expect(
          await prefetch(api, wifi: () async => true, force: true),
          isTrue,
        );
        expect(pc.seen.where((p) => p.startsWith('/api/files/')), isEmpty);
        // Off Wi-Fi: no file.
        expect(
          await prefetch(api, wifi: () async => false, force: true),
          isTrue,
        );
      },
    );

    test('the PC goes on the way: it stops', () async {
      pc.down.add('/api/due');
      expect(await prefetch(api), isFalse);
      expect(pc.seen, ['/api/due?days=90']);
      api.offline.value = null;
      pc
        ..down.clear()
        ..down.add('/api/files');
      expect(await prefetch(api), isFalse);
      api.offline.value = null;
      pc
        ..down.clear()
        ..down.add('/api/files/firma/a.pdf/page/1');
      expect(await prefetch(api, wifi: () async => true), isFalse);
    });

    test('no copy (the page on the PC): nothing', () async {
      final pcPage = Api(Uri.parse('http://x'), client: MockClient(pc.call));
      expect(await prefetch(pcPage), isFalse);
      expect(await flush(pcPage), isEmpty);
      expect(await keepQuestion(pcPage, 'q'), isFalse);
      expect(
        await keepInvoice(pcPage, {}, const ApiException(0, noServer)),
        isNull,
      );
      expect(pc.seen, isEmpty);
    });
  });

  group('flush and keep', () {
    test('a file and a question go; an invoice waits', () async {
      pc
        ..upload = ((r) => Server.j({'name': 'a (2).pdf'}))
        ..ask = ((r) => Server.j({'answer': 'Tak', 'tools': const <String>[]}));
      final box = api.outbox!;
      await box.add(OutKind.file, 'a.pdf', {'name': 'a.pdf'}, bytes: [1]);
      await box.add(OutKind.file, 'lost.pdf', {'name': 'lost.pdf'});
      await box.add(OutKind.ask, 'Czy?', {'q': 'Czy?'});
      await box.add(OutKind.invoice, 'Faktura', {'draft': <String, Object?>{}});
      expect(await flush(api), [
        'Wysłano na komputer: a (2).pdf',
        'Agent odpowiedział na pytanie: „Czy?”',
      ]);
      final left = await box.items();
      expect([for (final i in left) i.kind], [OutKind.answer, OutKind.invoice]);
      expect(left.first.data['a'], 'Tak');
      expect(await flush(api), isEmpty);
    });

    test('two at once: each file and question goes once', () async {
      pc
        ..upload = ((r) => Server.j({'name': 'a.pdf'}))
        ..ask = ((r) => Server.j({'answer': 'Tak', 'tools': const <String>[]}));
      final box = api.outbox!;
      await box.add(OutKind.file, 'a.pdf', {'name': 'a.pdf'}, bytes: [1]);
      await box.add(OutKind.ask, 'Czy?', {'q': 'Czy?'});
      final said = await Future.wait([flush(api), flush(api)]);
      expect(pc.seen, ['/api/files?name=a.pdf', '/api/ask']);
      expect(said.first, hasLength(2));
      expect(said.last, isEmpty);
    });

    test('the server says no: the line, and it goes', () async {
      pc
        ..upload = ((r) => http.Response('{"error":"za duzy"}', 413))
        ..ask = ((r) => http.Response('{"error":"off"}', 503));
      final box = api.outbox!;
      await box.add(OutKind.file, 'a.pdf', {'name': 'a.pdf'}, bytes: [1]);
      await box.add(OutKind.ask, 'Czy?', {'q': 'Czy?'});
      expect(await flush(api), ['a.pdf: HTTP 413', 'Czy?: off']);
      final left = await box.items();
      expect(left.single.data['a'], 'Błąd: off');
    });

    test('no PC: all stays', () async {
      pc.all = true;
      final box = api.outbox!;
      await box.add(OutKind.ask, 'Czy?', {'q': 'Czy?'});
      await box.add(OutKind.ask, 'A to?', {'q': 'A to?'});
      expect(await flush(api), isEmpty);
      expect(pc.seen, ['/api/ask']);
      expect(box.count.value, 2);
    });

    test('sendOrKeep: sent, or kept while the PC is off', () async {
      pc.upload = (r) => Server.j({'name': 'x.pdf'});
      expect((await sendOrKeep(api, 'x.pdf', Uint8List(1))).saved, 'x.pdf');
      pc.all = true;
      final r = await sendOrKeep(api, 'y.pdf', Uint8List(1));
      expect(r.saved, isNull);
      expect(r.waits, contains('y.pdf czeka na telefonie'));
      expect(api.outbox!.count.value, 1);
      expect(await keepQuestion(api, 'q'), isTrue);
      expect(
        await keepInvoice(api, {'name': 'Usługa'}, const ApiException(0, '')),
        contains('Faktura czeka na telefonie'),
      );
      expect(await keepInvoice(api, {}, const ApiException(500, '')), isNull);
      expect(await keepInvoice(api, {}, StateError('x')), isNull);
      expect(
        [for (final i in await api.outbox!.items()) i.title],
        ['y.pdf', 'q', 'Faktura: Usługa'],
      );
    });

    test('sendOrKeep: another error stays an error', () async {
      pc.upload = (r) => http.Response('{"error":"no"}', 400);
      await expectLater(
        sendOrKeep(api, 'x', Uint8List(1)),
        throwsA(isA<ApiException>()),
      );
      final pcPage = Api(
        Uri.parse('http://x'),
        client: MockClient((_) async => throw const Gone()),
      );
      await expectLater(
        sendOrKeep(pcPage, 'x', Uint8List(1)),
        throwsA(isA<ApiException>()),
      );
    });
  });
}
