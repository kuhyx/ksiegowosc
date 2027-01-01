// Kontrola (CheckScreen, GET /api/plan): no warnings, the timeline, and a
// list loaded again.
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart' hide fail;
import 'package:ksiegowosc_app/ui/check_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_api.dart';
import 'pages.dart';

void main() {
  testWidgets('Kontrola: no warnings, pulled to reload, signed out', (t) async {
    var out = 0;
    var asks = 0;
    final api = fakeApi((req) async {
      expect(req.url.path, '/api/plan');
      return ++asks < 3
          ? ok({
              'title': 'Kontrola',
              'intro': 'Nie widać.',
              'steps': [
                {'title': 'Krok', 'state': 'todo'},
              ],
              'warnings': <String>[],
              'source': 'Też nie.',
            })
          : fail(401);
    });
    await show(t, CheckScreen(api: api, onSignedOut: () => out++));
    // No intro, no source, no warning; nothing done, nothing timed: no
    // button for the done ones, no timeline.
    expect(find.text('Nie widać.'), findsNothing);
    expect(find.text('Też nie.'), findsNothing);
    expect(find.byIcon(Icons.warning_amber), findsNothing);
    expect(find.textContaining('Zrobione'), findsNothing);
    expect(find.textContaining('Dotknij'), findsNothing);
    await t.fling(find.text('Krok'), const Offset(0, 400), 1000);
    await t.pumpAndSettle();
    expect(asks, 2);
    expect(find.text('Krok'), findsOneWidget);
    await t.fling(find.text('Krok'), const Offset(0, 400), 1000);
    await t.pumpAndSettle();
    expect(out, 1);
    await expectWcagAaa(t);
  });

  testWidgets('Kontrola: no bar; a back button only where the system has '
      'none', (t) async {
    final page = CheckScreen(
      api: fakeApi((_) async => fail(500)),
      onSignedOut: () {},
    );
    await show(t, page);
    expect(find.byType(AppBar), findsNothing);
    expect(find.byType(BackButton), findsNothing);
    // In an embedding app the app is a route over the choice of the side.
    t
        .state<NavigatorState>(find.byType(Navigator))
        .push(MaterialPageRoute<void>(builder: (_) => page));
    await t.pumpAndSettle();
    expect(appPage('Kontrola'), findsOne);
    expect(find.byType(AppBar), findsNothing);
    await t.tap(find.byType(BackButton));
    await t.pumpAndSettle();
    expect(find.byType(BackButton), findsNothing);
    await expectWcagAaa(t);
  }, variant: TargetPlatformVariant.only(TargetPlatform.linux));

  testWidgets('Kontrola: the timeline, from today to the last day', (t) async {
    final api = fakeApi(
      (req) async => ok({
        'title': 'Kontrola',
        'steps': [
          {'title': 'Zrobiony', 'state': 'done'},
          {'title': 'Bez końca', 'state': 'todo', 'when': 'teraz'},
          {
            'title': 'Zaczęty',
            'state': 'todo',
            'from': '2026-12-01',
            'due': '2026-12-20',
            'when': 'do 20.12',
          },
          {
            'title': 'Spóźniony',
            'state': 'todo',
            'due': '2026-12-01',
            'when': 'do 1.12',
            'lines': ['Już po terminie.'],
          },
          {
            'title': 'Bardzo długa nazwa kroku na samym końcu osi czasu',
            'state': 'todo',
            'from': '2027-03-30',
            'due': '2027-03-31',
            'when': '30.03–31.03',
          },
        ],
        'warnings': <String>[],
      }),
    );
    await show(
      t,
      CheckScreen(
        api: api,
        onSignedOut: () {},
        today: () => DateTime(2026, 12, 13, 22),
      ),
    );
    // The months from this one to the last day's, the year where it starts
    // and in January; the line of today.
    expect(find.text('gru 2026'), findsOneWidget);
    expect(find.text('sty 2027'), findsOneWidget);
    expect(find.text('lut'), findsOneWidget);
    expect(find.text('mar'), findsOneWidget);
    expect(find.text('kwi'), findsNothing);
    expect(find.text('dziś 13.12'), findsOneWidget);
    expect(find.text('Zrobione (1)'), findsOneWidget);
    // The long name near the right edge stays on the screen.
    final r = t.getRect(
      find.text(
        'Bardzo długa nazwa kroku na samym końcu osi czasu · 30.03–31.03',
      ),
    );
    expect(r.right, lessThanOrEqualTo(800));
    expect(find.text('Dotknij'), findsOneWidget);
    await t.tap(find.text('Spóźniony · do 1.12'));
    await t.pumpAndSettle();
    expect(find.text('Już po terminie.'), findsOneWidget);
    expect(find.text('Dotknij'), findsNothing);
    await t.tap(find.text('Spóźniony · do 1.12'));
    await t.pumpAndSettle();
    expect(find.text('Już po terminie.'), findsNothing);
    expect(find.text('Dotknij'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('Kontrola loaded again: the open step stays, or goes', (t) async {
    var asks = 0;
    final api = fakeApi((req) async {
      asks++;
      return ok({
        'title': 'Kontrola',
        'steps': [
          if (asks < 3)
            {
              'title': 'Odnowienie',
              'state': 'todo',
              'due': '2027-01-07',
              'when': 'do 7.01',
              'lines': ['Stary wiersz.'],
            },
          {
            'title': 'Spis',
            'state': 'todo',
            'due': '2027-01-05',
            'when': 'do 5.01',
          },
        ],
        'warnings': <String>[],
      });
    });
    var reload = 0;
    late StateSetter set;
    await show(
      t,
      StatefulBuilder(
        builder: (context, s) {
          set = s;
          return CheckScreen(
            api: api,
            onSignedOut: () {},
            today: () => DateTime(2026, 12, 13),
            reload: reload,
          );
        },
      ),
    );
    await t.tap(find.text('Odnowienie · do 7.01'));
    await t.pumpAndSettle();
    expect(find.text('Stary wiersz.'), findsOneWidget);
    // The same number: nothing asked.
    set(() {});
    await t.pumpAndSettle();
    expect(asks, 1);
    // Loaded again with the step still there: still open.
    set(() => reload++);
    await t.pumpAndSettle();
    expect(asks, 2);
    expect(find.text('Stary wiersz.'), findsOneWidget);
    // The server dropped it: gone, and nothing else opens in its place.
    set(() => reload++);
    await t.pumpAndSettle();
    expect(asks, 3);
    expect(find.text('Odnowienie · do 7.01'), findsNothing);
    expect(find.text('Stary wiersz.'), findsNothing);
    expect(find.text('Dotknij'), findsOneWidget);
    await expectWcagAaa(t);
  });
}
