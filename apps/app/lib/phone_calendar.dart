/// What to do, in Google Calendar (Android): each step of Kontrola with
/// days, and each tax or ZUS day not paid, as an all-day event in the
/// calendar of the phone's Google account, which Android sends to Google
/// (PhoneCalendar.kt; with no Google account, a calendar on the phone only).
/// Each load of the app writes them again from the copy it just fetched
/// (what you did drops out, a new day comes in). The web build (the PC)
/// does none of this.
library;

import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/pl.dart';
import 'package:ksiegowosc_app/steps.dart';

/// "Zapłać" only with a sum to pay; a JPK with none is still to send.
String _dueTitle(DueRow r) {
  final name = dutyTitle(r.kind, r.period);
  if ((r.pay ?? 0) > 0) return 'Zapłać: $name ${pln(r.pay)}';
  return r.pay == 0 && r.kind == 'JPK_V7M' ? 'Wyślij: $name' : 'Termin: $name';
}

/// The events of the calendar: one per tax or ZUS day not paid, one per step
/// to do that has days. `id` stays the same from load to load, so a change
/// updates the event; `start` and `end` are yyyy-mm-dd, both days included.
/// Each is one day: the first on which you can act (a step's first day, or its
/// due day when it has none; a tax day itself); the step's span stays in the
/// text, its first line: no long events across days.
List<Map<String, String>> calendarEvents(DueList due, Steps? plan) => [
  for (final r in due.rows)
    if (!r.done)
      {
        'id': 'due ${r.kind} ${r.period ?? r.date}',
        'title': _dueTitle(r),
        'start': r.date,
        'end': r.date,
        'text':
            '${pl(r.what)}\nTermin: ${r.date}. Plik, strona i przelew: '
            'Aplikacja > Terminy, dotknij tej pozycji.',
      },
  for (final s in plan?.steps ?? const <FirmStep>[])
    if (s.when != null && s.state == StepMark.todo && (s.from ?? s.due) != null)
      {
        'id': 'step ${s.title}',
        'title': s.title,
        'start': (s.from ?? s.due)!,
        'end': (s.from ?? s.due)!,
        'text': [s.when!, ...s.lines, 'Aplikacja > Kontrola.'].join('\n'),
      },
];

class PhoneCalendar {
  /// [android] stands in for the platform check (tests).
  new({bool? android})
    : supported =
          android ??
          (!kIsWeb && defaultTargetPlatform == TargetPlatform.android);

  static const _channel = MethodChannel('ksiegowosc/calendar');

  final bool supported;

  /// Empties the calendar (signed out: it keeps nothing of the books).
  Future<bool> clear() => _send(const []);

  /// Writes the events into the calendar (Android asks once for the right to
  /// change calendars; till you say yes it keeps them for the next load).
  /// Quiet on any failure; true once they are in.
  Future<bool> keep(DueList due, Steps? plan) =>
      _send(calendarEvents(due, plan));

  Future<bool> _send(List<Map<String, String>> events) async {
    if (!supported) return false;
    try {
      final ok = await _channel.invokeMethod<bool>('sync', {
        'events': jsonEncode(events),
      });
      return ok ?? false;
    } on PlatformException {
      return false;
    } on MissingPluginException {
      // An old app on the phone, or a test with no fake for it.
      return false;
    }
  }
}
