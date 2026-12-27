import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/legal/base.dart';
import 'package:ksiegowosc_app/legal/query.dart';
import 'package:sqlite3/sqlite3.dart';

const _session = MethodChannel('ksiegowosc/session');

/// The copy on Android; none elsewhere ([android] stands in for the platform
/// check in tests).
LegalBase? platformLegal({bool? android}) => (android ?? Platform.isAndroid)
    ? LegalStore(() async {
        final dir = await _session.invokeMethod<String>('dir');
        if (dir == null) throw StateError('Android gave no folder.');
        return Directory('$dir/legal');
      })
    : null;

/// The copy in a folder: `<sha256>.db`, and copy.json that names it.
class LegalStore implements LegalBase {
  new(this.folder, {DateTime Function()? clock})
    : _clock = clock ?? DateTime.now;

  final Future<Directory> Function() folder;
  final DateTime Function() _clock;
  Future<void>? _syncing;

  static Future<Map<String, Object?>> _meta(Directory dir) async {
    try {
      final raw = await File('${dir.path}/copy.json').readAsString();
      return jsonDecode(raw) as Map<String, Object?>;
    } on Object {
      return const {};
    }
  }

  Future<File?> _file() async {
    final dir = await folder();
    final sha = (await _meta(dir))['sha256'];
    final file = File('${dir.path}/$sha.db');
    return sha != null && file.existsSync() ? file : null;
  }

  @override
  Future<void> sync(Api api, {Future<bool> Function()? unmetered}) =>
      _syncing ??= _sync(api, unmetered).whenComplete(() => _syncing = null);

  Future<void> _sync(Api api, Future<bool> Function()? unmetered) async {
    final dir = await folder();
    await dir.create(recursive: true);
    final meta = await _meta(dir);
    final have = await _file();
    final at = DateTime.tryParse('${meta['at']}');
    if (have != null &&
        at != null &&
        _clock().difference(at) < const Duration(days: 1)) {
      return;
    }
    if (unmetered != null && !await unmetered()) return;
    final offered = await api.legalInfo();
    if (offered == null) return;
    final sha = offered.sha256;
    if (!RegExp(r'^[0-9a-f]{64}$').hasMatch(sha)) {
      throw const FormatException('the server named no SHA-256');
    }
    if (have == null || meta['sha256'] != sha) {
      await _download(api, dir, sha, offered.size);
    }
    final next = File('${dir.path}/copy.new');
    await next.writeAsString(
      jsonEncode({'sha256': sha, 'at': _clock().toUtc().toIso8601String()}),
      flush: true,
    );
    await next.rename('${dir.path}/copy.json');
    await for (final f in dir.list()) {
      if (f.path.endsWith('.db') && !f.path.endsWith('$sha.db')) {
        await f.delete();
      }
    }
  }

  /// Streams to a .part file; it takes its name only when size and SHA-256
  /// are the ones offered.
  Future<void> _download(Api api, Directory dir, String sha, int size) async {
    final part = File('${dir.path}/new.part');
    final sink = part.openWrite();
    try {
      await sink.addStream(await api.legalFile(sha));
    } finally {
      await sink.close();
    }
    final got = await sha256.bind(part.openRead()).first;
    if (await part.length() != size || got.toString() != sha) {
      await part.delete();
      throw const FormatException('the legal copy came broken');
    }
    await part.rename('${dir.path}/$sha.db');
  }

  @override
  Future<List<Unit>> units(String question, {int k = 14}) async {
    try {
      final file = await _file();
      if (file == null) return const [];
      final db = sqlite3.open(file.path, mode: OpenMode.readOnly);
      try {
        final found = <String, Unit>{};
        for (final name in namedIn(question)) {
          for (final u in search(db, name, k: k)) {
            if (found.length < k) found[u.cite] = u;
          }
        }
        for (final u in search(db, question, k: k)) {
          if (found.length < k) found[u.cite] = u;
        }
        return [...found.values];
      } finally {
        db.close();
      }
    } on Exception {
      // A copy that cannot be read is no copy: the answer says so.
      return const [];
    }
  }
}

/// The units a sentence names ("co mówi art. 22p ust. 4 PIT?").
Iterable<String> namedIn(String q) => RegExp(
  r'(?:art\.?|§)\s*\d+[a-z]*(?:\s+(?:ust\.?|§)\s*\d+[a-z]*)?\s+'
  r'(?:PIT|VAT|OP|KKS|SUS|UOZ|PP|RYCZ|RMF-[\p{L}\d-]+|MP-[\p{L}-]+)'
  r'(?![\p{L}-])',
  unicode: true,
  caseSensitive: false,
).allMatches(q).map((m) => m[0]!);

/// The PC's search (db.ts): a unit by its name, else the words.
List<Unit> search(Database db, String q, {int k = 8}) {
  List<Unit> rows(String sql, List<Object?> args) => [
    for (final r in db.select(sql, args)) Unit.fromRow(r),
  ];
  final c = citeQuery(q);
  if (c != null) {
    final head = c.art.startsWith('§') ? c.art : 'art. ${c.art}';
    List<Unit> like(List<String> patterns) => rows(
      'SELECT * FROM units WHERE '
      '${_any(patterns.length, 'upper(cite) LIKE upper(?)')} ORDER BY id',
      patterns,
    );
    final ust = c.ust;
    var named = like(
      ust != null
          ? ['$head ${ust.startsWith('§') ? ust : 'ust. $ust'} ${c.act}%']
          : [
              '$head ${c.act}%',
              '$head ust. % ${c.act}%',
              '$head § % ${c.act}%',
            ],
    );
    // A short article is kept whole.
    if (named.isEmpty && ust != null) {
      named = like(['$head ${c.act}', '$head ${c.act} (cz. %)']);
    }
    if (named.isNotEmpty) return named.take(k > 40 ? k : 40).toList();
  }
  List<Unit> match(String words) => words.isEmpty
      ? const []
      : rows(
          'SELECT u.* FROM units_fts JOIN units u ON u.id = units_fts.rowid '
          'WHERE units_fts MATCH ? ORDER BY bm25(units_fts, 2.0, 1.0) LIMIT ?',
          [words, k],
        );
  final all = match(ftsQuery(q, 'AND'));
  if (all.length >= k) return all;
  final seen = {for (final u in all) u.cite};
  return [
    ...all,
    for (final u in match(ftsQuery(q)))
      if (!seen.contains(u.cite)) u,
  ].take(k).toList();
}

String _any(int n, String condition) => List.filled(n, condition).join(' OR ');
