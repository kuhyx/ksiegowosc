import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart' hide fail;
import 'package:ksiegowosc_app/savings.dart';
import 'package:ksiegowosc_app/ui/savings_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_api.dart';

// Made-up numbers only: no real payee, order or sum.
Map<String, Object?> month(String m, List<num> parts) => {
  'month': m,
  'total': parts.fold<num>(0, (a, b) => a + b),
  'parts': [
    for (final (i, p) in parts.indexed)
      {'label': i == parts.length - 1 ? 'Pozostałe' : 'Grupa $i', 'zl': p},
  ],
};

final full = <String, Object?>{
  'today': '2026-12-18',
  'bank': {
    'from': '2026-01-02',
    'to': '2026-12-17',
    'months': 12,
    'accounts': 2,
    'totals': {
      'spent': 36000,
      'income': 50000,
      'saved': 2000,
      'tax': 9000,
      'own': 100,
      'fromPeople': 50,
    },
    'monthly': [
      month('2026-11', [1000, 500, 0, 250.5]),
      month('2026-12', [1200, 0, 300, 100]),
    ],
    'groups': [
      {
        'label': 'Mieszkanie',
        'month': 1500,
        'year': 18000,
        'share': 50,
        'n': 12,
      },
      {'label': 'Media', 'month': 200, 'year': 2400, 'share': 7, 'n': 24},
    ],
    'payees': [
      {'payee': 'BANK TEST', 'label': 'Mieszkanie', 'year': 18000, 'n': 12},
    ],
    'repeats': [
      {
        'payee': 'TELEFON TEST',
        'label': 'Telefon',
        'month': 60,
        'year': 720,
        'months': 12,
        'last': '2026-12-01',
        'stopped': false,
        'rise': 10,
      },
      {
        'payee': 'KINO TEST',
        'label': 'Rozrywka',
        'month': 30,
        'year': 360,
        'months': 5,
        'last': '2026-06-01',
        'stopped': true,
        'rise': null,
      },
      {
        'payee': 'PRĄD TEST',
        'label': 'Media',
        'month': 150,
        'year': 1800,
        'months': 12,
        'last': '2026-12-05',
        'stopped': false,
        'rise': null,
      },
    ],
    'ideas': [
      {'text': 'Mały pomysł', 'year': 100},
      {'text': 'Bez kwoty', 'year': null},
    ],
  },
  'caps': [
    {'words': 'sklep', 'limit': 300, 'spent': 350, 'n': 9, 'pace': 500},
    {'words': 'kawa', 'limit': 100, 'spent': 40, 'n': 3, 'pace': 120},
    {'words': 'kino', 'limit': 100, 'spent': 10, 'n': 1, 'pace': 20},
    {'words': 'nic', 'limit': 0, 'spent': 0, 'n': 0, 'pace': 0},
  ],
  'wait': {
    'items': [
      {'what': 'kurtka', 'zl': 199, 'since': '2026-12-17', 'ready': true},
      {'what': 'kubek', 'zl': null, 'since': '2026-12-18', 'ready': false},
    ],
    'dropped': 2,
    'saved': 150,
  },
  'allegro': {
    'orders': 4,
    'total': 2200,
    'from': '2024-06-16',
    'to': '2026-12-03',
    'last12': 200,
    'years': [
      {'year': '2024', 'total': 1999, 'n': 1},
      {'year': '2026', 'total': 201, 'n': 3},
    ],
    'months': [
      {'month': '2026-11', 'total': 102},
      {'month': '2026-12', 'total': 55},
    ],
    'groups': [
      {'group': 'Klawiatury', 'total': 109, 'last12': 109, 'n': 8},
    ],
    'repeats': [
      {
        'name': 'Klawiatura Testowa K100',
        'times': 2,
        'qty': 8,
        'total': 109,
        'min': 11,
        'avg': 13.6,
        'max': 18,
        'last': '2026-12-03',
      },
      {
        'name': 'Żel Test',
        'times': 2,
        'qty': 8,
        'total': 98,
        'min': 12,
        'avg': 12,
        'max': 12,
        'last': '2026-11-20',
      },
    ],
    'biggest': [
      {'date': '2024-06-16', 'title': 'Laptop Testowy', 'total': 1999},
    ],
    'tips': [
      {'text': 'Kup 10 sztuk naraz', 'year': 500},
    ],
  },
  'notes': [
    {
      'title': 'Biuro',
      'text': 'Księgi przejmie aplikacja.',
      'save': '5 000 zł/rok',
    },
    {'title': 'Kredyt', 'text': 'Nie nadpłacać.'},
  ],
};

const empty = <String, Object?>{
  'today': '2026-12-18',
  'bank': null,
  'caps': <Object?>[],
  'wait': {'items': <Object?>[], 'dropped': 0, 'saved': 0},
  'allegro': null,
  'notes': <Object?>[],
};

void main() {
  test('Savings.fromJson: grosze from złoty, the ideas biggest first, '
      'nothing missing breaks it', () {
    final s = Savings.fromJson(full);
    expect(s.bank!.perMonth, 300000);
    expect(s.bank!.monthly.first.parts.last.grosze, 25050);
    expect(s.bank!.repeats.first.rise, 1000);
    expect(s.allegro!.repeats.first.avg, 1360);
    expect(
      [for (final i in s.ideas) i.text],
      ['Kup 10 sztuk naraz', 'Mały pomysł', 'Bez kwoty'],
    );
    expect(
      [s.wait.first.grosze, s.wait.last.grosze, s.waitSaved],
      [19900, null, 15000],
    );
    expect(s.notes.last.save, isNull);
    final bare = Savings.fromJson(const {});
    expect(
      [bare.today, bare.bank, bare.allegro, bare.caps, bare.dropped],
      ['', null, null, isEmpty, 0],
    );
    final noMonths = BankSpend.fromJson(const {
      'totals': {'spent': 10},
    });
    expect(noMonths.perMonth, 1000);
    expect(BankSpend.fromJson(const {}).spent, 0);
  });

  test('zl: whole złoty with spaces, rounded', () {
    expect(
      [zl(123456), zl(-123456), zl(49), zl(-49), zl(0)],
      ['1 235 zł', '-1 235 zł', '0 zł', '0 zł', '0 zł'],
    );
  });

  testWidgets('Oszczędzanie: the sums, notes, ideas, limits, wait list, '
      'charts and tables; refresh asks again', (t) async {
    t.view.physicalSize = const Size(1200, 8000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    var asked = 0;
    final api = fakeApi((req) async {
      asked++;
      return ok(full);
    });
    await show(t, SavingsScreen(api: api, onSignedOut: () {}));
    for (final s in [
      'Wydajesz miesięcznie',
      'Allegro, 12 mies.',
      'Co już wiesz',
      '5 000 zł/rok',
      'Gdzie można taniej',
      '~500 zł/rok',
      'sklep: 350 zł z 300 zł, w tym tempie 500 zł',
      'kawa: 40 zł z 100 zł, w tym tempie 120 zł',
      'kino: 10 zł z 100 zł',
      'kurtka, 199 zł',
      'Minęła doba: kupić czy odpuścić?',
      'Od 2026-12-18',
      'Odpuszczone: 2, zaoszczędzone 150 zł.',
      'Wydatki w miesiącach',
      'Pozostałe',
      'Na co idą pieniądze',
      'Komu płacisz najwięcej',
      'podrożało o 10 zł',
      'ustało (2026-06-01)',
      '12 mies.',
      '11 zł–18 zł',
      '12 zł',
      'Laptop Testowy',
      'Nowe zakupy z Allegro',
    ]) {
      expect(find.text(s), findsWidgets, reason: s);
    }
    await t.tap(find.byTooltip('Odśwież'));
    await t.pumpAndSettle();
    expect(asked, 2);
  });

  testWidgets('Oszczędzanie with nothing yet: says so, and the paste box '
      'adds the page; an error says why; a 401 signs out', (t) async {
    t.view.physicalSize = const Size(1200, 3000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final sent = <String>[];
    var answer = 200;
    var out = 0;
    final api = fakeApi((req) async {
      if (req.method == 'GET') return ok(empty);
      sent.add((jsonDecode(req.body) as Map)['text'] as String);
      if (answer != 200) return fail(answer);
      return ok({'found': 4, 'added': 3, 'orders': 9});
    });
    await show(t, SavingsScreen(api: api, onSignedOut: () => out++));
    expect(find.text('Jeszcze nic'), findsOneWidget);
    expect(find.text('Dodaj zakupy z Allegro'), findsOneWidget);
    final launched = <Object?>[];
    const channel = MethodChannel('plugins.flutter.io/url_launcher');
    final m = t.binding.defaultBinaryMessenger
      ..setMockMethodCallHandler(channel, (call) async {
        launched.add((call.arguments as Map)['url']);
        return true;
      });
    addTearDown(() => m.setMockMethodCallHandler(channel, null));
    await t.tap(find.text('Otwórz Allegro'));
    await t.pump();
    expect(launched, ['https://allegro.pl/moje-allegro/zakupy/kupione']);
    final add = find.widgetWithText(FilledButton, 'Dodaj zamówienia');
    expect(t.widget<FilledButton>(add).onPressed, isNull);
    await t.enterText(find.byType(TextField), 'strona');
    await t.pump();
    await t.tap(add);
    await t.pumpAndSettle();
    expect(sent, ['strona']);
    expect(
      find.text('Na stronie 4 zamówień, nowych 3; zapisanych razem 9.'),
      findsOneWidget,
    );
    answer = 400;
    await t.enterText(find.byType(TextField), 'nic');
    await t.pump();
    await t.tap(add);
    await t.pumpAndSettle();
    expect(find.text('Nie udało się: x400'), findsOneWidget);
    answer = 401;
    await t.tap(add);
    await t.pumpAndSettle();
    expect(out, 1);
  });
}
