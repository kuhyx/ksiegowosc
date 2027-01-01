// Files downloaded in the in-app browser (web_download.dart, WebScreen's
// onDownload) and the step key that opens a site for them (browse_step.dart).
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:ksiegowosc_app/ui/web_screen.dart';
import 'package:ksiegowosc_app/web_download.dart';
import 'package:material_ui/material_ui.dart';
import 'package:webview_flutter_platform_interface/webview_flutter_platform_interface.dart';

import 'fake_server.dart';
import 'fake_store.dart';
import 'fake_web.dart';

import 'pages.dart';

final pdf = Uint8List.fromList(utf8.encode('%PDF-1.7 x'));
String msg(Map<String, Object?> m) => jsonEncode(m);

void main() {
  late FakeWeb web;
  setUp(() => WebViewPlatform.instance = web = FakeWeb());

  test('what counts as a download; the message read; the name kept', () {
    expect(
      [
        'blob:https://eus.test/1',
        'data:application/pdf;base64,AA',
        'https://eus.test/pit11.PDF',
        'https://eus.test/a.xml',
        'https://eus.test/dokumenty',
        '::nope',
      ].map(isDownload),
      [true, true, true, true, false, false],
    );
    expect(grabScript('blob:x'), contains('"blob:x"'));
    expect(downloadHook, contains('createObjectURL'));
    final f = Grabbed.parse(msg({'name': 'a.pdf', 'data': base64Encode(pdf)}));
    expect([(f as GrabbedFile).name, f.bytes], ['a.pdf', pdf]);
    final bare = Grabbed.parse(msg({'data': base64Encode(pdf)}));
    expect((bare as GrabbedFile).name, '');
    expect((Grabbed.parse(msg({'error': 'boom'})) as GrabFailed).why, 'boom');
    expect((Grabbed.parse(msg({'data': ''})) as GrabFailed).why, 'pusty plik');
    expect(Grabbed.parse('not json'), isA<GrabFailed>());

    final at = DateTime(2027, 2, 15, 9, 30, 5);
    final xml = Uint8List.fromList(utf8.encode('<?xml version="1.0"?>'));
    final other = Uint8List.fromList([1, 2, 3]);
    expect(keptName('PIT-11', 'a/b.pdf', pdf, at), 'PIT-11 a_b.pdf');
    expect(keptName('PIT-11', '', xml, at), 'PIT-11 2027-02-15T09-30-05.xml');
    expect(keptName('PIT-11', 'pit-11 X', pdf, at), 'pit-11 X.pdf');
    expect(keptName('PIT-11', 'raw', other, at), 'PIT-11 raw');
  });

  testWidgets('WebScreen with onDownload: the hook on each page, a download '
      'read in the page, its file kept, a failure said', (t) async {
    final got = <String>[];
    var fail = false;
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: WebScreen(
          url: 'https://eus.test/',
          onDownload: (name, bytes) async {
            if (fail) throw StateError('offline');
            got.add('$name ${bytes.length}');
            return 'Wysłane: $name.';
          },
        ),
      ),
    );
    await t.pumpAndSettle();
    final ch = web.page.channels[downloadChannel]!;
    web.nav.finished('https://eus.test/');
    await t.pump();
    expect(web.page.ran, [downloadHook]);
    final r = web.nav.request!;
    expect(
      await r(
        const NavigationRequest(url: 'https://eus.test/a', isMainFrame: true),
      ),
      NavigationDecision.navigate,
    );
    expect(
      await r(
        const NavigationRequest(
          url: 'blob:https://eus.test/1',
          isMainFrame: true,
        ),
      ),
      NavigationDecision.prevent,
    );
    expect(web.page.ran.last, grabScript('blob:https://eus.test/1'));

    ch.onMessageReceived(
      JavaScriptMessage(
        message: msg({'name': 'a.pdf', 'data': base64Encode(pdf)}),
      ),
    );
    await t.pumpAndSettle();
    expect(got, ['a.pdf 10']);
    expect(find.text('Wysłane: a.pdf.'), findsOne);

    fail = true;
    ch.onMessageReceived(
      JavaScriptMessage(
        message: msg({'name': 'b.pdf', 'data': base64Encode(pdf)}),
      ),
    );
    await t.pumpAndSettle();
    expect(find.text('Niewysłane: Bad state: offline'), findsOne);

    ch.onMessageReceived(JavaScriptMessage(message: msg({'error': 'gone'})));
    await t.pumpAndSettle();
    expect(find.text('Niepobrane: gone'), findsOne);

    web.page.jsFails = true; // a page gone: nothing breaks
    web.nav.finished('https://eus.test/');
    await t.pump();
    await toastGone(t);
    await expectWcagAaa(t);
  });

  Future<FakeServer> steps(
    WidgetTester t, {
    required bool web,
    MemStore? copy,
  }) async {
    t.view.physicalSize = const Size(1000, 3000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    launcher(() => true);
    final s = FakeServer();
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: StepsScreen(
          api: Api(
            Uri.parse('http://localhost:8787'),
            // With a copy (the phone), a file sent gets no answer.
            client: copy == null
                ? s.client
                : MockClient(
                    (r) async => r.url.path == '/api/files'
                        ? throw const SocketException('PC off')
                        : await http.Response.fromStream(
                            await s.client.send(
                              http.Request(r.method, r.url)
                                ..headers.addAll(r.headers)
                                ..bodyBytes = r.bodyBytes,
                            ),
                          ),
                  ),
            copy: copy,
          ),
          path: '/api/year-end',
          title: 'Koniec roku',
          web: web,
          onSignedOut: () {},
        ),
      ),
    );
    await t.pumpAndSettle();
    await t.tap(find.text('Dziwny'));
    await t.pumpAndSettle();
    await t.tap(find.text('Pobierz z e-Urzędu'));
    await t.pumpAndSettle();
    return s;
  }

  testWidgets('on the phone the step opens the site in the app, sends what '
      'you download, then asks the server', (t) async {
    final s = await steps(t, web: false);
    expect(web.page.loaded, Uri.parse('https://eus.test/'));
    web.page.channels[downloadChannel]!.onMessageReceived(
      JavaScriptMessage(
        message: msg({'name': 'x.pdf', 'data': base64Encode(pdf)}),
      ),
    );
    await t.pumpAndSettle();
    expect(find.text('Wysłane: z-telefonu/PIT-11 x.pdf.'), findsOne);
    expect(s.posts['/api/year-end/pit11'], isNull);
    await t.tap(find.byTooltip('Zamknij'));
    await t.pumpAndSettle();
    expect(s.posts['/api/year-end/pit11'], <String, Object?>{});
    expect(find.text('PIT-11 za 2026 wczytany.'), findsOne);
    await toastGone(t);
    await expectWcagAaa(t);
  });

  testWidgets('on the phone with the PC off, the file waits on the phone', (
    t,
  ) async {
    final copy = MemStore();
    await steps(t, web: false, copy: copy);
    web.page.channels[downloadChannel]!.onMessageReceived(
      JavaScriptMessage(
        message: msg({'name': 'x.pdf', 'data': base64Encode(pdf)}),
      ),
    );
    await t.pumpAndSettle();
    expect(find.text('Czeka: PIT-11 x.pdf.'), findsOne);
    expect(copy.files.keys.where((k) => k.startsWith('out/')), hasLength(2));
    await toastGone(t);
    await expectWcagAaa(t);
  });

  testWidgets('on the PC a tab opens, and Sprawdź asks the server; Anuluj '
      'does not', (t) async {
    final s = await steps(t, web: true);
    expect(find.text('Sprawdź'), findsOne);
    await expectWcagAaa(t);
    await t.tap(find.text('Anuluj'));
    await t.pumpAndSettle();
    expect(s.posts['/api/year-end/pit11'], isNull);
    await t.tap(find.text('Pobierz z e-Urzędu'));
    await t.pumpAndSettle();
    await t.tap(find.text('Sprawdź'));
    await t.pumpAndSettle();
    expect(s.posts['/api/year-end/pit11'], <String, Object?>{});
    await toastGone(t);
    await expectWcagAaa(t);
  });
}
