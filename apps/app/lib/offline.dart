/// The phone's own copy of what the PC's server said (docs/offline.md).
/// Each answer the phone gets is kept in the app's private files; when the
/// PC is off, or the phone has no network, the app shows the kept copy and
/// says from when it is. The copy goes when the session goes (sign-out, or
/// the server says it is over).
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

/// Where the phone keeps the copy: the app's private files on Android
/// (offline_native.dart). Names are like `get/<key>`, `bin/<key>`,
/// `out/<id>.json`: a folder, then a file.
abstract interface class OfflineStore {
  /// The bytes kept under [name], or null when there are none.
  Future<Uint8List?> read(String name);

  Future<void> write(String name, List<int> bytes);

  Future<void> delete(String name);

  /// The names kept in [folder] (e.g. 'out'), as `folder/file`.
  Future<List<String>> names(String folder);

  /// Drops all of [folder].
  Future<void> clear(String folder);

  /// Keeps [folder] under [max] bytes: the files written longest ago go.
  Future<void> trim(String folder, int max);
}

/// Why the app shows its copy: the phone has no network ([network] false),
/// or it has one and the PC does not answer (true); null when Android does
/// not say. [at]: when the oldest answer on screen was kept; null when
/// nothing on screen came from the copy yet.
class Offline {
  const new({this.at, this.network});

  final DateTime? at;
  final bool? network;

  /// The line on the bar over the tabs.
  String get line {
    final why = network == false
        ? 'Telefon nie ma internetu'
        : 'Komputer nie odpowiada';
    final a = at;
    return a == null ? why : '$why · dane z ${stamp(a)}';
  }
}

/// 02.01 10:00, the time on the phone.
String stamp(DateTime t) {
  String two(int n) => n.toString().padLeft(2, '0');
  final l = t.toLocal();
  return '${two(l.day)}.${two(l.month)} ${two(l.hour)}:${two(l.minute)}';
}

/// A file name for [path]: FNV-1a (64 bit) of its UTF-8 bytes in hex. Paths
/// may be long (`/api/files/<folder>/<name>/page/3`) or hold any sign, and
/// a file name must not. A kept answer holds its path too, so a clash
/// reads as no copy.
String keyOf(String path) {
  // The 64-bit FNV offset and prime, in two 32-bit halves so the sum is
  // the same on any platform.
  var hi = 0xcbf29ce4;
  var lo = 0x84222325;
  for (final b in utf8.encode(path)) {
    lo ^= b;
    // (hi:lo) * 0x100000001b3 = (hi:lo) * 0x1b3 + (lo << 40), mod 2^64.
    final l = lo * 0x1b3;
    final h = hi * 0x1b3 + (l ~/ 0x100000000) + ((lo & 0xffffff) << 8);
    lo = l & 0xffffffff;
    hi = h & 0xffffffff;
  }
  return hi.toRadixString(16).padLeft(8, '0') +
      lo.toRadixString(16).padLeft(8, '0');
}

/// The line when the server does not answer.
const noServer = 'Brak połączenia z komputerem.';

/// Paths whose answer the phone never keeps: the numbers it types into the
/// official forms (the server says no-store), the server's "I run", and the
/// newest backup pack (only worth knowing when it can be fetched).
const neverKept = {
  '/api/official/ids',
  '/api/health',
  '/api/backup',
  '/api/legal',
};

/// The server gave no answer of its own (offline.dart): status 0.
typedef Unreachable = Exception Function(String message);

/// The copy behind one Api: it keeps each answer, gives it back when the
/// server does not answer, and says so in [offline]. With no [store] (the
/// page on the PC) it keeps nothing and only says so.
class Copy {
  new(
    this.store, {
    required this.fail,
    this.network,
    DateTime Function()? clock,
  }) : clock = clock ?? DateTime.now;

  final OfflineStore? store;

  /// Makes the error for no answer (ApiException(0, ...) in api.dart).
  final Unreachable fail;

  /// Whether the phone has a network (offline_native.dart).
  final Future<bool?> Function()? network;
  final DateTime Function() clock;

  /// Null while the server answers; else why the app shows its copy.
  final offline = ValueNotifier<Offline?>(null);

  /// A reverse proxy's own 502/503/504 (no answer of our server's, which says why in
  /// "error"): the server is down while the PC is up.
  static bool gateway(int status, Map<String, Object?> map) =>
      status >= 502 && status <= 504 && map['error'] == null;

  /// A JSON object, or an empty one.
  static Map<String, Object?> mapOf(String body) {
    try {
      final j = jsonDecode(body);
      return j is Map<String, Object?> ? j : <String, Object?>{};
    } on FormatException {
      return <String, Object?>{};
    }
  }

  /// The server answered: the copy is no longer shown; a 401 ends the
  /// session, and the copy goes with it.
  Future<void> reached(int status) async {
    offline.value = null;
    if (status == 401) await forget();
  }

  /// Keeps a GET's answer.
  Future<void> keep(String path, String body) async {
    if (store == null || neverKept.contains(path)) return;
    final kept = {
      'path': path,
      'at': clock().toUtc().toIso8601String(),
      'body': body,
    };
    await store!.write('get/${keyOf(path)}', utf8.encode(jsonEncode(kept)));
  }

  /// No answer: the kept copy of a GET (its day moved on to the phone's),
  /// or the error.
  Future<Map<String, Object?>> answer(String path, {required bool get}) async {
    final raw = get ? await store?.read('get/${keyOf(path)}') : null;
    final kept = raw == null ? null : mapOf(utf8.decode(raw));
    if (kept == null || kept['path'] != path) throw none(get: get);
    down(DateTime.parse(kept['at']! as String));
    final map = mapOf(kept['body']! as String);
    final today = map['today'];
    final now = clock().toIso8601String().substring(0, 10);
    if (today is String && today.compareTo(now) < 0) map['today'] = now;
    return map;
  }

  /// No answer and no copy: the error to throw (the bar shows too).
  Exception none({bool get = false}) {
    down(null);
    return fail(
      get && store != null
          ? '$noServer Tych danych telefon jeszcze nie ma.'
          : noServer,
    );
  }

  /// Keeps a file's bytes (a page, a photo) for the next time.
  Future<void> keepBytes(String path, List<int> bytes) async =>
      await store?.write('bin/${keyOf(path)}', bytes);

  /// No answer: the kept bytes, or the error.
  Future<Uint8List> bytes(String path) async {
    final b = await store?.read('bin/${keyOf(path)}');
    if (b == null) throw none(get: true);
    down(null);
    return b;
  }

  /// The bar says why: the oldest answer on screen, and whether the phone
  /// has a network at all (asked once each time the server goes).
  void down(DateTime? at) {
    final was = offline.value;
    final first = was?.at;
    final oldest = first == null || (at != null && at.isBefore(first))
        ? at
        : first;
    offline.value = Offline(at: oldest, network: was?.network);
    final ask = network;
    if (was != null || ask == null) return;
    unawaited(
      ask().then((n) {
        final now = offline.value;
        if (now != null) offline.value = Offline(at: now.at, network: n);
      }),
    );
  }

  /// Drops the copy (not what waits to be sent): sign-out, or the session
  /// is over.
  Future<void> forget() async {
    for (final f in const ['get', 'bin', 'meta']) {
      await store?.clear(f);
    }
  }
}
