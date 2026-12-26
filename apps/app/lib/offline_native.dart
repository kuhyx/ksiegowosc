import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';
import 'package:ksiegowosc_app/offline.dart';

/// The copy in a folder: on Android the app's own no-backup folder, which
/// Session.kt names ('dir'). A file goes in as .part and is renamed at the
/// end, so a half-written one never reads as whole.
class DirStore implements OfflineStore {
  new(this._root);

  final Future<Directory> Function() _root;
  Directory? _dir;

  /// The last write of each file still on its way, in every store of the app.
  static final _writing = <String, Future<void>>{};

  Future<Directory> _at() async =>
      _dir ??= await (await _root()).create(recursive: true);

  Future<File> _file(String name) async => File('${(await _at()).path}/$name');

  @override
  Future<Uint8List?> read(String name) async {
    final f = await _file(name);
    return f.existsSync() ? await f.readAsBytes() : null;
  }

  /// Two writes of one file share its .part, so the later one waits: a
  /// screen and the prefetch may ask for the same answer at once.
  @override
  Future<void> write(String name, List<int> bytes) async {
    final f = await _file(name);
    final before = _writing[f.path];
    final mine = before == null
        ? _put(f, bytes)
        : before.then((_) => _put(f, bytes));
    final ended = mine.then<void>((_) {}, onError: (_) {});
    _writing[f.path] = ended;
    try {
      await mine;
    } finally {
      if (identical(_writing[f.path], ended)) {
        unawaited(_writing.remove(f.path));
      }
    }
  }

  static Future<void> _put(File f, List<int> bytes) async {
    await f.parent.create(recursive: true);
    final part = File('${f.path}.part');
    await part.writeAsBytes(bytes, flush: true);
    await part.rename(f.path);
  }

  @override
  Future<void> delete(String name) async {
    final f = await _file(name);
    if (f.existsSync()) await f.delete();
  }

  List<File> _files(Directory d) => d.existsSync()
      ? [
          for (final f in d.listSync().whereType<File>())
            if (!f.path.endsWith('.part')) f,
        ]
      : [];

  @override
  Future<List<String>> names(String folder) async => [
    for (final f in _files(Directory('${(await _at()).path}/$folder')))
      '$folder/${f.uri.pathSegments.last}',
  ];

  @override
  Future<void> clear(String folder) async {
    final d = Directory('${(await _at()).path}/$folder');
    if (d.existsSync()) await d.delete(recursive: true);
  }

  @override
  Future<void> trim(String folder, int max) async {
    final files = [
      for (final f in _files(Directory('${(await _at()).path}/$folder')))
        (f, f.statSync()),
    ]..sort((a, b) => a.$2.modified.compareTo(b.$2.modified));
    var total = files.fold<int>(0, (s, f) => s + f.$2.size);
    for (final (f, st) in files) {
      if (total <= max) break;
      await f.delete();
      total -= st.size;
    }
  }
}

const _session = MethodChannel('ksiegowosc/session');
const _backup = MethodChannel('ksiegowosc/backup');

/// The phone's copy, in the folder Session.kt names; none off Android
/// ([android] stands in for the platform check in tests).
OfflineStore? platformCopy({bool? android}) =>
    (android ?? Platform.isAndroid) ? DirStore(_channelDir) : null;

Future<Directory> _channelDir() async {
  final path = await _session.invokeMethod<String>('dir');
  if (path == null) throw StateError('Android gave no folder.');
  return Directory(path);
}

/// On Android, gives up on a PC that does not answer in 8 s (the PC off:
/// no answer at all), so the copy shows soon; elsewhere package:http's own.
http.Client platformClient({bool? android}) => (android ?? Platform.isAndroid)
    ? IOClient(HttpClient()..connectionTimeout = const Duration(seconds: 8))
    : http.Client();

/// Whether the phone has a network at all (Backup.kt "online"); null when
/// Android does not say.
Future<bool?> phoneNetwork() async {
  try {
    return await _backup.invokeMethod<bool>('online');
  } on MissingPluginException {
    return null;
  } on PlatformException {
    return null;
  }
}
