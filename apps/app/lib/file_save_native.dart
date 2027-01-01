import 'dart:io';

import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/on_pc.dart';

/// Android: the backup's folder (MainActivity.kt names it), sub folder
/// Dokumenty. Linux: Downloads, where a browser would put it. A file of the
/// same name is written over.
class PlatformFileSaver implements FileSaver {
  /// [downloads] stands in for the PC's folder (tests).
  new({this.downloads});

  final Directory? downloads;

  static const _channel = MethodChannel('ksiegowosc/backup');

  @override
  bool get supported => Platform.isAndroid || onLinux;

  @override
  Future<String> save(FirmFile f, Fetch fetch) async {
    final dir = await (onLinux ? _downloads() : _documents());
    await dir.create(recursive: true);
    final out = File('${dir.path}/${savedName(f)}');
    await out.writeAsBytes(await fetch(f.path()));
    return 'Zapisano: ${out.path}';
  }

  Future<Directory> _documents() async {
    final root = await _channel.invokeMethod<String>('dir');
    if (root == null) throw StateError('Android gave no folder.');
    return Directory('$root/Dokumenty');
  }

  /// The folder the desktop names, which may have any name or place.
  Future<Directory> _downloads() async {
    if (downloads case final d?) return d;
    final said = await Process.run('xdg-user-dir', const ['DOWNLOAD']);
    return Directory('${said.stdout}'.trim());
  }
}
