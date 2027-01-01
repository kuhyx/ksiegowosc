// A row of Terminy opened as its steps: the file, the page, the transfer, and
// the list loaded again when you come back from another app.
import 'dart:async';
import 'dart:convert';

import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';
import 'pages.dart';

class _Saver implements FileSaver {
  final saved = <String>[];
  bool fail = false;

  @override
  bool get supported => true;

  @override
  Future<String> save(FirmFile f, Fetch fetch) async {
    if (fail) throw StateError('pełny dysk');
    saved.add('${f.folder}/${f.name}');
    return 'Zapisano ${savedName(f)}';
  }
}

void main() {
  testWidgets('a row of Terminy: the file saved to the phone, or why not, the '
      'page, the transfer ready to copy', (t) async {
    final s = FakeServer()..signedIn = true;
    final saver = _Saver();
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: StepsScreen(
          api: Api(Uri.parse('http://localhost:8787'), client: s.client),
          path: '/api/due/steps?kind=JPK_V7M&date=2026-12-28',
          title: 'JPK_V7M 11/2026',
          onSignedOut: () {},
          saver: saver,
          today: () => DateTime(2026, 12, 7),
        ),
      ),
    );
    await t.pumpAndSettle();
    await t.tap(find.text('Pobierz plik JPK'));
    await t.pumpAndSettle();
    expect(saver.saved, ['firma/jpk.xml']);
    expect(find.text('Zapisano jpk.xml'), findsOne);
    saver.fail = true;
    await t.tap(find.text('Pobierz plik JPK'));
    await t.pumpAndSettle();
    expect(find.textContaining('Nie udało się zapisać'), findsOne);

    await t.tap(find.text('Zapłać VAT: 123,00 zł'));
    await t.pumpAndSettle();
    expect(find.textContaining('Mikrorachunek'), findsOne);
    expect(find.textContaining('za 21 dni'), findsOne);
    expect(find.byTooltip('Kopiuj: Konto'), findsOne);
    await toastGone(t);
    await expectWcagAaa(t);
  });

  testWidgets('a row open while you send the e-mail in another app: back '
      'here it loads again, the old list showing till then', (t) async {
    var asked = 0;
    final second = Completer<http.Response>();
    http.Response answer(String state) => http.Response(
      jsonEncode({
        'title': 'JPK',
        'intro': '',
        'steps': [
          {
            'title': 'Odeślij UPO',
            'state': state,
            'lines': [if (state == 'done') 'Biuro ma UPO' else 'Mam UPO'],
          },
        ],
        'warnings': <String>[],
        'source': '',
      }),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: StepsScreen(
          api: Api(
            Uri.parse('http://localhost:8787'),
            client: MockClient(
              (_) async => ++asked == 1 ? answer('todo') : await second.future,
            ),
          ),
          path: '/api/due/steps?kind=JPK_V7M&date=2026-12-28',
          title: 'JPK_V7M 11/2026',
          onSignedOut: () {},
        ),
      ),
    );
    await t.pumpAndSettle();
    expect(find.text('Mam UPO'), findsOne);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    expect(asked, 1);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pump();
    expect(asked, 2);
    expect(find.text('Mam UPO'), findsOne);
    second.complete(answer('done'));
    await t.pumpAndSettle();
    expect(find.text('Mam UPO'), findsNothing);
    expect(find.byIcon(Icons.check_circle), findsOne);
    await expectWcagAaa(t);
  });
}
