/// Phone notes (docs/push.md). On Android the app checks the PC's server
/// itself every few hours (NoteCheck in Notes.kt), so it needs no push service
/// and no other app. Once signed in, this hands Android the server's address
/// and, the first time, a key for this phone from the server. The background
/// check uses that key, because no passkey session lives there. The web build
/// (the PC) does none of this. With the PC off, Android shows what is due
/// from the phone's copy itself (LocalCheck in LocalNotes.kt, `keepDue`).
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/phone_calendar.dart';
import 'package:ksiegowosc_app/steps.dart';

/// What the phone's own note says while the PC's does not come, as the
/// PC's note does: each row of [due] not paid, from 5 days before its day,
/// and each step of Kontrola's timeline ([plan]) still to do, from its
/// first day.
List<Map<String, String?>> dueNotes(DueList due, Steps? plan) => [
  for (final r in due.rows)
    if (!r.done)
      {
        'from': _before(r.date, 5),
        'due': r.date,
        'line': [
          r.kind,
          r.period,
          if (r.amount != null) pln(r.amount),
        ].nonNulls.join(' '),
      },
  for (final s in plan?.steps ?? const <FirmStep>[])
    if (s.when != null && s.state == StepMark.todo)
      {
        'from': s.from,
        'due': s.due,
        'line': '${s.title} (${s.when}): aplikacja > Kontrola',
      },
];

/// yyyy-mm-dd [days] before [day].
String _before(String day, int days) {
  final d = DateTime.parse(day);
  return DateTime.utc(
    d.year,
    d.month,
    d.day - days,
  ).toIso8601String().substring(0, 10);
}

class PhonePush {
  /// [android] stands in for the platform check (tests).
  new({bool? android, PhoneCalendar? calendar})
    : supported =
          android ??
          (!kIsWeb && defaultTargetPlatform == TargetPlatform.android),
      _calendar = calendar ?? PhoneCalendar(android: android);

  static const _channel = MethodChannel('ksiegowosc/notes');

  final bool supported;

  /// The owner's calendar app on the phone (phone_calendar.dart).
  final PhoneCalendar _calendar;

  /// Runs at each start and sign-in: Android asks once for the right to show
  /// notes, keeps the server's address and checks for a note; a phone without
  /// a key gets one once [signedIn].
  /// Quiet on any failure (the next start tries again); true once the check is
  /// scheduled.
  Future<bool> register(Api api, {bool signedIn = true}) async {
    if (!supported) return false;
    // Signed out: the phone's note keeps nothing of the books.
    if (!signedIn) {
      await _local(const []);
      unawaited(_calendar.clear());
    }
    try {
      final hasKey = await _channel.invokeMethod<bool>('start', {
        'base': api.base.toString(),
        // Signed out, the background check leaves the calendar empty.
        'signedIn': signedIn,
      });
      if (hasKey ?? false) return true;
      if (!signedIn) return false;
      await _channel.invokeMethod<void>('key', {'key': await api.notePhone()});
      return true;
    } on PlatformException {
      return false;
    } on ApiException {
      return false;
    }
  }

  /// Hands Android what is due, from the copy the app just fetched: for the
  /// note with the PC off, and for the calendar app.
  Future<void> keepDue(DueList due, Steps? plan) async {
    if (!supported) return;
    await _local(dueNotes(due, plan));
    // Not awaited: Android may have to start the calendar app first.
    unawaited(_calendar.keep(due, plan));
  }

  Future<void> _local(List<Map<String, String?>> rows) async {
    try {
      await _channel.invokeMethod<void>('local', {'rows': jsonEncode(rows)});
    } on PlatformException {
      // An old app on the phone: no note with the PC off.
    } on MissingPluginException {
      // No Android side (a test with no fake for it).
    }
  }
}
