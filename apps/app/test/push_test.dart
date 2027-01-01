// Phone notes off a real device: Android's channel answered by a fake, the
// server by http's MockClient.
import 'dart:convert';

import 'package:calendar_handoff/calendar_handoff.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/phone_calendar.dart';
import 'package:ksiegowosc_app/push.dart';
import 'package:ksiegowosc_app/steps.dart';

const channel = MethodChannel('ksiegowosc/notes');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

  final posted = <String>[];
  var status = 200;
  final api = Api(
    Uri.parse('https://books.example.test'),
    native: true,
    client: MockClient((req) async {
      posted.add(req.url.path);
      return http.Response('{"key":"K","phones":1}', status);
    }),
  );
  final calls = <Object?>[];
  void android({bool? hasKey, bool fail = false}) =>
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add([call.method, call.arguments]);
        if (fail) throw PlatformException(code: 'no_key');
        return call.method == 'start' ? hasKey : null;
      });
  setUp(() {
    posted.clear();
    calls.clear();
    status = 200;
  });

  test('the platform decides; off Android nothing happens', () async {
    // flutter test plays Android unless told otherwise.
    expect(PhonePush().supported, isTrue);
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    expect(PhonePush().supported, isFalse);
    expect(await PhonePush().register(api), isFalse);
    expect(posted, isEmpty);
  });

  test('a new phone: the server, then a key from /api/note/phone', () async {
    android(hasKey: false);
    expect(await PhonePush(android: true).register(api), isTrue);
    expect(posted, ['/api/note/phone']);
    expect(calls, [
      [
        'start',
        {'base': 'https://books.example.test', 'signedIn': true},
      ],
      [
        'key',
        {'key': 'K'},
      ],
    ]);
  });

  test('signed out, no key: the check waits for a sign-in', () async {
    android(hasKey: false);
    expect(
      await PhonePush(android: true).register(api, signedIn: false),
      isFalse,
    );
    expect(posted, isEmpty);
    // The phone's own note keeps nothing of the books.
    expect(calls, [
      [
        'local',
        {'rows': '[]'},
      ],
      [
        'start',
        {'base': 'https://books.example.test', 'signedIn': false},
      ],
    ]);
  });

  test('a phone with its key: no new key', () async {
    android(hasKey: true);
    expect(await PhonePush(android: true).register(api), isTrue);
    expect(posted, isEmpty);
    expect(calls, hasLength(1));
  });

  test('Android or the server fails: false, no throw', () async {
    android(fail: true);
    expect(await PhonePush(android: true).register(api), isFalse);
    android();
    status = 503;
    expect(await PhonePush(android: true).register(api), isFalse);
    expect(posted, ['/api/note/phone']);
  });

  final due = DueList.fromJson({
    'today': '2026-12-13',
    'rows': [
      {
        'date': '2026-12-03',
        'kind': 'ZUS',
        'what': 'w',
        'period': '11/2026',
        'amount': 123456,
      },
      {'date': '2026-03-01', 'kind': 'PIT', 'what': 'w'},
      {
        'date': '2026-12-01',
        'kind': 'VAT',
        'what': 'w',
        'provider': {'amount': 1, 'status': 'paid', 'done': true},
      },
    ],
  });
  final plan = Steps.fromJson({
    'title': 'Kontrola',
    'steps': [
      {
        'title': 'Wypowiedzenie',
        'state': 'todo',
        'from': '2027-03-01',
        'when': 'od 1.03',
      },
      {'title': 'Zrobione', 'state': 'done', 'when': 'teraz'},
      {'title': 'Bez dni', 'state': 'todo'},
    ],
  });

  test('the rows for the note with the PC off: unpaid, with their keys', () {
    expect(dueNotes(due, plan), [
      {
        'key': 'due ZUS 11/2026',
        'due': '2026-12-03',
        'line': 'ZUS 11/2026 1\u00a0234,56 zł',
      },
      {
        'key': 'due PIT 2026-03-01',
        'due': '2026-03-01',
        'line': 'PIT',
      },
      {
        'key': 'step Wypowiedzenie',
        'from': '2027-03-01',
        'due': null,
        'line': 'Wypowiedzenie (od 1.03): aplikacja > Kontrola',
      },
    ]);
    expect(dueNotes(due, null), hasLength(2));
  });

  test('keepDue hands Android the rows; quiet when it cannot', () async {
    android();
    await PhonePush(android: true).keepDue(due, null);
    expect(calls.single, [
      'local',
      {'rows': jsonEncode(dueNotes(due, null))},
    ]);
    calls.clear();
    await PhonePush(android: false).keepDue(due, null);
    expect(calls, isEmpty);
    android(fail: true);
    await PhonePush(android: true).keepDue(due, null);
    messenger.setMockMethodCallHandler(channel, null);
    await PhonePush(android: true).keepDue(due, null);
  });

  test('keepDue fills the calendar app; signing out empties it', () async {
    final events = <int>[];
    messenger.setMockMethodCallHandler(calendarHandoffChannel, (call) async {
      final {'events': String rows} = call.arguments as Map;
      events.add((jsonDecode(rows) as List).length);
      return true;
    });
    addTearDown(
      () => messenger.setMockMethodCallHandler(calendarHandoffChannel, null),
    );
    android(hasKey: true);
    await PhonePush(android: true).keepDue(due, plan);
    await Future<void>.delayed(Duration.zero);
    expect(events, [calendarEvents(due, plan).length]);
    events.clear();
    await PhonePush(android: true).register(api, signedIn: false);
    await Future<void>.delayed(Duration.zero);
    expect(events, [0]);
    events.clear();
    await PhonePush(android: false).keepDue(due, plan);
    expect(events, isEmpty);
  });
}
