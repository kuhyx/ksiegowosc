/// "Dokumenty firmy": the firm's own files on the PC (`/api/files`), and
/// picking a file on the phone to send there (Android's own chooser,
/// Files.kt). The web page on the PC sends nothing: the files are there.
library;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// One file in one of the PC's folders.
class FirmFile {
  const new({
    required this.folder,
    required this.label,
    required this.name,
    required this.size,
    required this.date,
    this.pages,
  });

  factory fromJson(Map<String, Object?> j) => FirmFile(
    folder: '${j['folder']}',
    label: '${j['label']}',
    name: '${j['name']}',
    size: (j['size']! as num).toInt(),
    date: '${j['date']}',
    pages: (j['pages'] as num?)?.toInt(),
  );

  /// The folder's key in the URL, and its name on screen.
  final String folder;
  final String label;
  final String name;
  final int size;
  final String date;

  /// A PDF's page count; null for other files (or a PDF poppler can't read).
  final int? pages;

  /// The file's own name, and the subfolder it sits in ('' when none).
  String get base => name.substring(name.lastIndexOf('/') + 1);
  String get dir =>
      name.contains('/') ? name.substring(0, name.lastIndexOf('/')) : '';

  String get ext => name.contains('.')
      ? name.substring(name.lastIndexOf('.') + 1).toLowerCase()
      : '';
  bool get image => const {'png', 'jpg', 'jpeg', 'webp'}.contains(ext);
  bool get text => const {'txt', 'xml', 'json', 'csv', 'md'}.contains(ext);

  /// The path of the file, or of one PDF page drawn as a JPEG.
  String path([int? page]) =>
      '/api/files/${Uri.encodeComponent(folder)}/${Uri.encodeComponent(name)}'
      '${page == null ? '' : '/page/$page'}';
}

/// 1 plik, 2 pliki, 5 plików, 22 pliki, 12 plików.
String filesCount(int n) {
  if (n == 1) return '1 plik';
  final few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14);
  return '$n ${few ? 'pliki' : 'plików'}';
}

/// 2048 -> "2 KB"; under 1 KB in bytes, from 1 MB in MB.
String sizeLabel(int bytes) => bytes < 1024
    ? '$bytes B'
    : bytes < 1024 * 1024
    ? '${(bytes / 1024).round()} KB'
    : '${(bytes / 1024 / 1024).toStringAsFixed(1)} MB';

/// A file the phone picked: its name and its bytes.
typedef Picked = ({String name, Uint8List bytes});

/// Android's file chooser over the 'ksiegowosc/files' channel.
class FilePicker {
  /// [android] stands in for the platform check (tests).
  new({bool? android})
    : supported =
          android ??
          (!kIsWeb && defaultTargetPlatform == TargetPlatform.android);

  static const _channel = MethodChannel('ksiegowosc/files');

  final bool supported;

  /// The picked file, or null when you backed out.
  Future<Picked?> pick() async {
    final r = await _channel.invokeMapMethod<String, Object?>('pick');
    if (r == null) return null;
    return (name: '${r['name']}', bytes: r['bytes']! as Uint8List);
  }
}
