// The phone's copy in memory (offline.dart's OfflineStore), for the tests.
import 'dart:typed_data';

import 'package:ksiegowosc_app/offline.dart';

class MemStore implements OfflineStore {
  final files = <String, Uint8List>{};
  final trimmed = <(String, int)>[];

  @override
  Future<Uint8List?> read(String name) async => files[name];

  @override
  Future<void> write(String name, List<int> bytes) async =>
      files[name] = Uint8List.fromList(bytes);

  @override
  Future<void> delete(String name) async => files.remove(name);

  @override
  Future<List<String>> names(String folder) async => [
    for (final n in files.keys)
      if (n.startsWith('$folder/')) n,
  ];

  @override
  Future<void> clear(String folder) async =>
      files.removeWhere((n, _) => n.startsWith('$folder/'));

  @override
  Future<void> trim(String folder, int max) async => trimmed.add((folder, max));
}
