/// What to do, in the owner's own calendar app (Android, repo
/// google-calendar-client, through `calendar_handoff`): each step of Kontrola
/// with days, and each tax or ZUS day not paid, as an all-day event. No other
/// calendar gets them. Each load of the app hands them over again from the
/// copy it just fetched (what you did drops out, a new day comes in). With the
/// app shut, Android's check does the same every few hours ([calendarJob]).
/// The web build (the PC) does none of this.
library;

import 'dart:convert';

import 'package:calendar_handoff/calendar_handoff.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/pl.dart';
import 'package:ksiegowosc_app/steps.dart';

/// "Zapłać" only with a sum to pay; a JPK with none is still to send, once
/// its file is here.
String _dueTitle(DueRow r) {
  final name = dutyTitle(r.kind, r.period);
  if ((r.pay ?? 0) > 0) return 'Zapłać: $name ${pln(r.pay)}';
  return r.pay == 0 && r.kind == 'JPK_V7M' && r.waits == null
      ? 'Wyślij: $name'
      : 'Termin: $name';
}

/// The line that the owner's Tasks app and universal-todo-lock plan a day by.
String _takes(int minutes) => 'Zajmie $minutes min.';

/// How long [r] takes, worst case: a transfer, a file to send, or a form to
/// fill in. What has [_steps] takes as long as they do together.
int _minutes(DueRow r) => switch (r.kind) {
  'ZUS' || 'VAT' || 'PIT-5' || 'PIT-5L' => 5,
  'JPK_V7M' => 10,
  _ when _steps(r).isNotEmpty => _steps(r).fold(0, (n, s) => n + s.minutes),
  _ => 15,
};

/// The year's PIT is the long one: three steps, as Kontrola has them
/// (`pit36Parts` on the server). Nothing the owner does takes over 15 minutes
/// at once, so a duty that does needs its steps here.
List<HandedStep> _steps(DueRow r) => switch (r.kind) {
  'PIT-28' || 'PIT-36' || 'PIT-36L' when r.waits == null => const [
    HandedStep('Początek i przychody, zapisz zmiany', 15),
    HandedStep('Zaliczki i odliczenia, zapisz zmiany', 15),
    HandedStep('Sprawdź i wyślij', 15),
  ],
  _ => const [],
};

/// What the event says. universal-todo-lock skips a task with a line that
/// starts with "Czeka na".
String _dueText(DueRow r) => switch (r.waits) {
  final what? =>
    'Czeka na $what. Teraz nic nie musisz robić.\n'
        'Gdy przyjdzie, zrób to do ${r.date}: '
        'Aplikacja > Terminy, dotknij tej pozycji.',
  null =>
    '${pl(r.what)}\n${_takes(_minutes(r))}\n'
        '${_firstText(r)}Termin: ${r.date}. '
        'Plik, strona i przelew: '
        'Aplikacja > Terminy, dotknij tej pozycji.',
};

/// The first day on which you can do [r]: a month's duty once that month is
/// over, a year's form once the office takes it. Null when nothing says so.
DateTime? firstDay(DueRow r) {
  if (r.period case final period?) {
    final month = DateTime.tryParse('$period-01');
    if (month == null || r.kind == 'ZUS-forms') return month;
    return DateTime(month.year, month.month + 1);
  }
  final year = DateTime.tryParse(r.date)?.year;
  if (year == null) return null;
  return switch (r.kind) {
    'tax-form' => DateTime(year),
    'PIT-11' || 'PIT-28' || 'PIT-36' || 'PIT-36L' => DateTime(year, 2, 15),
    'ZUS-health-year' => DateTime(year, 5),
    _ => null,
  };
}

/// "Od 1.01.2027. ": the owner's Tasks app and universal-todo-lock read the
/// first day from it, as the event itself is on the last one.
String _firstText(DueRow r) => switch (firstDay(r)) {
  final day? => 'Od ${day.day}.${'${day.month}'.padLeft(2, '0')}.${day.year}. ',
  null => '',
};

/// The key of a tax or ZUS day in the calendar. The owner's Tasks app sends it
/// back to open that very day (HomeScreen.todo).
String dueKey(DueRow r) => 'due ${r.kind} ${r.period ?? r.date}';

/// The key of a step of Kontrola, as [dueKey].
String stepKey(FirmStep s) => 'step ${s.title}';

final _yearly = RegExp(r'^(.+?) (za|w) (\d{4})\b');

/// Whether [s] is the step of Kontrola for the duty [r]: "PIT-11 za 2026" and
/// "Forma opodatkowania w 2027: ryczałt" are, for their days in 2027.
bool _isFor(FirmStep s, DueRow r) {
  final m = _yearly.firstMatch(s.title);
  if (m == null || m[1] != dutyTitle(r.kind, r.period)) return false;
  final year = int.parse(m[3]!) + (m[2] == 'za' ? 1 : 0);
  return DateTime.tryParse(r.date)?.year == year;
}

/// The day of [s] in the calendar; null when it is not in there.
DateTime? _stepDay(FirmStep s) => s.when != null && s.state == StepMark.todo
    ? DateTime.tryParse(s.from ?? s.due ?? '')
    : null;

bool _hasStep(DueRow r, Steps? plan) => (plan?.steps ?? const <FirmStep>[]).any(
  (s) => _isFor(s, r) && (s.state == StepMark.done || _stepDay(s) != null),
);

/// The events of the calendar: one per tax or ZUS day not paid, one per step
/// to do that has days. A duty with a step of its own is in there once, as the
/// step, which says how; with the step done, not at all.
/// The keys stay the same from load to load, so a change updates the event.
/// Each is one day: the first on which you can act (a step's first day, or its
/// due day when it has none; a tax day itself); the step's span stays in the
/// text, its first line: no long events across days.
Map<String, CalendarEvent> calendarEvents(DueList due, Steps? plan) => {
  for (final r in due.rows)
    if (!r.done && !_hasStep(r, plan))
      if (DateTime.tryParse(r.date) case final day?)
        dueKey(r): CalendarEvent.allDay(
          title: _dueTitle(r),
          day: day,
          description: _dueText(r),
          steps: _steps(r),
        ),
  for (final s in plan?.steps ?? const <FirmStep>[])
    if (_stepDay(s) case final day?)
      stepKey(s): CalendarEvent.allDay(
        title: s.title,
        day: day,
        description: [
          s.when!,
          if (s.minutes case final minutes?) _takes(minutes),
          ...s.lines,
          'Aplikacja > Kontrola.',
        ].join('\n'),
      ),
};

/// Where [calendarJob] gets its lists and says that it is done.
const calendarJobChannel = MethodChannel('ksiegowosc/calendar_job');

/// What Android's check runs with the app shut, in an engine of its own with
/// no screen (CalendarCheck.kt): the server's lists to the calendar app. It
/// always says "done", so the engine goes at once, also after an error.
@pragma('vm:entry-point')
Future<void> calendarJob() async {
  WidgetsFlutterBinding.ensureInitialized();
  var kept = false;
  try {
    final text = await calendarJobChannel.invokeMethod<String>('lists');
    final lists = jsonDecode(text!) as Map<String, Object?>;
    final plan = lists['plan'] as Map<String, Object?>?;
    kept = await keepInCalendar(
      calendarEvents(
        DueList.fromJson(lists['due']! as Map<String, Object?>),
        plan == null ? null : Steps.fromJson(plan),
      ),
    );
  } finally {
    await calendarJobChannel.invokeMethod<void>('done', kept);
  }
}

class PhoneCalendar {
  /// [android] stands in for the platform check (tests).
  new({bool? android})
    : supported =
          android ??
          (!kIsWeb && defaultTargetPlatform == TargetPlatform.android);

  /// Versions before 0.1.4 wrote into Google Calendar themselves
  /// (PhoneCalendar.kt takes those events out).
  static const _old = MethodChannel('ksiegowosc/calendar');

  final bool supported;

  /// Empties the calendar (signed out: it keeps nothing of the books).
  Future<bool> clear() => _keep(const {});

  /// Hands the events to the calendar app, without a question. Quiet on any
  /// failure; true once it has them.
  Future<bool> keep(DueList due, Steps? plan) =>
      _keep(calendarEvents(due, plan));

  Future<bool> _keep(Map<String, CalendarEvent> events) async {
    if (!supported) return false;
    try {
      // Without the calendar app the old events stay: better there than gone.
      // Signed out they go all the same.
      final kept = await keepInCalendar(events);
      if (kept || events.isEmpty) await _old.invokeMethod<bool>('clear');
      return kept;
    } on PlatformException {
      return false;
    } on MissingPluginException {
      // An old app on the phone, or a test with no fake for it.
      return false;
    }
  }
}
