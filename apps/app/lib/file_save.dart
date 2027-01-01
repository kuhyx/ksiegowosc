/// Saving one of the firm's files where you can open it in another app: on
/// the PC (the web page) the browser downloads it; on the phone it goes to
/// Documents/ksiegowosc/Dokumenty, next to the backup copy.
library;

import 'package:ksiegowosc_app/file_save_native.dart'
    if (dart.library.js_interop) 'package:ksiegowosc_app/file_save_web.dart'
    as impl;
import 'package:ksiegowosc_app/files.dart';

/// Gets [FirmFile]'s bytes from the server for the phone's copy.
typedef Fetch = Future<List<int>> Function(String path);

abstract interface class FileSaver {
  bool get supported;

  /// Saves [f] and gives the line to show: where it went.
  Future<String> save(FirmFile f, Fetch fetch);
}

FileSaver platformFileSaver() => impl.PlatformFileSaver();

/// The name of the copy: its subfolder joined in, so the many `upo.xml`
/// files do not land on one another (`2026-10/upo.xml` -> `2026-10_upo.xml`).
String savedName(FirmFile f) => f.name.replaceAll('/', '_');

/// A file that a step gives (steps.dart), in one of the PC's folders.
typedef StepFile = ({String label, String folder, String file});

/// Saves a step's file with [saver] (the platform's own by default); the line
/// to show: where it went, or why it did not.
Future<String> saveStepFile(StepFile f, Fetch fetch, [FileSaver? saver]) async {
  final file = FirmFile(
    folder: f.folder,
    label: f.label,
    name: f.file,
    size: 0,
    date: '',
  );
  try {
    return await (saver ?? platformFileSaver()).save(file, fetch);
  } on Object catch (e) {
    return 'Nie udało się zapisać: $e';
  }
}
