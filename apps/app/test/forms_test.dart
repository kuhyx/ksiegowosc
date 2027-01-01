// "Co się bardziej opłaca" against a fake server. The first answer is the
// server's own for 20,000 zł a month and 433.47 zł of social ZUS in 2027
// (apps/server/src/forms-route.ts; hand-checked break-even 75,909 zł and
// 71,339 zł).
import 'dart:convert';

import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/forms.dart';
import 'package:ksiegowosc_app/ui/forms_screen.dart';
import 'package:material_ui/material_ui.dart';

const answer = '''
{"year":2027,"per":"month","revenue":24000000,"costs":0,"social":520164,"rate":12,"rates":[17,15,14,12.5,12,10,8.5,5.5,3,2],
"forms":[
{"form":"ryczalt12","tax":2757800,"health":996696,"total":3754496,"label":"Ryczałt (12%)","onHand":19725340},
{"form":"liniowy","tax":4242600,"health":1150512,"total":5393112,"label":"Liniowy (19%)","onHand":18086724},
{"form":"skala","tax":4753500,"health":2113185,"total":6866685,"label":"Skala (12% i 32%)","onHand":16613151}],
"breakEven":{"skala":7590900,"liniowy":7133900},
"notes":["Koszty nie zmniejszają ryczałtu."]}
''';

Map<String, Object?> answerJson() => jsonDecode(answer) as Map<String, Object?>;

void main() {
  test('the answer: sums in grosze, rates as numbers, cheapest first', () {
    final a = FormsAnswer.fromJson(answerJson());
    expect(a.year, 2027);
    expect(a.per, 'month');
    expect(a.revenue, 24000000);
    expect(a.costs, 0);
    expect(a.social, 520164);
    expect(a.rate, 12);
    expect(a.rates, contains(8.5));
    expect(a.forms.map((f) => f.form), ['ryczalt12', 'liniowy', 'skala']);
    expect(a.forms.first.onHand, 19725340);
    expect(a.forms.first.tax + a.forms.first.health, a.forms.first.total);
    expect(a.breakEvenSkala, 7590900);
    expect(a.breakEvenLiniowy, 7133900);
    expect(a.notes, ['Koszty nie zmniejszają ryczałtu.']);
    final none = answerJson()
      ..remove('breakEven')
      ..remove('notes');
    final b = FormsAnswer.fromJson(none);
    expect(b.breakEvenSkala, isNull);
    expect(b.notes, isEmpty);
  });

  test('rate labels and typed sums', () {
    expect(rateLabel(12), '12');
    expect(rateLabel(8.5), '8,5');
    expect(zlotyQuery('7 500,50 zł'), '7500.50');
    expect(zlotyQuery('7 500'), '7500');
    expect(zlotyQuery(''), '');
  });

  testWidgets('defaults, then typed sums per year at 8.5% for 2027', (t) async {
    t.view.physicalSize = const Size(1000, 3000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final asked = <Map<String, String>>[];
    final client = MockClient((req) async {
      asked.add(req.url.queryParameters);
      final j = answerJson();
      if (req.url.queryParameters['rate'] == '8.5') {
        j['rate'] = 8.5;
        j['per'] = 'year';
        j['breakEven'] = {'skala': 0, 'liniowy': null};
      }
      return http.Response.bytes(
        utf8.encode(jsonEncode(j)),
        200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      );
    });
    final api = Api(Uri.parse('http://localhost:8787'), client: client);
    var out = 0;
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: FormsScreen(api: api, onSignedOut: () => out++),
      ),
    );
    await t.pumpAndSettle();
    expect(asked.first, {'per': 'month'});
    expect(find.text('Najtaniej'), findsOneWidget);
    expect(find.text('Ryczałt (12%)'), findsOneWidget);
    expect(find.textContaining('domyślnie 20\u00a0000,00 zł'), findsOneWidget);
    // 197,253.40 zł a year na rękę on ryczałt; per month 16,437.78 zł.
    expect(find.text('16\u00a0437,78 zł'), findsOneWidget);
    // The unit: once over the table, once after each of the three fields.
    Finder inTable(String text) =>
        find.descendant(of: find.byType(Table), matching: find.text(text));
    expect(inTable('zł/mies.'), findsOneWidget);
    expect(find.text('zł/mies.'), findsNWidgets(4));
    expect(
      find.text('Skala ≥ 75\u00a0909,00 zł/rok · 6\u00a0325,75 zł/mies.'),
      findsOneWidget,
    );
    expect(
      find.text('Liniowy ≥ 71\u00a0339,00 zł/rok · 5\u00a0944,91 zł/mies.'),
      findsOneWidget,
    );
    expect(find.text('Koszty nie zmniejszają ryczałtu.'), findsOneWidget);

    await t.tap(find.text('Rocznie'));
    await t.pumpAndSettle();
    expect(find.text('zł/rok', skipOffstage: false), findsNWidgets(4));
    await t.tap(find.byType(AppMenuField<double>));
    await t.pumpAndSettle();
    await t.tap(find.text('Ryczałt 8,5%').last);
    await t.pumpAndSettle();
    await t.tap(find.byType(AppMenuField<int>));
    await t.pumpAndSettle();
    await t.tap(find.text('Rok 2027').last);
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField).at(0), '240 000,00');
    await t.enterText(find.byType(TextField).at(1), '1000');
    await t.enterText(find.byType(TextField).at(2), '');
    await t.tap(find.text('Policz'));
    await t.pumpAndSettle();
    expect(asked.last, {
      'year': '2027',
      'per': 'year',
      'revenue': '240000.00',
      'costs': '1000',
      'rate': '8.5',
    });
    expect(find.text('Skala ≥ 0,00 zł/rok · 0,00 zł/mies.'), findsOneWidget);
    expect(find.text('Liniowy: —'), findsOneWidget);
    expect(inTable('zł/rok'), findsOneWidget);
    expect(find.text('197\u00a0253,40 zł'), findsOneWidget);
    expect(out, 0);
    await expectWcagAaa(t);
  });

  testWidgets('a lost session sends you back', (t) async {
    final api = Api(
      Uri.parse('http://localhost:8787'),
      client: MockClient((_) async => http.Response('{"error":"x"}', 401)),
    );
    var out = 0;
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: FormsScreen(api: api, onSignedOut: () => out++),
      ),
    );
    await t.pumpAndSettle();
    expect(out, 1);
    await expectWcagAaa(t);
  });
}
