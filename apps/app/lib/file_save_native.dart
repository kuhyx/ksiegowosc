import 'dart:io';

import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';

/// Android: the backup's folder (MainActivity.kt names it), sub folder
/// Dokumenty; a file of the same name is written over.
class PlatformFileSaver implements FileSaver {
  static const _channel = MethodChannel('ksiegowosc/backup');

  @override
  bool get supported => Platform.isAndroid;

  @override
  Future<String> save(FirmFile f, Fetch fetch) async {
    final root = await _channel.invokeMethod<String>('dir');
    if (root == null) throw StateError('Android gave no folder.');
    final dir = await Directory('$root/Dokumenty').create(recursive: true);
    final out = File('${dir.path}/${savedName(f)}');
    await out.writeAsBytes(await fetch(f.path()));
    return 'Zapisano w telefonie: ${out.path}';
  }
}
