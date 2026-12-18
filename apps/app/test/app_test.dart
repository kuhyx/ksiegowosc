// The whole app against a fake server (http MockClient) and a fake passkey
// (fake_server.dart).
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/passkey.dart';
import 'package:ksiegowosc_app/push.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';
import 'fake_steps.dart' show planAsks;

void main() {
  testWidgets('first passkey, the due list, a code, sign out, sign in', (
    t,
  ) async {
    final s = FakeServer();
    final k = FakePasskeys();
    // Once signed in, the phone's note check starts with a key from the
    // server (lib/push.dart).
    const push = MethodChannel('ksiegowosc/notes');
    final calls = <Object?>[];
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          ..setMockMethodCallHandler(push, (call) async {
            calls.add([call.method, call.arguments]);
            return call.method == 'start' ? false : null;
          });
    addTearDown(() => messenger.setMockMethodCallHandler(push, null));
    await t.pumpWidget(app(s, k, push: PhonePush(android: true)));
    await t.pumpAndSettle();
    expect(calls, [
      [
        'local',
        {'rows': '[]'},
      ],
      [
        'start',
        {'base': 'http://localhost:8787'},
      ],
    ]);

    await t.tap(find.text('Utwórz passkey na tym komputerze'));
    await t.pumpAndSettle();
    expect(k.calls, ['create c-/api/auth/register/options']);
    expect(s.posts['/api/auth/register/verify'], {
      'response': {'id': 'k1', 'type': 'public-key'},
    });
    expect(find.text('Wystaw fakturę'), findsOneWidget);
    expect(calls.last, [
      'key',
      {'key': 'phone-key'},
    ]);
    expect(find.text('Podatki i ZUS'), findsOneWidget);
    expect(find.text('ZUS za listopad 2026'), findsOneWidget);
    expect(find.text('Opłać do 18.12.2026'), findsOneWidget);
    expect(find.text('Konto firmowe'), findsOneWidget);
    expect(find.textContaining('12\u00a0345,67 zł'), findsOneWidget);
    expect(find.textContaining('stan na 2026-12-08'), findsOneWidget);
    await t.tap(find.text('Terminy'));
    await t.pumpAndSettle();
    expect(find.text('Do zrobienia'), findsOneWidget);
    expect(find.textContaining('432,54 zł'), findsOneWidget);
    expect(find.textContaining('2 dni temu'), findsOneWidget);
    await t.tap(find.textContaining('2 dni temu'));
    await t.pumpAndSettle();
    expect(find.text('nasza kwota 432,54 zł'), findsOneWidget);
    await t.tapAt(const Offset(10, 10));
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('PIT-36 (podgląd)'));
    await t.pumpAndSettle();
    expect(find.text('PIT-36 (podgląd)'), findsOneWidget);
    expect(find.text('3 600,00 zł'), findsOneWidget);
    expect(
      find.text('Brak jeszcze PIT-11 za 2026 od drugiego płatnika.'),
      findsOneWidget,
    );
    await t.pageBack();
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('Dodaj urządzenie'));
    await t.pumpAndSettle();
    expect(find.text('ABCD-EFGH'), findsOneWidget);
    await t.tap(find.text('OK'));
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('Wyloguj'));
    await t.pumpAndSettle();
    expect(find.text('Zaloguj passkeyem'), findsOneWidget);
    await t.tap(find.text('Zaloguj passkeyem'));
    await t.pumpAndSettle();
    expect(k.calls.last, 'get c-/api/auth/login/options');
    expect(find.text('Start'), findsWidgets);
  });

  testWidgets('tabs: transfers, checks and gate, the tax agent', (t) async {
    t.view.physicalSize = const Size(1000, 3000); // the whole list on screen
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final s = FakeServer()
      ..passkeys = 1
      ..signedIn = true;
    await t.pumpWidget(app(s, FakePasskeys()));
    await t.pumpAndSettle();

    await t.tap(find.text('Przelewy'));
    await t.pumpAndSettle();
    expect(
      find.textContaining('170,00 zł'),
      findsOneWidget,
    ); // 1 170 (no-break space)
    expect(find.text('/TI/N1/OKR/26M11/SFP/PIT4R/'), findsOneWidget);
    expect(find.text('PIT4R'), findsOneWidget);

    await t.tap(find.text('Oszczędzanie'));
    await t.pumpAndSettle();
    expect(find.text('Notatka testowa'), findsOneWidget);

    await t.tap(find.text('Kontrola'));
    await t.pumpAndSettle();
    // The tab shows what is left of leaving the provider (no heading, the done
    // step hidden), then the timeline; only what is wrong shows above (in
    // Polish), no intro, nothing opened.
    expect(find.text('ZUS 2026-11: 900 zł → 1730 zł (+92%)'), findsOneWidget);
    expect(find.textContaining('2026-10: RÓŻNICA'), findsOneWidget);
    expect(find.text('Odejście od biura'), findsNothing);
    expect(find.text('3 czyste miesiące z rzędu'), findsNothing);
    await t.tap(find.text('Pokaż zrobione (1)'));
    await t.pumpAndSettle();
    expect(find.text('3 czyste miesiące z rzędu'), findsOneWidget);
    await t.tap(find.text('Ukryj zrobione'));
    await t.pumpAndSettle();
    expect(find.text('3 czyste miesiące z rzędu'), findsNothing);
    expect(find.text('E-mail do księgowej · do 5.01'), findsOneWidget);
    expect(find.text('Ryczałt w CEIDG · 1.01–22.02'), findsOneWidget);
    expect(find.text('Wypowiedzenie umowy · od 15.02'), findsOneWidget);
    expect(find.text('Wyślij dziś.'), findsNothing);
    // A row tapped shows its step open under the timeline.
    await t.tap(find.text('E-mail do księgowej · do 5.01'));
    await t.pumpAndSettle();
    expect(find.text('Wyślij dziś.'), findsOneWidget);
    await t.tap(find.text('PIT-36 za 2026 wysłany'));
    await t.pumpAndSettle();
    await t.tap(find.text('Zobacz PIT-36 (podgląd)'));
    await t.pumpAndSettle();
    expect(find.text('Zwrot z urzędu skarbowego'), findsOneWidget);
    await t.pageBack();
    await t.pumpAndSettle();
    await t.tap(find.text('Konto firmy zostaje po odejściu z biura'));
    await t.pumpAndSettle();
    await t.tap(find.text('Zmiana konta firmowego'));
    await t.pumpAndSettle();
    expect(find.text('Kody PKD'), findsOneWidget);
    await t.pageBack();
    await t.pumpAndSettle();
    expect(find.text('E-mail do księgowej · do 5.01'), findsOneWidget);
    // Pulled down, the list loads again.
    await t.fling(
      find.text('PIT-36 za 2026 wysłany'),
      const Offset(0, 400),
      1000,
    );
    await t.pumpAndSettle();
    expect(find.text('E-mail do księgowej · do 5.01'), findsOneWidget);

    // Opened again, or the app back on screen, Kontrola loads again: a
    // change on the server shows with no pull.
    final asked = planAsks;
    await t.tap(find.text('Start'));
    await t.pumpAndSettle();
    expect(planAsks, asked);
    await t.tap(find.text('Kontrola'));
    await t.pumpAndSettle();
    expect(planAsks, asked + 1);
    expect(find.text('E-mail do księgowej · do 5.01'), findsOneWidget);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pumpAndSettle();
    expect(planAsks, asked + 2);

    await t.tap(find.text('Start'));
    await t.pumpAndSettle();
    await t.tap(find.text('Statystyki'));
    await t.pumpAndSettle();
    expect(find.text('Dochód'), findsOneWidget);
    expect(find.text('Próg 32% (skala)'), findsOneWidget);
    await t.tap(find.text('Przychody i koszty'));
    await t.pumpAndSettle();
    expect(find.text('2026-11'), findsOneWidget);
    await t.pageBack();
    await t.pumpAndSettle();
    await t.tap(find.text('Przychody (4)'));
    await t.pumpAndSettle();
    expect(find.text('Lista przychodów'), findsOneWidget);
    expect(find.text('CLIENT INC'), findsNWidgets(4));
    expect(find.text('LISTOPAD 2026'), findsOneWidget);
    for (final (n, m) in [
      ('1/11/2026', 'nieopłacona, termin 2026-12-14'),
      ('2/11/2026', 'nieopłacona'),
      ('3/11/2026', 'opłacona 2026-12-01'),
      ('4/11/2026', 'opłacona'),
    ]) {
      await t.tap(find.textContaining(n));
      await t.pumpAndSettle();
      expect(find.text('2026-11-30 · US · bez KSeF · $m'), findsOneWidget);
      await t.tapAt(const Offset(10, 10));
      await t.pumpAndSettle();
    }
    await t.pageBack();
    await t.pumpAndSettle();
    await t.tap(find.text('Koszty (1)'));
    await t.pumpAndSettle();
    await t.tap(find.textContaining('K/1'));
    await t.pumpAndSettle();
    expect(
      find.text('2026-11-03 · KSeF K-1 · Usługi księgowe'),
      findsOneWidget,
    );
    expect(find.text('VAT 46,00 zł'), findsOneWidget);
    await t.tapAt(const Offset(10, 10));
    await t.pumpAndSettle();
    await t.pageBack();
    await t.pumpAndSettle();
    await t.tap(find.text('Koszty wg kategorii'));
    await t.pumpAndSettle();
    expect(find.text('Usługi księgowe'), findsOneWidget);
    expect(find.text('bez kategorii'), findsOneWidget);
    expect(find.byType(LinearProgressIndicator), findsNWidgets(2));
    await t.pageBack();
    await t.pumpAndSettle();
    await t.tap(find.text('Co się opłaca'));
    await t.pumpAndSettle();
    expect(find.text('Ryczałt (12%)'), findsOneWidget);
    await t.pageBack();
    await t.pumpAndSettle();
    await t.tap(find.text('Dokumenty firmy'));
    await t.pumpAndSettle();
    expect(find.text('Brak dokumentów'), findsOneWidget);
    await t.pageBack();
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Rok wcześniej'));
    await t.pumpAndSettle();
    await t.tap(find.text('Koszty (0)'));
    await t.pumpAndSettle();
    expect(find.text('Brak faktur w tym roku.'), findsOneWidget);
    await t.pageBack();
    await t.pumpAndSettle();
    await t.tap(find.text('Koszty wg kategorii'));
    await t.pumpAndSettle();
    expect(find.text('Brak kosztów w tym roku.'), findsOneWidget);
    await t.pageBack();
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Rok później'));
    await t.pumpAndSettle();
    expect(s.books, ['', '', '2025', '2026']); // Start's, then Statystyki
    await t.pageBack();
    await t.pumpAndSettle();

    await t.tap(find.text('Zapytaj'));
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField).last, 'Czy muszę wysłać ZAW-NR?');
    await t.tap(find.byTooltip('Wyślij'));
    await t.pumpAndSettle();
    expect(s.posts['/api/ask'], {
      'question': 'Czy muszę wysłać ZAW-NR?',
      'history': <Object?>[],
    });
    expect(find.textContaining('art. 22p ust. 4 PIT (Dz.U.'), findsOneWidget);
    expect(find.textContaining('get_provision art. 22p'), findsOneWidget);

    s.agentOn = false;
    await t.enterText(find.byType(TextField).last, 'A VAT?');
    await t.tap(find.byTooltip('Wyślij'));
    await t.pumpAndSettle();
    expect(find.textContaining('Agent jest wyłączony'), findsOneWidget);
    expect((s.posts['/api/ask']! as Map)['history'], hasLength(1));
  });

  testWidgets('a new device adds its passkey with the code', (t) async {
    final s = FakeServer()..passkeys = 1;
    await t.pumpWidget(app(s, FakePasskeys()));
    await t.pumpAndSettle();
    expect(find.text('Utwórz passkey na tym komputerze'), findsNothing);
    await t.enterText(find.byType(TextField), 'abcd-efgh');
    await t.pump();
    await t.tap(find.text('Dodaj passkey'));
    await t.pumpAndSettle();
    expect(s.posts['/api/auth/register/options'], {'code': 'abcd-efgh'});
    expect(find.text('Wystaw fakturę'), findsOneWidget);
  });

  testWidgets('a lost session sends you back to sign in', (t) async {
    final s = FakeServer()
      ..passkeys = 1
      ..signedIn = true
      ..expireOnDue = true;
    await t.pumpWidget(app(s, FakePasskeys()));
    await t.pumpAndSettle();
    expect(find.text('Zaloguj passkeyem'), findsOneWidget);
  });

  testWidgets('no passkeys on this build: say so', (t) async {
    await t.pumpWidget(app(FakeServer(), platformPasskeys()));
    await t.pumpAndSettle();
    expect(find.textContaining('nie ma jeszcze passkeyów'), findsOneWidget);
  });
}
