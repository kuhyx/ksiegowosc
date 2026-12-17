// "Co się bardziej opłaca" against a fake server. The first answer is the
// real server's for 15,000 zł a month and 433.47 zł of social ZUS in 2027
// (apps/server/src/forms-route.ts; hand-checked break-even 33,469 zł and
// 42,686 zł).
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/forms.dart';
import 'package:ksiegowosc_app/ui/forms_screen.dart';
import 'package:material_ui/material_ui.dart';

const real = '''
{"year":2027,"per":"month","revenue":18000000,"costs":0,"social":520164,"rate":12,"rates":[17,15,14,12.5,12,10,8.5,5.5,3,2],
"forms":[
{"form":"ryczalt12","tax":2037800,"health":996696,"total":3034496,"label":"Ryczałt (12%)","onHand":14445340},
{"form":"liniowy","tax":3158400,"health":856512,"total":4014912,"label":"Liniowy (19%)","onHand":13464924},
{"form":"skala","tax":2833500,"health":1573185,"total":4406685,"label":"Skala (12% i 32%)","onHand":13073151}],
"breakEven":{"skala":3346900,"liniowy":4268600},
"notes":["Koszty nie zmniejszają ryczałtu."]}
''';

Map<String, Object?> realJson() => jsonDecode(real) as Map<String, Object?>;

void main() {
  test('the answer: sums in grosze, rates as numbers, cheapest first', () {
    final a = FormsAnswer.fromJson(realJson());
    expect(a.year, 2027);
    expect(a.per, 'month');
    expect(a.revenue, 18000000);
    expect(a.costs, 0);
    expect(a.social, 520164);
    expect(a.rate, 12);
    expect(a.rates, contains(8.5));
    expect(a.forms.map((f) => f.form), ['ryczalt12', 'liniowy', 'skala']);
    expect(a.forms.first.onHand, 14445340);
    expect(a.forms.first.tax + a.forms.first.health, a.forms.first.total);
    expect(a.breakEvenSkala, 3346900);
    expect(a.breakEvenLiniowy, 4268600);
    expect(a.notes, ['Koszty nie zmniejszają ryczałtu.']);
    final none = realJson()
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
      final j = realJson();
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
        home: FormsScreen(api: api, onSignedOut: () => out++),
      ),
    );
    await t.pumpAndSettle();
    expect(asked.first, {'per': 'month'});
    expect(find.text('Najtaniej'), findsOneWidget);
    expect(find.text('Ryczałt (12%)'), findsOneWidget);
    expect(find.textContaining('domyślnie 15\u00a0000,00 zł'), findsOneWidget);
    // 144,453.40 zł a year na rękę on ryczałt; per month 12,037.78 zł.
    expect(find.text('12\u00a0037,78 zł'), findsOneWidget);
    expect(find.text('na miesiąc'), findsOneWidget);
    expect(
      find.textContaining('33\u00a0469,00 zł kosztów rocznie'),
      findsOneWidget,
    );
    expect(
      find.textContaining('42\u00a0686,00 zł kosztów rocznie'),
      findsOneWidget,
    );
    expect(find.text('Koszty nie zmniejszają ryczałtu.'), findsOneWidget);

    await t.tap(find.text('Rocznie'));
    await t.pumpAndSettle();
    expect(find.textContaining('zł na rok'), findsNWidgets(3));
    await t.tap(find.text('Ryczałt 12%'));
    await t.pumpAndSettle();
    await t.tap(find.text('Ryczałt 8,5%').last);
    await t.pumpAndSettle();
    await t.tap(find.text('Rok 2027'));
    await t.pumpAndSettle();
    await t.tap(find.text('Rok 2027').last);
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField).at(0), '180 000,00');
    await t.enterText(find.byType(TextField).at(1), '1000');
    await t.enterText(find.byType(TextField).at(2), '');
    await t.tap(find.text('Policz'));
    await t.pumpAndSettle();
    expect(asked.last, {
      'year': '2027',
      'per': 'year',
      'revenue': '180000.00',
      'costs': '1000',
      'rate': '8.5',
    });
    expect(find.textContaining('już przy obecnych danych'), findsOneWidget);
    expect(find.textContaining('żadnymi kosztami'), findsOneWidget);
    expect(find.text('na rok'), findsOneWidget);
    expect(find.text('144\u00a0453,40 zł'), findsOneWidget);
    expect(out, 0);
  });

  testWidgets('a lost session sends you back', (t) async {
    final api = Api(
      Uri.parse('http://localhost:8787'),
      client: MockClient((_) async => http.Response('{"error":"x"}', 401)),
    );
    var out = 0;
    await t.pumpWidget(
      MaterialApp(
        home: FormsScreen(api: api, onSignedOut: () => out++),
      ),
    );
    await t.pumpAndSettle();
    expect(out, 1);
  });
}
