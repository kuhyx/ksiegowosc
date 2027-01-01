// The invoice list: months as groups, the payment mark,
// search, the chips and the sort; and the helpers under it.
import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/ui/docs_screen.dart';
import 'package:ksiegowosc_app/ui/parts.dart';
import 'package:material_ui/material_ui.dart';

BookDoc doc(
  String number,
  String date,
  int net, {
  String party = 'Example Client Ltd',
  String? status,
  String? dueOn,
  String? ksef,
}) => BookDoc(
  number: number,
  date: date,
  party: party,
  country: 'PL',
  net: net,
  status: status,
  dueOn: dueOn,
  ksef: ksef,
);

final List<BookDoc> sales = [
  doc('1/10/2026', '2026-10-31', 500000, status: 'paid', ksef: 'K-1'),
  doc('1/11/2026', '2026-11-30', 900000, status: 'sent', dueOn: '2026-12-01'),
  doc('2/11/2026', '2026-11-02', 100000, status: 'sent', dueOn: '2026-12-31'),
  doc('3/11/2026', '2026-11-03', 200000, party: 'Other', status: 'sent'),
];

Future<void> show(WidgetTester t, Widget w) async {
  t.view.physicalSize = const Size(1000, 3000);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(MaterialApp(theme: buildDarkTheme(), home: w));
  await t.pumpAndSettle();
}

void main() {
  test('month names, days and groups', () {
    expect(monthTitle('2026-10-31'), 'PAŹDZIERNIK 2026');
    expect(monthShort('2026-02'), 'lut');
    expect(isoDay(DateTime(2026, 12, 9, 23, 59)), '2026-12-09');
    final g = byMonth(sales);
    expect(
      [for (final (m, ds) in g) '$m:${ds.length}'],
      ['2026-11:3', '2026-10:1'],
    );
    expect(g.first.$2.first.number, '1/11/2026');
  });

  test('payment marks, chips and search', () {
    const today = '2026-12-10';
    expect(
      [for (final d in sales) payState(d, today)],
      [PayState.paid, PayState.late, PayState.open, PayState.open],
    );
    expect(payState(doc('K/1', '2026-11-01', 1), today), PayState.unknown);
    expect(pick(sales, DocFilter.unpaid, '').length, 3);
    expect(pick(sales, DocFilter.ksef, '').single.number, '1/10/2026');
    expect(pick(sales, DocFilter.noKsef, '').length, 3);
    expect(pick(sales, DocFilter.all, ' other ').single.number, '3/11/2026');
    expect(pick(sales, DocFilter.all, 'k-1').single.number, '1/10/2026');
    // A slip finds it, and no search is ever empty.
    expect(pick(sales, DocFilter.all, 'ohter').single.number, '3/11/2026');
    expect(pick(sales, DocFilter.all, 'zzzzz'), isNotEmpty);
  });

  testWidgets('the list: groups, marks, search, chips, sort', (t) async {
    await show(
      t,
      DocsScreen(title: 'Przychody', docs: sales, today: '2026-12-10'),
    );
    expect(find.text('LISTOPAD 2026'), findsOneWidget);
    expect(find.text('PAŹDZIERNIK 2026'), findsOneWidget);
    expect(find.text('ZAPŁACONO'), findsOneWidget);
    expect(find.text('ZALEGŁE'), findsOneWidget);
    expect(find.text('NIEZAPŁACONE'), findsNWidgets(2));
    expect(find.byIcon(Icons.verified_outlined), findsOneWidget);

    await t.tap(find.text('Nieopłacone'));
    await t.pumpAndSettle();
    expect(find.text('ZAPŁACONO'), findsNothing);
    expect(find.text('PAŹDZIERNIK 2026'), findsNothing);

    await t.tap(find.text('Data')); // the sort key: now by sum
    await t.pumpAndSettle();
    expect(find.text('LISTOPAD 2026'), findsNothing);
    final y = [
      for (final n in ['1/11/2026', '3/11/2026', '2/11/2026'])
        t.getTopLeft(find.textContaining(n)).dy,
    ];
    expect(y, [...y]..sort());

    // a tap shows the invoice's details
    await t.tap(find.textContaining('3/11/2026'));
    await t.pumpAndSettle();
    expect(find.text('2026-11-03 · ✗ KSeF · nieopłacona'), findsOneWidget);
    expect(find.text('netto 2\u00a0000,00 zł'), findsOneWidget);
    await expectWcagAaa(t);
    await t.tapAt(const Offset(10, 10));
    await t.pumpAndSettle();

    await t.tap(find.text('Netto')); // back to by day
    await t.enterText(find.byType(TextField), 'nikt');
    await t.pumpAndSettle();
    // No such party: the closest invoice stays on the screen.
    expect(find.text('0 dokumentów'), findsNothing);
    expect(find.textContaining('/2026'), findsWidgets);
    await expectWcagAaa(t);
  });

  testWidgets('sales: "Nowa faktura" opens the form for the newest client', (
    t,
  ) async {
    await show(t, DocsScreen(title: 'Przychody', docs: sales, sales: true));
    await t.tap(find.widgetWithText(FloatingActionButton, 'Faktura'));
    await t.pumpAndSettle();
    expect(find.widgetWithText(ListTile, 'Nieznany'), findsOneWidget);
    expect(
      find.widgetWithText(TextField, 'Example Client Ltd'),
      findsOneWidget,
    );
    await expectWcagAaa(t);
  });

  testWidgets('costs: no paid chip, no marks', (t) async {
    await show(
      t,
      DocsScreen(title: 'Koszty', docs: [doc('K/1', '2026-11-01', 1)]),
    );
    expect(find.text('Nieopłacone'), findsNothing);
    expect(find.text('KSeF'), findsOneWidget);
    expect(find.text('ZAPŁACONO'), findsNothing);
    await expectWcagAaa(t);
  });

  testWidgets('a gain with its plus, bars at zero', (t) async {
    await show(
      t,
      const Scaffold(
        body: Column(
          children: [
            SmallSum(label: 'a', grosze: 150000, sign: true),
            SizedBox(
              height: 100,
              child: FitBody(minHeight: 9000, children: [Text('scrolls')]),
            ),
            SmallSum(label: 'b', grosze: -150000, sign: true, under: 'c'),
            Expanded(
              child: MonthBars(
                months: [
                  BookMonth(period: '2026-01', income: 0, costs: 0, gain: 0),
                ],
              ),
            ),
          ],
        ),
      ),
    );
    expect(find.textContaining('+ 1 500,00'), findsOneWidget);
    expect(find.textContaining('-1 500,00'), findsOneWidget);
    expect(find.text('sty'), findsOneWidget);
    await expectWcagAaa(t);
  });
}
