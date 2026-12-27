/// The phone's copy, kept whole (docs/offline.md): [prefetch] asks the
/// server for each tab while it answers, so the app shows all of it when
/// the PC is off or the phone has no network; [flush] sends what waited.
library;

import 'dart:convert';
import 'dart:typed_data';

import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/guide.dart';
import 'package:ksiegowosc_app/offline.dart';
import 'package:ksiegowosc_app/outbox.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:ksiegowosc_app/steps.dart';
import 'package:phone_claude/phone_claude.dart';

/// The copy is fetched again after an hour, at the soonest.
const every = Duration(hours: 1);

/// The step lists of the app, with the photos of their guides.
const stepLists = [
  '/api/plan',
  '/api/year-end',
  '/api/bank-switch',
  '/api/leave-provider',
];

/// The pages, photos and texts the phone keeps: 300 MB at most, a PDF's
/// first 30 pages, no file of 20 MB or more.
const int maxBytes = 300 * 1024 * 1024;
const maxPages = 30;
const int maxFile = 20 * 1024 * 1024;

/// Fetches each tab into the copy, at most once an hour unless [force];
/// with [wifi] true, the firm's files too; [onDue] gets what is due and
/// Kontrola's timeline (PhonePush.keepDue). Within the hour [onDue] still
/// gets them, from the copy: each start of the app writes the calendar, so
/// a new app's way of writing it shows at once. False when it did not run
/// or the server went on the way.
Future<bool> prefetch(
  Api api, {
  Future<bool> Function()? wifi,
  bool force = false,
  Future<void> Function(DueList due, Steps? plan)? onDue,
}) async {
  final store = api.kept.store;
  if (store == null) return false;
  final now = api.kept.clock();
  final last = await store.read('meta/prefetch');
  if (!force &&
      last != null &&
      now.difference(DateTime.parse(utf8.decode(last))) < every) {
    if (await _kept(store, _duePath) case final d?) {
      final p = await _kept(store, stepLists.first);
      await onDue?.call(
        DueList.fromJson(d),
        p == null ? null : Steps.fromJson(p),
      );
    }
    return false;
  }
  Future<T?> get<T>(Future<T> Function() f) async {
    try {
      return await f();
    } on Object {
      return null;
    }
  }

  DueList? due;
  Steps? plan;
  for (final f in <Future<Object?> Function()>[
    () async => due = await api.due(), // _duePath
    () => api.due(all: true),
    api.pay,
    api.taxes,
    api.balance,
    api.bank,
    api.ksefKey,
    api.ksef,
    api.firm,
    api.pit36,
    api.forms,
  ]) {
    await get(f);
    if (api.offline.value != null) return false;
  }
  // The books: this year, then each year before while it has any.
  final year = (await get(api.books))?.year;
  for (var y = (year ?? 0) - 1; year != null && y >= year - 5; y--) {
    final b = await get(() => api.books(y));
    if (b == null || (b.sales.isEmpty && b.costs.isEmpty)) break;
  }
  final shots = <String>{};
  for (final p in stepLists) {
    final s = await get(() => api.steps(p));
    if (p == stepLists.first) plan = s;
    for (final step in s?.steps ?? const <FirmStep>[]) {
      for (final page in step.guide?.pages ?? const <GuidePage>[]) {
        if (page.shot case final shot?) shots.add('/api/guides/$shot');
      }
    }
  }
  for (final path in shots) {
    if (await store.read('bin/${keyOf(path)}') == null) {
      await get(() => api.bytes(path));
    }
  }
  final files = await get(api.files);
  if (files != null && wifi != null && await wifi()) {
    await _files(api, store, files, get);
  }
  if (api.offline.value != null) return false;
  if (due case final d?) await onDue?.call(d, plan);
  await store.write(
    'meta/prefetch',
    utf8.encode(now.toUtc().toIso8601String()),
  );
  return true;
}

/// The path of `api.due()`, as the copy keeps it.
const _duePath = '/api/due?days=90';

/// The kept answer of [path], or null.
Future<Map<String, Object?>?> _kept(OfflineStore store, String path) async {
  final raw = await store.read('get/${keyOf(path)}');
  if (raw == null) return null;
  final kept = Copy.mapOf(utf8.decode(raw));
  if (kept['path'] != path) return null;
  return Copy.mapOf(kept['body']! as String);
}

/// Each file's pages (or the file), unless the phone has them as the file
/// is now (meta/files: its size and day).
Future<void> _files(
  Api api,
  OfflineStore store,
  List<FirmFile> files,
  Future<T?> Function<T>(Future<T> Function() f) get,
) async {
  final raw = await store.read('meta/files');
  final had = raw == null ? <String, Object?>{} : Copy.mapOf(utf8.decode(raw));
  final now = <String, Object?>{};
  for (final f in files) {
    if (f.size >= maxFile) continue;
    final pages = f.pages;
    final paths = pages != null
        ? [for (var p = 1; p <= pages && p <= maxPages; p++) f.path(p)]
        : f.image || f.text
        ? [f.path()]
        : const <String>[];
    final mark = '${f.size}|${f.date}';
    if (had[f.path()] != mark) {
      for (final p in paths) {
        await get(() => api.bytes(p));
        if (api.offline.value != null) return;
      }
    }
    now[f.path()] = mark;
    await store.write('meta/files', utf8.encode(jsonEncode({...had, ...now})));
  }
  await store.trim('bin', maxBytes);
}

/// Sends what waited, the oldest first, and gives a line for each: each
/// file, and each question (its answer waits for Zapytaj). An invoice waits
/// for you to send it again ("Do wysłania"). It stops when the server goes.
/// One at a time: the app opened again may ask while the last one still sends.
Future<List<String>> flush(Api api) async {
  final box = api.outbox;
  return box == null ? const [] : await box.alone(() => _flush(api, box));
}

Future<List<String>> _flush(Api api, Outbox box) async {
  final said = <String>[];
  for (final i in await box.items()) {
    try {
      switch (i.kind) {
        case OutKind.file:
          final b = await box.bytes(i);
          if (b != null) {
            final name = await api.upload(
              '${i.data['name']}',
              Uint8List.fromList(b),
            );
            said.add('Wysłano na komputer: $name');
          }
          await box.remove(i);
        case OutKind.ask:
          final t = await _sendAsk(api, box, i);
          if (t != null) said.add('Agent odpowiedział na pytanie: „${t.q}”');
        case OutKind.answer || OutKind.invoice:
          continue;
      }
    } on ApiException catch (e) {
      if (e.unreachable || e.signedOut) break;
      // The server said no for good (a file too big, the agent off).
      said.add('${i.title}: $e');
      if (i.kind == OutKind.file) {
        await box.remove(i);
      } else {
        await box.answered(i, {'q': i.data['q'], 'a': 'Błąd: $e'});
      }
    }
  }
  return said;
}

/// Sends a waiting question, unless the phone answers it (now, or did).
Future<Turn?> _sendAsk(Api api, Outbox box, OutItem listed) async {
  if (!box.take(listed.id)) return null;
  try {
    var i = await box.item(listed.id);
    if (i == null || i.kind != OutKind.ask) return null;
    final id = i.data['id'] as String?;
    if (i.data['phone'] == true && id != null) {
      // Left with the phone when the app stopped: stop it there first. While
      // that fails the phone may still run it, so the PC waits.
      if (!await PhoneClaude.instance.cancel(id)) return null;
      i = await box.update(i, {'q': i.data['q'], 'id': id});
    }
    final t = await api.ask('${i.data['q']}', const [], id: id);
    await box.answered(i, {'q': t.q, 'a': t.a, 'tools': t.tools});
    return t;
  } finally {
    box.release(listed.id);
  }
}

/// Sends a file to "Z telefonu": the name the PC saved it under. With no
/// answer from the PC it waits on the phone and goes by itself later:
/// `saved` null and the line to show.
Future<({String? saved, String waits})> sendOrKeep(
  Api api,
  String name,
  Uint8List bytes,
) async {
  try {
    return (saved: await api.upload(name, bytes), waits: '');
  } on ApiException catch (e) {
    final box = api.outbox;
    if (!e.unreachable || box == null) rethrow;
    await box.add(OutKind.file, name, {'name': name}, bytes: bytes);
    return (
      saved: null,
      waits: '$name czeka na telefonie i pójdzie sam, gdy komputer odpowie',
    );
  }
}

/// Keeps a question for the agent while the PC does not answer; its answer
/// comes to Zapytaj later. False on the PC (no copy).
Future<bool> keepQuestion(Api api, String q, {String? id}) async {
  final box = api.outbox;
  if (box == null) return false;
  await box.add(OutKind.ask, q, {'q': q, 'id': ?id});
  return true;
}

/// Keeps an invoice draft when [error] says the PC does not answer: it is
/// sent only when you send it again ("Czeka na komputer"), so nothing goes
/// to KSeF by itself. The line to show; null when it was not kept.
Future<String?> keepInvoice(
  Api api,
  Map<String, Object?> draft,
  Object error,
) async {
  final box = api.outbox;
  if (error is! ApiException || !error.unreachable || box == null) return null;
  await box.add(OutKind.invoice, 'Faktura: ${draft['name']}', {'draft': draft});
  return 'Komputer nie odpowiada. Faktura czeka na telefonie: wyślij ją z '
      '„Czeka na komputer”, gdy komputer odpowie.';
}
