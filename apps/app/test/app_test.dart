// The whole app against a fake server (http MockClient) and a fake passkey
// (fake_server.dart).
import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/passkey.dart';
import 'package:ksiegowosc_app/push.dart';
import 'package:ksiegowosc_app/ui/sign_in_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';
import 'fake_steps.dart' show planAsks;
import 'pages.dart';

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
        {'base': 'http://localhost:8787', 'signedIn': false},
      ],
    ]);

    await t.tap(find.text('Utwórz'));
    await t.pumpAndSettle();
    expect(k.calls, ['create c-/api/auth/register/options']);
    expect(s.posts['/api/auth/register/verify'], {
      'response': {'id': 'k1', 'type': 'public-key'},
    });
    expect(find.text('Faktura'), findsOneWidget);
    expect(calls.last, [
      'key',
      {'key': 'phone-key'},
    ]);
    expect(find.text('Razem'), findsOneWidget);
    expect(find.text('ZUS za listopad 2026'), findsOneWidget);
    expect(find.text('Termin: 18.12.2026'), findsOneWidget);
    expect(find.text('Konto'), findsOneWidget);
    expect(find.textContaining('70\u00a0000,00 zł'), findsOneWidget);
    expect(find.textContaining('stan: 2026-12-08'), findsOneWidget);
    await t.tap(find.text('Terminy'));
    await t.pumpAndSettle();
    expect(appPage('Terminy'), findsOneWidget);
    expect(find.textContaining('432,54 zł'), findsOneWidget);
    expect(find.textContaining('2 dni temu'), findsOneWidget);
    await t.tap(find.textContaining('2 dni temu'));
    await t.pumpAndSettle();
    // The row's steps, under its own name.
    expect(find.text('ZUS 11/2026'), findsOneWidget);
    expect(find.text('Pobierz plik JPK za listopad 2026'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('PIT-36'));
    await t.pumpAndSettle();
    expect(appPage('PIT-36 (podgląd)'), findsOneWidget);
    expect(find.text('1 000,00 zł'), findsOneWidget);
    expect(
      find.text('Brak jeszcze PIT-11 za 2026 od drugiego płatnika.'),
      findsOneWidget,
    );
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('Urządzenie'));
    await t.pumpAndSettle();
    expect(find.text('ABCD-EFGH'), findsOneWidget);
    await expectWcagAaa(t);
    await t.tap(find.text('OK'));
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('Wyloguj'));
    await t.pumpAndSettle();
    expect(find.text('Zaloguj'), findsOneWidget);
    await t.tap(find.text('Zaloguj'));
    await t.pumpAndSettle();
    expect(k.calls.last, 'get c-/api/auth/login/options');
    expect(find.text('Start'), findsWidgets);
    await expectWcagAaa(t);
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
      find.textContaining('000,00 zł'),
      findsOneWidget,
    ); // 1 000 (no-break space)
    expect(find.text('/TI/N1/OKR/26M11/SFP/PIT4R/'), findsOneWidget);
    expect(find.text('PIT4R'), findsOneWidget);

    await t.tap(find.text('Kontrola'));
    await t.pumpAndSettle();
    // The tab shows what is left of leaving the provider (no heading, the done
    // step hidden), then the timeline; only what is wrong shows above (in
    // Polish), no intro, nothing opened.
    expect(find.text('ZUS 11/2026: 1000 zł → 1500 zł (+50%)'), findsOneWidget);
    expect(find.textContaining('2026-10: RÓŻNICA'), findsOneWidget);
    expect(find.text('Odejście od biura'), findsNothing);
    expect(find.text('3 czyste miesiące z rzędu'), findsNothing);
    await t.tap(find.text('Zrobione (1)'));
    await t.pumpAndSettle();
    expect(find.text('3 czyste miesiące z rzędu'), findsOneWidget);
    await t.tap(find.text('Ukryj'));
    await t.pumpAndSettle();
    expect(find.text('3 czyste miesiące z rzędu'), findsNothing);
    expect(find.text('E-mail do biura · do 5.01'), findsOneWidget);
    expect(find.text('Ryczałt w CEIDG · 1.01–22.02'), findsOneWidget);
    expect(find.text('Wypowiedzenie umowy · od 1.03'), findsOneWidget);
    expect(find.text('Wyślij dziś.'), findsNothing);
    // A row tapped shows its step open under the timeline.
    await t.tap(find.text('E-mail do biura · do 5.01'));
    await t.pumpAndSettle();
    expect(find.text('Wyślij dziś.'), findsOneWidget);
    await t.tap(find.text('PIT-36 za 2026 wysłany'));
    await t.pumpAndSettle();
    await t.tap(find.text('Zobacz PIT-36 (podgląd)'));
    await t.pumpAndSettle();
    expect(find.text('Zwrot z urzędu skarbowego'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.tap(find.text('Konto firmy zostaje po odejściu z biura'));
    await t.pumpAndSettle();
    await t.tap(find.text('Przenosiny'));
    await t.pumpAndSettle();
    expect(find.text('Kody PKD'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    expect(find.text('E-mail do biura · do 5.01'), findsOneWidget);
    // Pulled down, the list loads again.
    await t.fling(
      find.text('PIT-36 za 2026 wysłany'),
      const Offset(0, 400),
      1000,
    );
    await t.pumpAndSettle();
    expect(find.text('E-mail do biura · do 5.01'), findsOneWidget);

    // Opened again, or the app back on screen, Kontrola loads again: a
    // change on the server shows with no pull.
    final asked = planAsks;
    await t.tap(find.text('Start'));
    await t.pumpAndSettle();
    expect(planAsks, asked);
    await t.tap(find.text('Kontrola'));
    await t.pumpAndSettle();
    expect(planAsks, asked + 1);
    expect(find.text('E-mail do biura · do 5.01'), findsOneWidget);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pumpAndSettle();
    expect(planAsks, asked + 2);

    await t.tap(find.text('Start'));
    await t.pumpAndSettle();
    await t.tap(find.text('Statystyki'));
    await t.pumpAndSettle();
    expect(find.text('Dochód'), findsOneWidget);
    expect(find.text('Próg 32%'), findsOneWidget);
    await t.tap(find.text('Miesiące'));
    await t.pumpAndSettle();
    expect(find.text('2026-11'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.tap(find.text('Przychody (4)'));
    await t.pumpAndSettle();
    expect(appPage('Przychody'), findsOneWidget);
    expect(find.text('EXAMPLE CLIENT LTD'), findsNWidgets(4));
    expect(find.text('LISTOPAD 2026'), findsOneWidget);
    for (final (n, m) in [
      ('1/11/2026', 'nieopłacona, termin 2026-12-14'),
      ('2/11/2026', 'nieopłacona'),
      ('3/11/2026', 'opłacona 2026-12-01'),
      ('4/11/2026', 'opłacona'),
    ]) {
      await t.tap(find.textContaining(n));
      await t.pumpAndSettle();
      expect(find.text('2026-11-30 · GB · ✗ KSeF · $m'), findsOneWidget);
      await t.tapAt(const Offset(10, 10));
      await t.pumpAndSettle();
    }
    await t.binding.handlePopRoute();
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
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.tap(find.text('Kategorie'));
    await t.pumpAndSettle();
    expect(find.text('Usługi księgowe'), findsOneWidget);
    expect(find.text('brak'), findsOneWidget);
    expect(find.byType(LinearProgressIndicator), findsNWidgets(2));
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.tap(find.text('Porównanie'));
    await t.pumpAndSettle();
    expect(find.text('Ryczałt (12%)'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.tap(find.text('Dokumenty'));
    await t.pumpAndSettle();
    expect(find.text('Pusto'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Poprzedni'));
    await t.pumpAndSettle();
    await t.tap(find.text('Koszty (0)'));
    await t.pumpAndSettle();
    expect(find.text('0 faktur'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.tap(find.text('Kategorie'));
    await t.pumpAndSettle();
    expect(find.text('0 kosztów'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Następny'));
    await t.pumpAndSettle();
    expect(s.books, ['', '', '2025', '2026']); // Start's, then Statystyki
    await t.binding.handlePopRoute();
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
    expect(find.textContaining('Wyłączony'), findsOneWidget);
    expect((s.posts['/api/ask']! as Map)['history'], hasLength(1));
    await expectWcagAaa(t);
  });

  testWidgets('a new device adds its passkey with the code', (t) async {
    final s = FakeServer()..passkeys = 1;
    await t.pumpWidget(app(s, FakePasskeys()));
    await t.pumpAndSettle();
    expect(find.text('Utwórz'), findsNothing);
    // Too short to be a code: it says so, and spends no try on the server.
    await t.enterText(find.byType(TextField), '2137');
    await t.tap(find.text('Dodaj'));
    await t.pumpAndSettle();
    expect(find.text('Niepełny'), findsOneWidget);
    expect(s.posts, isNot(contains('/api/auth/register/options')));
    await t.enterText(find.byType(TextField), 'abcd-efgh');
    await t.pump();
    await t.tap(find.text('Dodaj'));
    await t.pumpAndSettle();
    expect(s.posts['/api/auth/register/options'], {'code': 'abcd-efgh'});
    expect(find.text('Faktura'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('no passkey here yet: no dead key, the way to add one', (
    t,
  ) async {
    Future<void> open(String host) => t.pumpWidget(
      MaterialApp(
        theme: buildDarkTheme(),
        home: SignInScreen(
          status: AuthStatus(
            signedIn: false,
            passkeys: 0,
            canAddFirst: false,
            host: host,
          ),
          api: Api(
            Uri.parse('http://localhost:8787'),
            client: FakeServer().client,
          ),
          passkeys: FakePasskeys(),
          onDone: () {},
        ),
      ),
    );
    await open('localhost');
    await t.pumpAndSettle();
    expect(find.text('Zaloguj'), findsNothing);
    expect(find.text('Telefon'), findsOneWidget);
    expect(find.byIcon(Icons.add_to_home_screen), findsOneWidget);
    final add = find.widgetWithText(OutlinedButton, 'Dodaj');
    expect(t.widget<OutlinedButton>(add).enabled, isTrue);
    await expectWcagAaa(t);
    // Away from the PC, any device that is signed in can give the code.
    await open('books.example.test');
    await t.pumpAndSettle();
    expect(find.text('Telefon'), findsNothing);
    expect(find.text('Zalogowane'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('a lost session sends you back to sign in', (t) async {
    final s = FakeServer()
      ..passkeys = 1
      ..signedIn = true
      ..expireOnDue = true;
    await t.pumpWidget(app(s, FakePasskeys()));
    await t.pumpAndSettle();
    expect(find.text('Zaloguj'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('no passkeys on this build: say so', (t) async {
    await t.pumpWidget(app(FakeServer(), platformPasskeys()));
    await t.pumpAndSettle();
    expect(find.textContaining('Nieobsługiwane'), findsOneWidget);
    await expectWcagAaa(t);
  });
}
