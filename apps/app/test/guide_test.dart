// "Krok po kroku" on a step (guide.dart, ui/guide_screen.dart): the model and
// the screen, page by page, against the fake server.
import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/guide.dart';
import 'package:ksiegowosc_app/ui/guide_screen.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';
import 'fake_steps.dart';

void main() {
  test('Guide.fromJson: none, the pages, the parts and their kinds', () {
    expect(Guide.fromJson(null), isNull);
    expect(Guide.fromJson('x'), isNull);
    final g = Guide.fromJson(guideJson)!;
    expect(g.label, 'Krok po kroku');
    expect(
      [for (final p in g.pages) p.title],
      ['Otwórz wniosek', 'Zaloguj się', 'Ryczałt', 'Potem'],
    );
    final [a, _, m, last] = g.pages;
    expect(
      [a.shot, a.screen, a.links.single.url],
      ['ceidg-start', null, 'https://ceidg.test'],
    );
    expect(m.copies.single, (label: 'Data', value: '01-01-2027'));
    expect(m.screen, '16. Oświadczenie');
    expect(m.parts.last.kind, MockKind.text); // an unknown kind
    expect(
      [for (final p in m.parts) p.mark],
      [
        false, false, false, false, false, true, false, false, false, false, //
      ],
    );
    expect(
      [last.lines, last.parts, last.copies, last.links],
      [isEmpty, isEmpty, isEmpty, isEmpty],
    );
    final bare = Guide.fromJson(const {'label': 'L'})!;
    expect(bare.pages, isEmpty);
  });

  test('preloadShots asks for each photo once; a failed one again', () async {
    final asked = <String>[];
    final api = Api(
      Uri.parse('http://localhost:8787'),
      client: MockClient((r) async {
        asked.add(r.url.path);
        return r.url.path.endsWith('/ok')
            ? http.Response.bytes([1], 200)
            : http.Response('{}', 404);
      }),
    );
    final g = Guide.fromJson({
      'label': 'Krok po kroku',
      'pages': [
        {'title': 'a', 'lines': <Object?>[], 'shot': 'ok'},
        {'title': 'b', 'lines': <Object?>[], 'shot': 'bad'},
        {'title': 'c', 'lines': <Object?>[]},
      ],
    })!;
    preloadShots(api, g);
    await Future<void>.delayed(Duration.zero);
    preloadShots(api, g);
    await Future<void>.delayed(Duration.zero);
    expect(asked, ['/api/guides/ok', '/api/guides/bad', '/api/guides/bad']);
  });

  testWidgets('a step opens its guide: the photo, the one that fails, the '
      'schematic screen, copy, link, Wstecz, Dalej, Gotowe', (t) async {
    t.view.physicalSize = const Size(1000, 3000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final copied = <String>[], launched = <String>[];
    final m = t.binding.defaultBinaryMessenger
      ..setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') {
          copied.add(
            (call.arguments as Map<Object?, Object?>)['text']! as String,
          );
        }
        return null;
      })
      ..setMockMethodCallHandler(
        const MethodChannel('plugins.flutter.io/url_launcher'),
        (call) async {
          launched.add('${(call.arguments as Map)['url']}');
          return true;
        },
      );
    addTearDown(
      () => m.setMockMethodCallHandler(
        const MethodChannel('plugins.flutter.io/url_launcher'),
        null,
      ),
    );
    final s = FakeServer();
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: StepsScreen(
          api: Api(Uri.parse('http://localhost:8787'), client: s.client),
          path: '/api/year-end',
          title: 'Koniec roku',
          web: true,
          onSignedOut: () {},
        ),
      ),
    );
    await t.pumpAndSettle();
    await t.tap(find.text('Dziwny'));
    await t.pumpAndSettle();
    await t.tap(find.text('Krok po kroku'));
    await t.pumpAndSettle();

    expect(find.text('Krok 1 z 4'), findsOne);
    expect(find.text('Otwórz wniosek'), findsOne);
    expect(find.byType(Image), findsOne);
    expect(find.text('Wstecz'), findsOne);
    await t.tap(find.text('Wstecz')); // the first page: nothing to go back to
    await t.pumpAndSettle();
    expect(find.text('Krok 1 z 4'), findsOne);
    await t.tap(find.text('Zmień dane w CEIDG'));
    await t.pump();
    expect(launched, ['https://ceidg.test']);

    await t.tap(find.text('Dalej'));
    await t.pumpAndSettle();
    expect(find.text('Krok 2 z 4'), findsOne);
    expect(find.text('Brak'), findsOne);

    await t.tap(find.text('Dalej'));
    await t.pumpAndSettle();
    expect(find.text('16. Oświadczenie'), findsOne);
    expect(find.byKey(const ValueKey('mark')), findsOne);
    expect(
      find.descendant(
        of: find.byKey(const ValueKey('mark')),
        matching: find.text('Ryczałt'),
      ),
      findsOne,
    );
    // One of a few and yes or no are both a box with a tick.
    expect(find.byIcon(Icons.check_box), findsExactly(2));
    expect(find.byIcon(Icons.check_box_outline_blank), findsExactly(2));
    await t.tap(find.text('Wyślij')); // a picture: it does nothing
    await t.tap(find.text('Data: 01-01-2027'));
    await t.pump();
    expect(copied, ['01-01-2027']);
    expect(find.text('Skopiowano: Data'), findsOne);

    await t.tap(find.text('Wstecz'));
    await t.pumpAndSettle();
    expect(find.text('Krok 2 z 4'), findsOne);
    await t.tap(find.text('Dalej'));
    await t.pumpAndSettle();
    await t.tap(find.text('Dalej'));
    await t.pumpAndSettle();
    expect(find.text('Krok 4 z 4'), findsOne);
    expect(find.text('Dalej'), findsNothing);
    await t.tap(find.text('Gotowe'));
    await t.pumpAndSettle();
    expect(find.text('Krok 4 z 4'), findsNothing);
    expect(find.text('Dziwny'), findsOne);
    await expectWcagAaa(t);
  });
}
