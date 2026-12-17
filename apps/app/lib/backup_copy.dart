/// The phone's copy of the backup (docs/backup.md): when you open the app
/// on Wi-Fi, it fetches the PC's newest pack if its own copy is a week old or
/// from last month, into Documents/ksiegowosc. The packs are age-locked, so
/// the phone holds no key. It keeps [keep] packs. It also keeps [keyCopy],
/// the restore line locked with a passphrase, so a lost line can be found.
library;

import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/backup_copy_native.dart'
    if (dart.library.js_interop) 'package:ksiegowosc_app/backup_copy_web.dart'
    as impl;

const keep = 2;
const keyCopy = 'restore-line.age';
final _pack = RegExp(r'^(\d{4})(\d{2})(\d{2})T\d{6}Z\.tar\.zst\.age$');

DateTime? _day(String name) {
  final m = _pack.firstMatch(name);
  if (m == null) return null;
  return DateTime.utc(int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!));
}

/// Whether the phone should fetch [newest] (the PC's newest pack), given the
/// packs it has: none yet, a new month, or a week newer than its own.
bool shouldFetch(List<String> have, String newest) {
  final theirs = _day(newest);
  if (theirs == null || have.contains(newest)) return false;
  final mine = have.map(_day).nonNulls.toList()..sort();
  if (mine.isEmpty) return true;
  final last = mine.last;
  if (theirs.year != last.year || theirs.month != last.month) return true;
  return theirs.difference(last).inDays >= 7;
}

/// The packs to delete after a fetch: all but the [keep] newest.
List<String> toDrop(List<String> have) {
  final packs = have.where(_pack.hasMatch).toList()..sort();
  return packs.length <= keep ? [] : packs.sublist(0, packs.length - keep);
}

/// The phone's side: where packs go and whether the network is Wi-Fi.
abstract interface class PackStore {
  bool get supported;
  Future<bool> unmetered();
  Future<List<String>> names();
  Future<void> save(String name, Stream<List<int>> bytes);
  Future<void> delete(String name);

  /// A file's bytes, or null when the phone has no such file.
  Future<List<int>?> read(String name);

  /// Where the packs are, for the status line.
  Future<String> where();
}

PackStore platformPackStore() => impl.PlatformPackStore();

bool _same(List<int>? a, List<int> b) {
  if (a == null || a.length != b.length) return false;
  for (var i = 0; i < a.length; i++) {
    if (a[i] != b[i]) return false;
  }
  return true;
}

/// One check; returns a line for the screen, or null when nothing happened.
Future<String?> syncBackup(Api api, PackStore store) async {
  if (!store.supported || !await store.unmetered()) return null;
  final info = await api.backupInfo();
  if (info == null) return null;
  final said = <String>[];
  if (info.keyCopy) {
    // Under 1 KB: fetched each time, saved only when it changed.
    final got = [
      for (final chunk in await (await api.backupPack(keyCopy)).toList())
        ...chunk,
    ];
    if (!_same(await store.read(keyCopy), got)) {
      await store.save(keyCopy, Stream.value(got));
      said.add('Kopia linii odtwarzania (pod hasłem) zapisana na telefonie.');
    }
  }
  final have = await store.names();
  if (shouldFetch(have, info.name)) {
    await store.save(info.name, await api.backupPack(info.name));
    for (final n in toDrop([...have, info.name])) {
      await store.delete(n);
    }
    final mb = (info.size / 1e6).toStringAsFixed(0);
    final where = await store.where();
    said.add('Kopia zapasowa na telefonie: ${info.name} ($mb MB) w $where');
  }
  return said.isEmpty ? null : said.join('\n');
}
