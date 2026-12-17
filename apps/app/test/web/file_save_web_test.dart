// The PC's download (lib/file_save_web.dart) runs only in a browser:
//   CHROME_EXECUTABLE=<chromium> flutter test --platform chrome test/web
// A clicked link with `download` set starts the download; the link is gone
// after.
@TestOn('browser')
library;

import 'dart:js_interop';

import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:web/web.dart' as web;

void main() {
  test('a link to the file, clicked, then removed', () async {
    const f = FirmFile(
      folder: 'upo',
      label: 'UPO',
      name: '2026-10/upo.pdf',
      size: 1,
      date: '2026-12-01',
    );
    final s = platformFileSaver();
    expect(s.supported, isTrue);
    final clicked = <String>[];
    web.document.addEventListener(
      'click',
      ((web.Event e) {
        final a = e.target! as web.HTMLAnchorElement;
        clicked.add('${a.download} ${Uri.parse(a.href).path}');
        e.preventDefault();
      }).toJS,
    );
    expect(
      await s.save(f, (p) async => fail('the browser fetches it')),
      'Pobrano: 2026-10_upo.pdf (folder Pobrane)',
    );
    expect(clicked, ['2026-10_upo.pdf /api/files/upo/2026-10%2Fupo.pdf']);
    expect(web.document.querySelectorAll('a').length, 0);
  });
}
