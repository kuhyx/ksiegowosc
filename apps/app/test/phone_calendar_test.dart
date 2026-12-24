// The app's own calendar on the phone: the events from the copy of the
// books, and Android's channel answered by a fake.
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/phone_calendar.dart';
import 'package:ksiegowosc_app/steps.dart';

const channel = MethodChannel('ksiegowosc/calendar');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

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
  }) => {
    'title': title,
    'state': state,
    'from': from,
    'due': due,
    'when': when,
    'lines': ['Linia'],
  };
  final plan = Steps.fromJson({
    'title': 'Kontrola',
    'steps': [
      step('Spis z natury', from: '2026-12-31', due: '2027-01-05'),
      step('Konto firmowe', from: '2027-01-01'),
      step('Tylko termin', due: '2027-02-01'),
      step('Odwrotnie', from: '2027-03-05', due: '2027-03-01'),
      step('Zrobione', state: 'done', from: '2027-01-01'),
      step('Bez dni', when: null),
      step('Teraz', when: 'teraz'),
    ],
  });

  test('an event for each unpaid day and each step with days', () {
    final events = calendarEvents(due, plan);
    expect(events.map((e) => e['id']), [
      'due ZUS 12/2026',
      'due JPK_V7M 2026-12',
      'due tax-form 2027-02-20',
      'step Spis z natury',
      'step Konto firmowe',
      'step Tylko termin',
      'step Odwrotnie',
    ]);
    expect(events.first, {
      'id': 'due ZUS 12/2026',
      'title': 'Zapłać: ZUS 12/2026 1 234,56 zł',
      'start': '2027-01-20',
      'end': '2027-01-20',
      'text':
          'Składki\nTermin: 2027-01-20. Plik, strona i przelew: '
          'Aplikacja > Terminy, dotknij tej pozycji.',
    });
    expect(events[1]['title'], 'Wyślij: JPK_V7M 2026-12');
    expect(
      events[1]['text'],
      startsWith('Wyślij JPK_V7M za 2026-12 (bez podatku do zapłaty)\n'),
    );
    expect(events[2]['title'], 'Termin: Forma opodatkowania');
    events.removeRange(1, 3);
    expect(events[1]['start'], '2026-12-31');
    // One day, the first you can act on, not 31.12-5.01.
    expect(events[1]['end'], '2026-12-31');
    expect(events[1]['text'], 'x\nLinia\nAplikacja > Kontrola.');
    // From, no due day: that one day. Due day only: that day.
    // Due before from: the first day.
    expect(
      [events[2]['start'], events[2]['end']],
      ['2027-01-01', '2027-01-01'],
    );
    expect(
      [events[3]['start'], events[3]['end']],
      ['2027-02-01', '2027-02-01'],
    );
    expect(
      [events[4]['start'], events[4]['end']],
      ['2027-03-05', '2027-03-05'],
    );
    expect(calendarEvents(due, null), hasLength(3));
  });

  test('keep sends the events; clear sends none', () async {
    final calls = <Object?>[];
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add([call.method, call.arguments]);
      return true;
    });
    final cal = PhoneCalendar(android: true);
    expect(await cal.keep(due, plan), isTrue);
    expect(await cal.clear(), isTrue);
    expect(calls, [
      [
        'sync',
        {'events': jsonEncode(calendarEvents(due, plan))},
      ],
      [
        'sync',
        {'events': '[]'},
      ],
    ]);
  });

  test('quiet off Android, with no Android side, or when it fails', () async {
    expect(await PhoneCalendar(android: false).keep(due, plan), isFalse);
    expect(await PhoneCalendar(android: true).keep(due, plan), isFalse);
    messenger.setMockMethodCallHandler(
      channel,
      (_) async => throw PlatformException(code: 'bad_events'),
    );
    expect(await PhoneCalendar(android: true).keep(due, plan), isFalse);
    messenger.setMockMethodCallHandler(channel, (_) async => null);
    expect(await PhoneCalendar(android: true).keep(due, plan), isFalse);
  });
}
