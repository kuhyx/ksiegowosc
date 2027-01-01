// The owner's Tasks app opens the very thing it lists (HomeScreen.todo): a
// tax day's steps, or a step's card in Kontrola.
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart' hide fail;
import 'package:http/http.dart' as http;
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/phone_calendar.dart';
import 'package:ksiegowosc_app/steps.dart';
import 'package:ksiegowosc_app/ui/home_screen.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_api.dart';
import 'pages.dart';

const Map<String, Object> _due = {
  'today': '2026-12-28',
  'rows': [
    {
      'date': '2027-01-20',
      'kind': 'ZUS',
      'period': '2026-12',
      'what': 'pay',
      'check': '',
    },
    {'date': '2027-02-22', 'kind': 'tax-form', 'what': 'x', 'check': ''},
  ],
};

final Map<String, Object> _plan = {
  'title': 'Kontrola',
  'steps': [
    // Enough before it that its card is under the edge of the screen.
    for (var i = 1; i < 30; i++)
      {'title': 'Krok $i', 'state': 'todo', 'when': 'teraz'},
    {
      'title': 'PIT-36 za 2026',
      'state': 'todo',
      'due': '2027-04-30',
      'when': 'do 30.04',
      'lines': ['Wyślij PIT-36.'],
    },
  ],
  'warnings': <String>[],
};

void main() {
  /// The server's answers; everything else fails, which the tabs put up with.
  Future<http.Response> answer(http.Request req) async =>
      switch (req.url.path) {
        '/api/due' => ok(_due),
        '/api/plan' => ok(_plan),
        '/api/due/steps' => ok({
          'title': 'Kroki',
          'intro': 'Dla ${req.url.queryParameters['kind']}.',
          'steps': <Object>[],
          'warnings': <String>[],
        }),
        _ => fail(500),
      };

  Future<ValueNotifier<String?>> open(
    WidgetTester t,
    String? key, {
    Future<http.Response> Function(http.Request)? server,
  }) async {
    final todo = ValueNotifier<String?>(key);
    addTearDown(todo.dispose);
    await show(
      t,
      HomeScreen(
        api: fakeApi(server ?? answer),
        onSignedOut: () {},
        todo: todo,
      ),
    );
    return todo;
  }

  int tab(WidgetTester t) => t.widget<HomeTabs>(find.byType(HomeTabs)).tab;

  testWidgets("a tax day's steps, over the list of days", (t) async {
    // The key is the one the calendar has.
    final key = calendarEvents(DueList.fromJson(_due), null).keys.last;
    final todo = await open(t, key);
    expect(find.text('Dla tax-form.'), findsOne);
    expect(todo.value, isNull);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    expect(appPage('Terminy'), findsOne);
    expect(tab(t), 1);
    // Only once: the list loads again after the steps.
    expect(find.byType(StepsScreen), findsNothing);
    await expectWcagAaa(t);
  });

  testWidgets("a step's card in Kontrola, on the screen", (t) async {
    final key = calendarEvents(
      const DueList(today: '', rows: []),
      Steps.fromJson(_plan),
    ).keys.single;
    final todo = await open(t, key);
    expect(tab(t), 3);
    expect(todo.value, isNull);
    expect(find.text('Wyślij PIT-36.').hitTestable(), findsOne);
    await expectWcagAaa(t);
  });

  testWidgets('what is gone leaves you on its list', (t) async {
    final day = await open(t, 'due ZUS 2026-11');
    expect((tab(t), day.value), (1, null));
    expect(find.byType(StepsScreen), findsNothing);
    await t.pumpWidget(const SizedBox());
    final step = await open(t, 'step Zrobiony');
    expect((tab(t), step.value), (3, null));
    expect(find.text('Dotknij'), findsOne);
    await expectWcagAaa(t);
  });

  testWidgets('nothing asked for opens Start', (t) async {
    await open(t, null);
    expect(tab(t), 0);
    await expectWcagAaa(t);
  });

  testWidgets('with no list yet the key waits', (t) async {
    final day = await open(
      t,
      'due ZUS 2026-12',
      server: (_) async => fail(500),
    );
    expect((tab(t), day.value), (1, 'due ZUS 2026-12'));
    await t.pumpWidget(const SizedBox());
    final step = await open(t, 'step Spis', server: (_) async => fail(500));
    expect((tab(t), step.value), (3, 'step Spis'));
    await expectWcagAaa(t);
  });
}
