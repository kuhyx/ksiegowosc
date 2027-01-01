// "Formularz PDF" on the PIT-36 preview: the PDF made on the server, what to
// know about it, then the PDF itself; an error or a lost session.
import 'dart:async';
import 'dart:convert';

import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/ui/pit36_pdf.dart';
import 'package:material_ui/material_ui.dart';

import 'files_test.dart' show png;

const _file = {
  'folder': 'firma',
  'label': 'Dokumenty firmy',
  'name': 'PIT-36-2026-podglad.pdf',
  'size': 100000,
  'date': '2026-12-05',
  'pages': 12,
};

Api _api(
  http.Response Function() answer,
  List<String> paths, {
  Completer<void>? wait,
}) => Api(
  Uri.parse('http://localhost:8787'),
  client: MockClient((req) async {
    paths.add('${req.method} ${req.url.path}');
    if (req.url.path == '/api/pit36/pdf') {
      await wait?.future;
      return answer();
    }
    return http.Response.bytes(png, 200);
  }),
);

http.Response _json(Object j, [int status = 200]) => http.Response(
  jsonEncode(j),
  status,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

Future<void> _show(WidgetTester t, Api api, VoidCallback out) => t.pumpWidget(
  MaterialApp(
    theme: buildLightTheme(),
    darkTheme: buildDarkTheme(),
    home: AppPage(
      actions: [Pit36PdfButton(api: api, onSignedOut: out)],
      body: const SizedBox.shrink(),
    ),
  ),
);

void main() {
  testWidgets('made: a spinner, then what to know, then the PDF page by page', (
    t,
  ) async {
    final paths = <String>[];
    final wait = Completer<void>();
    final api = _api(
      () => _json({
        'file': _file,
        'notes': ['Na formularzu PIT-36(32).', 'Podpis jest Twój.'],
      }),
      paths,
      wait: wait,
    );
    await _show(t, api, () {});
    await t.tap(find.byTooltip('Formularz'));
    await t.pump();
    expect(find.byType(AppProgress), findsOneWidget);
    wait.complete();
    await t.pumpAndSettle();
    expect(find.text('PIT-36'), findsOneWidget);
    expect(find.text('Zapisano: PIT-36-2026-podglad.pdf'), findsOneWidget);
    expect(find.text('• Na formularzu PIT-36(32).'), findsOneWidget);
    await expectWcagAaa(t);
    await t.tap(find.text('Zamknij'));
    await t.pumpAndSettle();
    expect(find.text('PIT-36'), findsNothing);
    expect(find.byTooltip('Formularz'), findsOneWidget);

    await t.tap(find.byTooltip('Formularz'));
    await t.pumpAndSettle();
    await t.tap(find.text('Otwórz'));
    await t.pumpAndSettle();
    expect(find.text('Strona 1 z 12'), findsOneWidget);
    expect(paths, [
      'POST /api/pit36/pdf',
      'POST /api/pit36/pdf',
      'GET /api/files/firma/PIT-36-2026-podglad.pdf/page/1',
      'GET /api/files/firma/PIT-36-2026-podglad.pdf/page/2', // ahead
    ]);
    await expectWcagAaa(t);
  });

  testWidgets('no notes: just where the file is', (t) async {
    await _show(t, _api(() => _json({'file': _file}), []), () {});
    await t.tap(find.byTooltip('Formularz'));
    await t.pumpAndSettle();
    expect(find.textContaining('• '), findsNothing);
    expect(find.text('Otwórz'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets("the server's error; a lost session signs out", (t) async {
    var out = 0;
    await _show(
      t,
      _api(() => _json({'error': 'Nie udało się wypełnić druku: x'}, 502), []),
      () => out++,
    );
    await t.tap(find.byTooltip('Formularz'));
    await t.pumpAndSettle();
    expect(find.text('Błąd: Nie udało się wypełnić druku: x'), findsOneWidget);
    expect(out, 0);
    await _show(t, _api(() => _json({}, 401), []), () => out++);
    await t.tap(find.byTooltip('Formularz'));
    await t.pumpAndSettle();
    expect(out, 1);
    await expectWcagAaa(t);
  });
}
