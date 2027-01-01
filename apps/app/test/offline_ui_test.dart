// The app while the PC does not answer (docs/offline.md): the bar above
// the tab row, "Czeka na komputer", Zapytaj's waiting questions, and the
// tabs loading again once the PC is back.
import 'dart:convert';

import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart' hide fail;
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/offline.dart';
import 'package:ksiegowosc_app/outbox.dart';
import 'package:ksiegowosc_app/ui/ask_screen.dart';
import 'package:ksiegowosc_app/ui/home_screen.dart';
import 'package:ksiegowosc_app/ui/offline_bar.dart';
import 'package:ksiegowosc_app/ui/outbox_screen.dart';
import 'package:material_ui/material_ui.dart';
import 'package:phone_claude/phone_claude.dart';
import 'package:phone_claude/testing.dart';

import 'fake_api.dart';
import 'fake_store.dart';
import 'pages.dart';
import 'ui_test.dart' show OnePackStore;

class Gone implements Exception {
  const new();
}

/// The phone's client against a PC that is [up] or not.
class Phone {
  new() {
    api = Api(
      Uri.parse('https://books.example.test'),
      client: MockClient((r) async {
        final p = r.url.path;
        seen.add(p);
        if (!up) throw const Gone();
        return route[p]?.call(r) ?? fail(404);
      }),
      copy: store,
    );
  }

  final store = MemStore();
  late final Api api;
  bool up = true;
  final seen = <String>[];
  final route = <String, http.Response Function(http.Request)>{
    '/api/health': (_) => ok({'ok': true}),
    '/api/invoices/ksef': (_) => ok({'live': false}),
    '/api/invoices': (_) =>
        ok({'number': 'F/1', 'ksef': 'K1', 'live': false, 'pdf': true}),
    '/api/files': (_) => ok({'name': 'a (1).pdf'}),
    '/api/ask': (r) => ok({
      'answer': 'Tak, ${(jsonDecode(r.body) as Map)['question']}',
      'tools': const <Object?>[],
    }),
  };

  Outbox get box => api.outbox!;

  /// The PC goes: the next call says so.
  Future<void> down() async {
    up = false;
    await api.retry();
  }
}

/// The dialog shows over a running progress bar: no settling.
Future<void> settle(WidgetTester t) async {
  for (var i = 0; i < 5; i++) {
    await t.pump(const Duration(milliseconds: 300));
  }
}

Widget bar(Phone p, VoidCallback retry) => Scaffold(
  body: const SizedBox(),
  bottomNavigationBar: OfflineBar(api: p.api, onRetry: retry),
);

void main() {
  // No claude-phone here: an unmocked channel never answers in a widget test.
  setUp(
    () => PhoneClaude.instance = FakePhoneClaude(
      error: const PhoneClaudeException(PhoneClaudeException.notInstalled),
    ),
  );

  testWidgets('the bar: none, why and from when, what waits, retry', (t) async {
    final p = Phone();
    var tries = 0;
    await show(t, bar(p, () => tries++));
    expect(find.byType(Text), findsNothing);
    await p.down();
    await t.pumpAndSettle();
    expect(find.text('Komputer ✗'), findsOneWidget);
    await t.tap(find.byTooltip('Ponów'));
    expect(tries, 1);
    await p.box.add(OutKind.file, 'a.pdf', {'name': 'a.pdf'}, bytes: [1]);
    p.api.offline.value = null;
    await t.pumpAndSettle();
    expect(find.text('Połączono'), findsOneWidget);
    expect(find.byTooltip('Ponów'), findsNothing);
    await t.tap(find.text('1 czeka'));
    await t.pumpAndSettle();
    expect(appPage('Kolejka'), findsOneWidget);
    expect(find.text('a.pdf'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('the bar on the PC page: no outbox, nothing waits', (t) async {
    final api = fakeApi((_) async => fail(404));
    await show(
      t,
      Scaffold(
        body: OfflineBar(api: api, onRetry: () {}),
      ),
    );
    api.offline.value = const Offline(network: false);
    await t.pumpAndSettle();
    expect(find.text('Offline'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('Czeka na komputer: send now, remove, an invoice by hand', (
    t,
  ) async {
    final p = Phone();
    await show(t, OutboxScreen(api: p.api));
    expect(find.text('Pusto'), findsOneWidget);
    await t.tap(find.byTooltip('Wyślij'));
    await t.pumpAndSettle();
    expect(find.text('Wysłano: 0'), findsOneWidget);

    await p.box.add(OutKind.file, 'a.pdf', {'name': 'a.pdf'}, bytes: [1]);
    await p.box.add(OutKind.ask, 'Czy?', {'q': 'Czy?'});
    await p.box.add(OutKind.invoice, 'Faktura: Usługa', {
      'draft': {'name': 'Usługa', 'issued': '2026-12-13'},
    });
    await t.pumpWidget(const SizedBox());
    await show(t, OutboxScreen(api: p.api));
    expect(find.text('a.pdf'), findsOneWidget);
    // The file and the question go by themselves, the invoice by hand.
    expect(find.textContaining('Automatycznie · '), findsNWidgets(2));
    expect(find.textContaining('Ręcznie · '), findsOneWidget);

    // The PC off: all stays.
    p.up = false;
    await t.tap(find.byTooltip('Wyślij'));
    await t.pumpAndSettle();
    expect(find.text(noServer), findsOneWidget);
    await t.tap(find.text('Wyślij'));
    await t.pumpAndSettle();
    expect(find.textContaining('Niewysłane: $noServer'), findsOneWidget);

    // Back: the file and the question go, the invoice waits for you.
    p.up = true;
    await t.tap(find.byTooltip('Wyślij'));
    await t.pumpAndSettle();
    expect(find.textContaining('Wysłano: a (1).pdf'), findsOne);
    expect(find.text('a.pdf'), findsNothing);
    expect(find.text('Czy?'), findsNothing);
    await t.tap(find.text('Wyślij'));
    await settle(t);
    expect(find.text('Próba'), findsOneWidget);
    expect(find.text('Faktura: Usługa · 13.12.2026'), findsOneWidget);
    await expectWcagAaa(t);
    await t.tap(find.text('Anuluj'));
    await t.pumpAndSettle();
    expect(find.text('Faktura: Usługa'), findsOneWidget);
    await t.tap(find.text('Wyślij'));
    await settle(t);
    await expectWcagAaa(t);
    await t.tap(find.text('Próbuj'));
    await t.pumpAndSettle();
    expect(find.text('Próba: F/1 · KSeF K1'), findsOneWidget);
    expect(find.text('Pusto'), findsOneWidget);

    // The real KSeF: the warning; and one removed by hand.
    p.route['/api/invoices/ksef'] = (_) => ok({'live': true});
    p.route['/api/invoices'] = (_) =>
        ok({'number': 'F/2', 'ksef': 'K2', 'live': true, 'pdf': true});
    await p.box.add(OutKind.invoice, 'Faktura: A', {
      'draft': {'name': 'A', 'issued': '2026-12-14'},
    });
    await p.box.add(OutKind.invoice, 'Faktura: B', {
      'draft': {'name': 'B', 'issued': '2026-12-14'},
    });
    await t.tap(find.byTooltip('Wyślij'));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Usuń').first);
    await t.pumpAndSettle();
    expect(find.text('Faktura: A'), findsNothing);
    await t.tap(find.text('Wyślij'));
    await settle(t);
    expect(find.text('Nieodwracalne'), findsOneWidget);
    await expectWcagAaa(t);
    await t.tap(find.widgetWithText(FilledButton, 'Wyślij'));
    await t.pumpAndSettle();
    expect(find.textContaining('Wysłano: F/2'), findsOne);
    await expectWcagAaa(t);
  });

  testWidgets('Zapytaj: a question waits; its answer comes by itself', (
    t,
  ) async {
    final p = Phone()..up = false;
    await show(t, AskScreen(api: p.api, onSignedOut: () {}));
    await t.enterText(find.byType(TextField), 'Czy muszę?');
    await t.tap(find.byTooltip('Wyślij'));
    await t.pumpAndSettle();
    expect(find.text('Czy muszę?'), findsOneWidget);
    expect(find.text('Czeka…'), findsOneWidget);
    p.up = true;
    // As the home screen's sync does it.
    final q = (await p.box.items()).single;
    await p.box.answered(q, {
      'q': q.title,
      'a': 'Tak',
      'tools': ['get_provision art. 1'],
    });
    await t.pumpAndSettle();
    expect(find.text('Tak'), findsOneWidget);
    expect(find.textContaining('get_provision art. 1'), findsOneWidget);
    expect(find.text('Czeka…'), findsNothing);
    expect(await p.box.items(), isEmpty);
    await expectWcagAaa(t);
  });

  testWidgets("home: the bar, a minute's retry, the tabs again when back", (
    t,
  ) async {
    final p = Phone();
    p.route['/api/backup'] = (_) => fail(404);
    await show(
      t,
      HomeScreen(api: p.api, onSignedOut: () {}, packs: OnePackStore()),
    );
    await p.box.add(OutKind.file, 'a.pdf', {'name': 'a.pdf'}, bytes: [1]);
    p.up = false;
    await t.tap(find.text('Terminy'));
    await t.pumpAndSettle();
    expect(find.textContaining('Komputer ✗'), findsOneWidget);
    p.seen.clear();
    await t.pump(const Duration(minutes: 1));
    expect(p.seen, ['/api/health']);
    // Back on screen with the PC still off: one more try.
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pump();
    expect(p.seen, ['/api/health', '/api/health']);
    // The PC is back: the file goes, the tabs load again.
    p.up = true;
    p.seen.clear();
    await t.tap(find.byTooltip('Ponów'));
    await t.pumpAndSettle();
    expect(p.seen, containsAllInOrder(['/api/health', '/api/files']));
    expect(find.textContaining('Wysłano: a (1).pdf'), findsOne);
    expect(p.seen.where((s) => s == '/api/due'), isNotEmpty);
    // Back on screen with the PC there: what waited goes.
    p.seen.clear();
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pumpAndSettle();
    expect(p.seen, isNot(contains('/api/health')));
    await toastGone(t);
    await expectWcagAaa(t);
  });

  testWidgets('home: no PC at start, no word on the backup', (t) async {
    final p = Phone()..up = false;
    await show(
      t,
      HomeScreen(api: p.api, onSignedOut: () {}, packs: OnePackStore()),
    );
    expect(find.textContaining('Nieskopiowano'), findsNothing);
    expect(find.textContaining('Komputer ✗'), findsOneWidget);
    // A backup error of the server's own still shows.
    p.up = true;
    p.route['/api/backup'] = (_) => fail(500);
    await t.pumpWidget(const SizedBox());
    await show(
      t,
      HomeScreen(api: p.api, onSignedOut: () {}, packs: OnePackStore()),
    );
    expect(find.textContaining('Nieskopiowano: '), findsOne);
    await expectWcagAaa(t);
  });
}
