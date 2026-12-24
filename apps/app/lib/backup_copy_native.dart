import 'dart:io';

import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/backup_copy.dart';

/// Android: Backup.kt names the folder (Documents/ksiegowosc, or -2 when
/// another app's files are there; it stays when the app is removed; the
/// app's own folder if Android refuses)
/// and says whether the network is metered. The file goes in as .partial
/// and is renamed at the end, so a broken download never looks whole.
class PlatformPackStore implements PackStore {
  static const _channel = MethodChannel('ksiegowosc/backup');
  Directory? _dir;

  @override
  bool get supported => Platform.isAndroid;

  @override
  Future<bool> unmetered() async =>
      await _channel.invokeMethod<bool>('unmetered') ?? false;

  Future<Directory> _folder() async {
    final path = await _channel.invokeMethod<String>('dir');
    if (path == null) throw StateError('Android gave no folder.');
    return _dir ??= await Directory(path).create(recursive: true);
  }

  @override
  Future<List<String>> names() async {
    final d = await _folder();
    return [
      for (final f in d.listSync().whereType<File>()) f.uri.pathSegments.last,
    ].where((n) => !n.endsWith('.partial')).toList();
  }

  @override
  Future<void> save(String name, Stream<List<int>> bytes) async {
    final d = await _folder();
    final part = File('${d.path}/$name.partial');
    final sink = part.openWrite();
    try {
      await sink.addStream(bytes);
    } catch (_) {
      // Report the download's own error, not the closing sink's 'File closed'.
      await sink.close().catchError((_) {});
      rethrow;
    }
    await sink.close();
    await part.rename('${d.path}/$name');
  }

  @override
  Future<void> delete(String name) async {
    final f = File('${(await _folder()).path}/$name');
    if (f.existsSync()) await f.delete();
  }

  @override
  Future<List<int>?> read(String name) async {
    final f = File('${(await _folder()).path}/$name');
    return f.existsSync() ? await f.readAsBytes() : null;
  }

  @override
  Future<String> where() async => (await _folder()).path;
}
