import 'dart:async';
import 'dart:js_interop';
import 'dart:typed_data';

import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/site_app.dart' show siteApp;
import 'package:web/web.dart' as web;

/// The page on the PC: a link to the file with `download` set, clicked; the
/// browser sends the session cookie itself and puts the file in Pobrane.
class PlatformFileSaver implements FileSaver {
  /// [inPage]: the browser build, whose server has no address to link to, so
  /// the bytes are fetched and linked as a blob.
  new({this.inPage = siteApp});

  final bool inPage;

  @override
  bool get supported => true;

  @override
  Future<String> save(FirmFile f, Fetch fetch) async {
    var href = f.path();
    if (inPage) {
      final bytes = Uint8List.fromList(await fetch(href));
      href = web.URL.createObjectURL(web.Blob([bytes.toJS].toJS));
      // Not at once: the browser may still be reading it.
      Timer(const Duration(seconds: 10), () => web.URL.revokeObjectURL(href));
    }
    final a = web.HTMLAnchorElement()
      ..href = href
      ..download = savedName(f);
    web.document.body!.append(a);
    a
      ..click()
      ..remove();
    return 'Pobrano: ${savedName(f)} (folder Pobrane)';
  }
}
