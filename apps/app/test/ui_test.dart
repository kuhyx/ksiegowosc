// The screens' less common paths, each against its own fake server
// (http MockClient): errors, a lost session, empty lists, refresh, copy.
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart' hide fail;
import 'package:http/http.dart' as http;
import 'package:ksiegowosc_app/app.dart';
import 'package:ksiegowosc_app/backup_copy.dart';
import 'package:ksiegowosc_app/passkey.dart';
import 'package:ksiegowosc_app/ui/ask_screen.dart';
import 'package:ksiegowosc_app/ui/due_screen.dart';
import 'package:ksiegowosc_app/ui/home_screen.dart';
import 'package:ksiegowosc_app/ui/pay_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_api.dart';
import 'fake_steps.dart';

const pack = '20261207T013000Z.tar.zst.age';

/// The user closes the passkey prompt.
class CancelledPasskeys implements Passkeys {
  @override
  bool get supported => true;

  @override
  Future<Map<String, Object?>> create(Map<String, Object?> options) =>
      Future.error(StateError('cancelled'));

  @override
  Future<Map<String, Object?>> get(Map<String, Object?> options) =>
      Future.error(StateError('cancelled'));
}

class OnePackStore implements PackStore {
  new({this.broken = false});

  final bool broken;
  final saved = <String>[];

  @override
  bool get supported => true;

  @override
  Future<bool> unmetered() async =>
      broken ? throw StateError('no network') : true;

  @override
  Future<List<String>> names() async => const [];

  @override
  Future<void> save(String name, Stream<List<int>> bytes) async {
    await bytes.drain<void>();
    saved.add(name);
  }

  @override
  Future<void> delete(String name) async {}

  @override
  Future<List<int>?> read(String name) async => null;

  @override
  Future<String> where() async => '/Documents/ksiegowosc';
}

void main() {
  testWidgets('no server: say so', (t) async {
    await show(
      t,
      AuthGate(
        api: fakeApi((req) async => fail(500)),
        passkeys: CancelledPasskeys(),
      ),
    );
    expect(find.text('Brak połączenia z serwerem'), findsOneWidget);
  });

  testWidgets('a passkey prompt closed: an error, still signed out', (t) async {
    final api = fakeApi(
      (req) async => switch (req.url.path) {
        '/api/auth/status' => ok({
          'signedIn': false,
          'passkeys': 0,
          'canAddFirst': true,
          'host': 'localhost',
        }),
        _ => ok({'challenge': 'c'}),
      },
    );
    await show(t, AuthGate(api: api, passkeys: CancelledPasskeys()));
    await t.tap(find.text('Utwórz passkey na tym komputerze'));
    await t.pumpAndSettle();
    expect(find.textContaining('cancelled'), findsOneWidget);
  });

  testWidgets('the phone copies the backup, or says why not', (t) async {
    final api = fakeApi(
      (req) async => switch (req.url.path) {
        '/api/backup' => ok({'name': pack, 'size': 2000000}),
        '/api/backup/$pack' => http.Response('age', 200),
        _ => fail(500),
      },
    );
    final store = OnePackStore();
    await show(t, HomeScreen(api: api, onSignedOut: () {}, packs: store));
    expect(store.saved, [pack]);
    expect(find.textContaining('Kopia zapasowa na telefonie'), findsOneWidget);

    await t.pumpWidget(const SizedBox());
    await show(
      t,
      HomeScreen(
        api: api,
        onSignedOut: () {},
        packs: OnePackStore(broken: true),
      ),
    );
    expect(find.textContaining('Kopia zapasowa się nie udała'), findsOneWidget);
  });

  testWidgets('transfers: a lost session, an error, notes, refresh, copy', (
    t,
  ) async {
    var out = 0;
    var answer = fail(401);
    final api = fakeApi((req) async => answer);
    await show(t, PayScreen(api: api, onSignedOut: () => out++));
    expect(out, 1);

    answer = fail(500);
    await t.pumpWidget(const SizedBox());
    await show(t, PayScreen(api: api, onSignedOut: () => out++));
    expect(find.text('Błąd'), findsOneWidget);
    expect(find.text('x500'), findsOneWidget);

    answer = ok({
      'today': '2026-12-07',
      'warnings': ['Brak salda ZUS'],
      'diff': true,
      'transfers': <Object?>[],
    });
    await t.pumpWidget(const SizedBox());
    await show(t, PayScreen(api: api, onSignedOut: () => out++));
    expect(find.textContaining('różni się od tej w biurze'), findsOneWidget);
    expect(find.text('Brak salda ZUS'), findsOneWidget);
    expect(find.text('Nic do zapłaty'), findsOneWidget);

    answer = ok({
      'today': '2026-12-07',
      'transfers': [
        {
          'due': '2026-12-20',
          'to': 'ZUS',
          'account': '11111111111111111111111111',
          'amount': 100000,
          'title': 'ZUS 2026-11',
          'what': 'składki',
        },
      ],
    });
    await t.tap(find.byTooltip('Odśwież'));
    await t.pumpAndSettle();
    expect(find.textContaining('ZUS  ·  1'), findsOneWidget);
    expect(find.text('Symbol formularza'), findsNothing);
    expect(find.text('Sprawdź numer konta'), findsOneWidget);
    await t.tap(find.byTooltip('Sprawdź u źródła'));
    await t.pumpAndSettle();
    expect(find.text('Sprawdź u źródła'), findsOneWidget);
    await t.pageBack();
    await t.pumpAndSettle();

    final copied = <Object?>[];
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'Clipboard.setData') copied.add(call.arguments);
        return null;
      },
    );
    addTearDown(
      () => t.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        null,
      ),
    );
    await t.tap(find.byTooltip('Kopiuj: Konto'));
    await t.pumpAndSettle();
    expect(copied, [
      {'text': '11111111111111111111111111'},
    ]);
    expect(find.text('Skopiowano: Konto'), findsOneWidget);
    await t.tap(find.text('Kopiuj wszystko'));
    await t.pumpAndSettle();
    expect((copied.last! as Map)['text'], startsWith('Konto: 1111'));
    expect((copied.last! as Map)['text'], contains('\nKwota: '));
    expect(out, 1);

    await t.tap(find.textContaining('ZUS  ·  1')); // fold it to one line
    await t.pumpAndSettle();
    expect(find.byTooltip('Kopiuj: Konto'), findsNothing);
    expect(find.text('Kopiuj wszystko'), findsNothing);
    await t.tap(find.textContaining('ZUS  ·  1'));
    await t.pumpAndSettle();
    expect(find.byTooltip('Kopiuj: Konto'), findsOneWidget);
  });

  testWidgets('due list: a lost session, an error, empty, all, colours', (
    t,
  ) async {
    var out = 0;
    var answer = fail(401);
    final asked = <String>[];
    final api = fakeApi((req) async {
      asked.add('${req.url.path}?${req.url.query}');
      return answer;
    });
    await show(t, DueScreen(api: api, onSignedOut: () => out++));
    expect(out, 1);

    answer = fail(500);
    await t.pumpWidget(const SizedBox());
    await show(t, DueScreen(api: api, onSignedOut: () => out++));
    expect(find.text('x500'), findsOneWidget);

    answer = ok({'today': '2026-12-07', 'rows': <Object?>[]});
    await t.pumpWidget(const SizedBox());
    await show(t, DueScreen(api: api, onSignedOut: () => out++));
    expect(find.text('Nic do zrobienia'), findsOneWidget);

    Map<String, Object?> row(
      String date,
      String check, {
      Object? provider,
      int? pay,
      String? note,
    }) => {
      'date': date,
      'kind': 'PIT-5',
      'what': 'pay PIT',
      'check': check,
      'provider': ?provider,
      'pay': ?pay,
      'note': ?note,
    };
    answer = ok({
      'today': '2026-12-07',
      'rows': [
        row('2026-12-10', 'same', pay: 1000, note: 'zapłać'),
        row('2026-12-20', 'DIFF', pay: 0, note: 'wyślij plik'),
        row(
          '2026-12-01',
          'same',
          provider: {'amount': 1000, 'status': 'paid', 'done': true},
        ),
        row('2027-01-30', ''),
      ],
    });
    await t.tap(find.byType(Switch));
    await t.pumpAndSettle();
    expect(asked.last, '/api/due?days=90&all=1');
    expect(find.textContaining('RÓŻNICA wobec biura'), findsOneWidget);
    expect(find.byIcon(Icons.check), findsOneWidget);
    // What it asks, the sum to pay; a sum of 0 is not shown.
    expect(find.textContaining('· zapłać'), findsOneWidget);
    expect(find.textContaining('· wyślij plik'), findsOneWidget);
    expect(find.text('10,00 zł'), findsOneWidget);
    expect(find.textContaining('0,00 zł'), findsOneWidget);
    // A tap opens the row's steps; back, the list loads again.
    final list = answer;
    answer = ok(dueStepsJson);
    await t.tap(find.textContaining('2026-12-10'));
    await t.pumpAndSettle();
    expect(asked.last, '/api/due/steps?kind=PIT-5&date=2026-12-10');
    expect(find.text('Pobierz plik JPK za listopad 2026'), findsOneWidget);
    answer = list;
    await t.pageBack();
    await t.pumpAndSettle();
    expect(asked.last, '/api/due?days=90&all=1');

    answer = fail(500);
    await t.tap(find.byTooltip('Dodaj urządzenie'));
    await t.pumpAndSettle();
    expect(find.text('Błąd: x500'), findsOneWidget);
    answer = fail(401);
    await t.tap(find.byTooltip('Dodaj urządzenie'));
    await t.pumpAndSettle();
    expect(out, 2);
  });

  testWidgets('the agent: Enter sends the question too', (t) async {
    final asked = <Object?>[];
    final api = fakeApi((req) async {
      asked.add(jsonDecode(req.body));
      return ok({'answer': 'Nie.', 'tools': <Object?>[], 'model': 'm'});
    });
    await show(t, AskScreen(api: api, onSignedOut: () {}));
    await t.enterText(find.byType(TextField), 'Czy VAT?');
    await t.testTextInput.receiveAction(TextInputAction.done);
    await t.pumpAndSettle();
    expect(asked, [
      {'question': 'Czy VAT?', 'history': <Object?>[]},
    ]);
    expect(find.text('Nie.'), findsOneWidget);
  });
}
