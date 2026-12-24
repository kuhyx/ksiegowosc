import 'package:ksiegowosc_app/backup_copy.dart';

/// The page on the PC: the packs are on this PC already, so no copy.
class PlatformPackStore implements PackStore {
  @override
  bool get supported => false;

  @override
  Future<bool> unmetered() async => false;

  @override
  Future<List<String>> names() async => const [];

  @override
  Future<void> save(String name, Stream<List<int>> bytes) async {}

  @override
  Future<void> delete(String name) async {}

  @override
  Future<List<int>?> read(String name) async => null;

  @override
  Future<String> where() async => '';
}
