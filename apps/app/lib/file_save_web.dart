import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:web/web.dart' as web;

/// The page on the PC: a link to the file with `download` set, clicked; the
/// browser sends the session cookie itself and puts the file in Pobrane.
class PlatformFileSaver implements FileSaver {
  @override
  bool get supported => true;

  @override
  Future<String> save(FirmFile f, Fetch fetch) async {
    final a = web.HTMLAnchorElement()
      ..href = f.path()
      ..download = savedName(f);
    web.document.body!.append(a);
    a
      ..click()
      ..remove();
    return 'Pobrano: ${savedName(f)} (folder Pobrane)';
  }
}
