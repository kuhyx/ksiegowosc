// What the owner's calendar app gets: the events from the copy of the books,
// with both of Android's channels answered by a fake.
import 'dart:convert';

import 'package:calendar_handoff/calendar_handoff.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/phone_calendar.dart';
import 'package:ksiegowosc_app/steps.dart';

const old = MethodChannel('ksiegowosc/calendar');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() {
    messenger
      ..setMockMethodCallHandler(calendarHandoffChannel, null)
      ..setMockMethodCallHandler(old, null);
  });

  final due = DueList.fromJson({
    'today': '2026-12-20',
    'rows': [
      {
        'date': '2027-01-20',
        'kind': 'ZUS',
        'period': '12/2026',
        'what': 'Składki',
        'amount': 123456,
        'pay': 123456,
      },
      // 0 zł: still to send, nothing to pay.
      {
        'date': '2027-01-25',
        'kind': 'JPK_V7M',
        'period': '2026-12',
        'what': 'send JPK_V7M for 2026-12 (no VAT to pay)',
        'amount': 0,
        'pay': 0,
      },
      {'date': '2027-02-20', 'kind': 'tax-form', 'what': 'w'},
      {
        'date': '2026-12-01',
        'kind': 'VAT',
        'what': 'w',
        'provider': {'amount': 1, 'status': 'paid', 'done': true},
      },
    ],
  });
  Map<String, Object?> step(
    String title, {
    String state = 'todo',
    String? from,
    String? due,
    String? when = 'x',
    int? minutes,
  }) => {
    'title': title,
    'minutes': minutes,
    'state': state,
    'from': from,
    'due': due,
    'when': when,
    'lines': ['Linia'],
  };
  final plan = Steps.fromJson({
    'title': 'Kontrola',
    'steps': [
      step('Spis z natury', from: '2026-12-31', due: '2027-01-05', minutes: 10),
      step('Konto firmowe', from: '2027-01-01'),
      step('Tylko termin', due: '2027-02-01'),
      step('Odwrotnie', from: '2027-03-05', due: '2027-03-01'),
      step('Zrobione', state: 'done', from: '2027-01-01'),
      step('Bez dni', when: null),
      step('Teraz', when: 'teraz'),
    ],
  });

  test('a JPK whose file has not come says that it waits, not "Wyślij"', () {
    final event = calendarEvents(
      DueList.fromJson({
        'today': '2026-12-20',
        'rows': [
          {
            'date': '2026-12-28',
            'kind': 'JPK_V7M',
            'period': '2026-11',
            'what': 'send JPK_V7M for 2026-11 (no VAT to pay)',
            'amount': 0,
            'pay': 0,
            'waits': 'plik JPK z biura',
          },
        ],
      }),
      null,
    ).values.single;
    expect(event.title, 'Termin: JPK_V7M 2026-11');
    // universal-todo-lock skips a task with a line that starts like this.
    expect(event.description, startsWith('Czeka na plik JPK z biura.'));
    expect(event.description, contains('2026-12-28'));
    expect(event.description, isNot(contains('Wyślij')));
    expect(event.description, isNot(contains('Zajmie')));
  });

  test('a tax day says from when it can be done', () {
    String text(String kind, String date, [String? period]) => calendarEvents(
      DueList(
        today: '2026-12-28',
        rows: [
          DueRow(date: date, kind: kind, what: 'x', check: '', period: period),
        ],
      ),
      null,
    ).values.single.description;
    expect(
      text('JPK_V7M', '2027-01-25', '2026-12'),
      startsWith('x\nZajmie 10 min.\nOd 1.01.2027. Termin: 2027-01-25. Plik'),
    );
    expect(
      text('ZUS-forms', '2027-03-08', '2027-03'),
      contains('Od 1.03.2027'),
    );
    expect(text('tax-form', '2027-02-22'), contains('Od 1.01.2027. '));
    for (final kind in ['PIT-11', 'PIT-28', 'PIT-36', 'PIT-36L']) {
      expect(text(kind, '2027-04-30'), contains('Od 15.02.2027. '));
    }
    expect(text('ZUS-health-year', '2027-05-20'), contains('Od 1.05.2027. '));
    expect(
      text('inne', '2027-05-20'),
      startsWith('x\nZajmie 15 min.\nTermin: '),
    );
  });

  test('no step of an event takes more than 15 minutes', () {
    CalendarEvent event(String kind) => calendarEvents(
      DueList.fromJson({
        'today': '2026-12-20',
        'rows': [
          {'date': '2027-04-30', 'kind': kind, 'what': 'x'},
        ],
      }),
      null,
    ).values.single;
    final long = RegExp(r'^Zajmie (\d+) min\.$', multiLine: true);
    for (final kind in [
      ...['ZUS', 'VAT', 'PIT-5', 'PIT-5L', 'JPK_V7M', 'PIT-11', 'tax-form'],
      ...[
        'PIT-28',
        'PIT-36',
        'PIT-36L',
        'ZUS-health-year',
        'ZUS-forms',
        'inne',
      ],
    ]) {
      final e = event(kind);
      final all = int.parse(long.firstMatch(e.description)![1]!);
      if (e.steps.isEmpty) {
        expect(all, lessThanOrEqualTo(15), reason: kind);
      } else {
        expect(
          e.steps.map((s) => s.minutes),
          everyElement(inInclusiveRange(1, 15)),
        );
        expect(e.steps.fold(0, (n, s) => n + s.minutes), all, reason: kind);
      }
    }
    expect(event('PIT-36').steps.map((s) => s.title), [
      'Początek i przychody, zapisz zmiany',
      'Zaliczki i odliczenia, zapisz zmiany',
      'Sprawdź i wyślij',
    ]);
  });

  test('an event for each unpaid day and each step with days', () {
    final events = calendarEvents(due, plan);
    expect(events.keys, [
      'due ZUS 12/2026',
      'due JPK_V7M 2026-12',
      'due tax-form 2027-02-20',
      'step Spis z natury',
      'step Konto firmowe',
      'step Tylko termin',
      'step Odwrotnie',
    ]);
    final zus = events['due ZUS 12/2026']!;
    expect(zus.title, 'Zapłać: ZUS 12/2026 1\u00a0234,56 zł');
    expect(
      zus.description,
      'Składki\nZajmie 5 min.\nTermin: 2027-01-20. Plik, strona i przelew: '
      'Aplikacja > Terminy, dotknij tej pozycji.',
    );
    final jpk = events['due JPK_V7M 2026-12']!;
    expect(jpk.title, 'Wyślij: JPK_V7M 2026-12');
    expect(
      jpk.description,
      startsWith(
        'Wyślij JPK_V7M za 2026-12 (bez podatku do zapłaty)\n'
        'Zajmie 10 min.\n',
      ),
    );
    expect(
      events['due tax-form 2027-02-20']!.title,
      'Termin: Forma opodatkowania',
    );
    expect(
      events['step Spis z natury']!.description,
      'x\nZajmie 10 min.\nLinia\nAplikacja > Kontrola.',
    );
    // An older server gives no time: none is made up.
    expect(
      events['step Konto firmowe']!.description,
      'x\nLinia\nAplikacja > Kontrola.',
    );
    // One whole day each. A step: the first you can act on, not 31.12-5.01;
    // from, no due day: that one; due day only: that day; due before from: the
    // first day.
    expect(events.values.every((e) => e.allDay), isTrue);
    expect(
      [for (final e in events.values) (e.start, e.end)],
      [
        (DateTime(2027, 1, 20), DateTime(2027, 1, 21)),
        (DateTime(2027, 1, 25), DateTime(2027, 1, 26)),
        (DateTime(2027, 2, 20), DateTime(2027, 2, 21)),
        (DateTime(2026, 12, 31), DateTime(2027)),
        (DateTime(2027), DateTime(2027, 1, 2)),
        (DateTime(2027, 2), DateTime(2027, 2, 2)),
        (DateTime(2027, 3, 5), DateTime(2027, 3, 6)),
      ],
    );
    expect(calendarEvents(due, null), hasLength(3));
  });

  test('a duty with a step of its own is there once, as the step', () {
    final rows = DueList.fromJson({
      'today': '2027-01-31',
      'rows': [
        {'date': '2027-02-22', 'kind': 'tax-form', 'what': 'w'},
        {'date': '2027-03-01', 'kind': 'PIT-11', 'what': 'w'},
        {'date': '2027-04-30', 'kind': 'PIT-36', 'what': 'w'},
      ],
    });
    Iterable<String> keys(List<Map<String, Object?>> steps) => calendarEvents(
      rows,
      Steps.fromJson({'title': 'Kontrola', 'steps': steps}),
    ).keys;
    const form = 'Forma opodatkowania w 2027: ryczałt';
    expect(
      keys([
        step(form, from: '2027-01-01', due: '2027-02-22'),
        step('PIT-11 za 2026', from: '2027-02-15', due: '2027-03-01'),
        step('PIT-36 za 2026', from: '2027-02-15', due: '2027-04-30'),
      ]),
      ['step $form', 'step PIT-11 za 2026', 'step PIT-36 za 2026'],
    );
    // PIT-36 in parts: the first one done, the others still stand for the day.
    const one = 'PIT-36 za 2026, część 1 z 3';
    const two = 'PIT-36 za 2026, część 2 z 3';
    expect(
      keys([
        step(form, state: 'done', when: null),
        step('PIT-11 za 2026', state: 'done', when: null),
        step(one, state: 'done', when: null),
        step(two, from: '2027-02-15', due: '2027-04-30'),
      ]),
      ['step $two'],
    );
    // Done, a step has no days: its duty does not come back.
    expect(
      keys([
        step('Forma opodatkowania w 2027', state: 'done', when: null),
        step('PIT-11 za 2026', state: 'done', when: null),
        step('PIT-36 za 2026', state: 'done', when: null),
      ]),
      isEmpty,
    );
    // Another year, another form, or a step that is not in the calendar: the
    // day stays.
    expect(
      keys([
        step('Forma opodatkowania w 2026', state: 'done', when: null),
        step('PIT-11 za 2026', when: null),
        step('PIT-36L za 2026', state: 'done', when: null),
        step('PIT-36 za 2025', state: 'done', when: null),
      ]),
      [
        'due tax-form 2027-02-22',
        'due PIT-11 2027-03-01',
        'due PIT-36 2027-04-30',
      ],
    );
  });

  /// Answers both channels: the calendar app takes the events when [taken].
  List<String> android({required bool taken}) {
    final calls = <String>[];
    messenger
      ..setMockMethodCallHandler(calendarHandoffChannel, (call) async {
        final {'events': String events} = call.arguments as Map;
        calls.add('${call.method} ${(jsonDecode(events) as List).length}');
        return taken;
      })
      ..setMockMethodCallHandler(old, (call) async {
        calls.add('old ${call.method}');
        return true;
      });
    return calls;
  }

  test('the calendar app has them: what old versions wrote goes', () async {
    final calls = android(taken: true);
    final cal = PhoneCalendar(android: true);
    expect(await cal.keep(due, plan), isTrue);
    expect(await cal.clear(), isTrue);
    expect(calls, ['keep 7', 'old clear', 'keep 0', 'old clear']);
  });

  test('no calendar app: the old events stay till you sign out', () async {
    final calls = android(taken: false);
    final cal = PhoneCalendar(android: true);
    expect(await cal.keep(due, plan), isFalse);
    expect(calls, ['keep 7']);
    expect(await cal.clear(), isFalse);
    expect(calls, ['keep 7', 'keep 0', 'old clear']);
  });

  test('quiet off Android, with no Android side, or when it fails', () async {
    expect(await PhoneCalendar(android: false).keep(due, plan), isFalse);
    expect(await PhoneCalendar(android: true).keep(due, plan), isFalse);
    expect(await PhoneCalendar(android: true).clear(), isFalse);
    messenger.setMockMethodCallHandler(
      calendarHandoffChannel,
      (_) async => throw PlatformException(code: 'broken'),
    );
    expect(await PhoneCalendar(android: true).keep(due, plan), isFalse);
  });

  group('with the app shut', () {
    /// The calendar app, and Android's check with [lists]; what they got.
    (List<String>, List<Object?>) check(String lists) {
      final taken = <String>[];
      final done = <Object?>[];
      messenger
        ..setMockMethodCallHandler(calendarHandoffChannel, (call) async {
          final {'events': String events} = call.arguments as Map;
          taken.add(events);
          return true;
        })
        ..setMockMethodCallHandler(calendarJobChannel, (call) async {
          if (call.method == 'lists') return lists;
          done.add(call.arguments);
          return null;
        });
      addTearDown(
        () => messenger.setMockMethodCallHandler(calendarJobChannel, null),
      );
      return (taken, done);
    }

    const row = {
      'date': '2026-12-28',
      'kind': 'JPK_V7M',
      'period': '2026-11',
      'what': 'send JPK_V7M for 2026-11 (no VAT to pay)',
      'amount': 0,
      'pay': 0,
    };
    const dues = {
      'today': '2026-12-27',
      'rows': [row],
    };
    final steps = {
      'title': 'Kontrola',
      'steps': [step('Konto firmowe', from: '2027-01-01')],
    };

    test('the check hands over what the open app would', () async {
      final (taken, done) = check(jsonEncode({'due': dues, 'plan': steps}));
      await calendarJob();
      expect(done, [true]);
      await PhoneCalendar(android: true)
          .keep(DueList.fromJson(dues), Steps.fromJson(steps));
      expect(taken, hasLength(2));
      expect(taken.first, taken.last);
      expect(taken.first, contains('Wyślij: JPK_V7M 2026-11'));
    });

    test('no plan: the dues alone; a broken list: done, not kept', () async {
      final (taken, done) = check(jsonEncode({'due': dues, 'plan': null}));
      await calendarJob();
      expect(jsonDecode(taken.single), hasLength(1));
      expect(done, [true]);
      final (none, failed) = check('{}');
      await expectLater(calendarJob(), throwsA(isA<TypeError>()));
      expect(none, isEmpty);
      expect(failed, [false]);
    });
  });
}
