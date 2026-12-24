// The bank link on Start: the model's Polish lines, the channel to the
// browser, and the line and sheet against the fake server.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/bank_link.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';

BankLink link(Map<String, Object?> j) => BankLink.fromJson({
  'bank': 'ExampleBank',
  'linked': false,
  'until': null,
  'daysLeft': null,
  'ready': true,
  ...j,
});

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  const channel = MethodChannel('ksiegowosc/open');
  final opened = <String>[];
  Object? answer = true;
  setUp(() {
    opened.clear();
    answer = true;
    messenger.setMockMethodCallHandler(channel, (call) async {
      opened.add((call.arguments as Map)['url'] as String);
      if (answer is Exception) throw answer! as Exception;
      return answer;
    });
  });
  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

  test(
    'the line: never linked, ended, ending; shown only when it needs you',
    () {
      expect(link({}).line, 'Bank ExampleBank: nie połączony');
      expect(
        link({'until': '2026-12-01'}).line,
        'Bank ExampleBank: połączenie wygasło 2026-12-01',
      );
      final one = link({'linked': true, 'daysLeft': 1, 'until': '2026-12-11'});
      expect(one.line, 'Bank ExampleBank: połączenie wygasa za 1 dzień');
      expect(link({'linked': true, 'daysLeft': 9}).line, endsWith('za 9 dni'));
      expect(one.needsYou, isTrue);
      expect(link({'linked': true, 'daysLeft': 15}).needsYou, isFalse);
      expect(link({'linked': true}).needsYou, isTrue);
      expect(link({'bank': null}).needsYou, isFalse);
      expect(link({}).needsYou, isTrue);
    },
  );

  test('the hint: some banks ask for a code, some for a yes in their app; '
      'first time on the PC', () {
    expect(link({}).how, contains('Niektóre banki proszą tam o kod'));
    expect(link({'bank': 'mBank'}).how, contains('potwierdź w jego aplikacji'));
    expect(
      link({'ready': false}).how,
      contains('ksiegowosc bank link ExampleBank'),
    );
  });

  test(
    'openInBrowser: the channel says; no channel or a refusal is false',
    () async {
      expect(await openInBrowser('https://a.example'), isTrue);
      expect(opened, ['https://a.example']);
      answer = null;
      expect(await openInBrowser('https://a.example'), isFalse);
      answer = PlatformException(code: 'bad_url');
      expect(await openInBrowser('https://a.example'), isFalse);
      messenger.setMockMethodCallHandler(channel, null);
      expect(await openInBrowser('https://a.example'), isFalse);
    },
  );

  Future<FakeServer> start(WidgetTester t, String mode, [int st = 200]) async {
    t.view.physicalSize = const Size(1080, 2400); // the phone size of fit_test
    t.view.devicePixelRatio = 2.625;
    addTearDown(t.view.reset);
    final s = FakeServer()
      ..passkeys = 1
      ..signedIn = true
      ..bankMode = mode
      ..bankLinkStatus = st;
    await t.pumpWidget(app(s, FakePasskeys()));
    await t.pumpAndSettle();
    return s;
  }

  testWidgets('Start: an ended link shows; Połącz opens the bank page', (
    t,
  ) async {
    final s = await start(t, 'ended');
    expect(
      find.text('Bank ExampleBank: połączenie wygasło 2026-12-01'),
      findsOneWidget,
    );
    await t.tap(find.text('Połącz'));
    await t.pumpAndSettle();
    expect(
      find.textContaining('Niektóre banki proszą tam o kod'),
      findsOneWidget,
    );
    await t.tap(find.text('Otwórz stronę banku'));
    await t.pumpAndSettle();
    expect(opened, ['https://bank.example/login']);
    expect(s.posts['/api/bank/link'], <String, Object?>{});
    expect(
      find.text('Strona banku otwarta. Po zalogowaniu wróć tutaj.'),
      findsOneWidget,
    );
    answer = false;
    await t.tap(find.text('Otwórz stronę banku'));
    await t.pumpAndSettle();
    expect(
      find.text('Otwórz ten adres w przeglądarce: https://bank.example/login'),
      findsOneWidget,
    );
  });

  testWidgets('Start: the server refuses the start', (t) async {
    await start(t, 'ended', 409);
    await t.tap(find.text('Połącz'));
    await t.pumpAndSettle();
    await t.tap(find.text('Otwórz stronę banku'));
    await t.pumpAndSettle();
    expect(find.text('Nie udało się zacząć (błąd 409).'), findsOneWidget);
  });

  testWidgets('Start: a bank never linked on the PC: the hint, no key', (
    t,
  ) async {
    await start(t, 'new');
    await t.tap(find.text('Połącz'));
    await t.pumpAndSettle();
    expect(find.textContaining('raz na komputerze'), findsOneWidget);
    expect(find.text('Otwórz stronę banku'), findsNothing);
  });

  testWidgets('Start: a link with time left, or a failure, shows no line', (
    t,
  ) async {
    for (final mode in ['fine', 'fail']) {
      await start(t, mode);
      expect(find.text('Połącz'), findsNothing, reason: mode);
      await t.pumpWidget(const SizedBox());
    }
  });

  testWidgets('the sheet closed before the answer says nothing', (t) async {
    await start(t, 'ended');
    await t.tap(find.text('Połącz'));
    await t.pumpAndSettle();
    await t.tap(find.text('Otwórz stronę banku'));
    Navigator.of(t.element(find.text('Otwórz stronę banku'))).pop();
    await t.pumpAndSettle();
    expect(find.textContaining('Strona banku otwarta'), findsNothing);
  });
}
