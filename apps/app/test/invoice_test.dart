// "Nowa faktura" and "Wystaw podobną": the form taken over from a past
// sale, the sums, the dates; one sale's page; and the parsers under them.
import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/ui/docs_screen.dart';
import 'package:ksiegowosc_app/ui/invoice_draft_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'pages.dart';

InvoiceCopy copy({String unit = 'szt.', String vat = 'np', String? street}) =>
    InvoiceCopy.fromJson({
      'client': {
        'name': 'Example Client Ltd',
        'street': street ?? '1 Main St',
        'postCode': 'N1 1AA',
        'city': 'London',
        'country': 'GB',
        'taxId': '111111111',
      },
      'lines': [
        {
          'name': 'Consulting services',
          'unit': unit,
          'quantity': 2,
          'unitNet': 150000,
          'vat': vat,
        },
        null,
      ],
      'currency': 'PLN',
      'saleType': 'service',
      'paymentDays': 14,
      'issued': '2026-11-30',
      'sold': '2026-11-29',
    });

BookDoc sale({InvoiceCopy? c, String? status, String? dueOn}) => BookDoc(
  number: '1/11/2026',
  date: '2026-11-30',
  party: 'Example Client Ltd',
  country: 'GB',
  net: 300000,
  status: status,
  dueOn: dueOn,
  copy: c,
);

Future<void> show(WidgetTester t, Widget w) async {
  t.view.physicalSize = const Size(1000, 3000);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(const SizedBox()); // a fresh state each time
  await t.pumpWidget(MaterialApp(theme: buildDarkTheme(), home: w));
  await t.pumpAndSettle();
}

void main() {
  test('parseZl, parseDay, zl', () {
    expect(parseZl('1 234,5'), 123450);
    expect(parseZl('12'), 1200);
    expect(parseZl('1.234'), isNull);
    expect(parseZl('abc'), isNull);
    expect(parseDay('1.12.2026'), '2026-12-01');
    expect(parseDay('31.11.2026'), isNull);
    expect(parseDay('2026-12-01'), isNull);
    expect(zl(512000), '5 120,00');
  });

  test('the copy: the address on one line, a service, the lines', () {
    final c = copy();
    expect(c.address, '1 Main St, N1 1AA London, GB');
    expect(c.service, isTrue);
    expect(c.lines, hasLength(1));
    expect(copy(street: '').address, 'N1 1AA London, GB');
  });

  testWidgets('Wystaw podobną: all from the sale, the dates today', (t) async {
    await show(
      t,
      InvoiceDraftScreen(
        from: sale(c: copy()),
        today: '2026-12-10',
      ),
    );
    expect(
      find.widgetWithText(TextField, 'Example Client Ltd'),
      findsOneWidget,
    );
    expect(find.text('1 Main St, N1 1AA London, GB'), findsOneWidget);
    expect(find.widgetWithText(TextField, '10.12.2026'), findsNWidgets(2));
    expect(find.textContaining('Termin: 24.12.2026'), findsOneWidget);
    expect(
      find.widgetWithText(TextField, 'Consulting services'),
      findsOneWidget,
    );
    expect(find.widgetWithText(TextField, '1 500,00'), findsOneWidget);
    expect(find.text('Netto 3 000,00 zł'), findsOneWidget);
    expect(find.text('Samonaliczenie'), findsOneWidget);
    final focused = t.widget<TextField>(
      find.widgetWithText(TextField, 'Wystawiona'),
    );
    expect(focused.autofocus, isTrue);

    await t.enterText(find.widgetWithText(TextField, 'Wystawiona'), 'x');
    await t.pumpAndSettle();
    expect(find.textContaining('Termin: —'), findsOneWidget);

    await t.enterText(find.widgetWithText(TextField, 'Netto'), '100');
    await t.tap(find.byType(AppMenuField<String>));
    await t.pumpAndSettle();
    await t.tap(find.text('23%').last);
    await t.pumpAndSettle();
    expect(find.text('VAT 46,00 zł'), findsOneWidget);
    expect(find.text('Brutto 246,00 zł'), findsOneWidget);
    expect(find.text('Samonaliczenie'), findsNothing);

    await t.tap(find.text('Towar'));
    await t.pumpAndSettle();
    final send = t.widget<FilledButton>(
      find.widgetWithText(FilledButton, 'Wyślij'),
    );
    expect(send.onPressed, isNull);
    await expectWcagAaa(t);
  });

  testWidgets('a new one: the newest client, an odd VAT and no unit', (
    t,
  ) async {
    await show(
      t,
      InvoiceDraftScreen(
        from: sale(
          c: copy(unit: '', vat: 'xx', street: ''),
        ),
        today: '2026-12-10',
      ),
    );
    expect(find.text('szt.'), findsOneWidget);
    expect(find.widgetWithText(AppMenuField<String>, 'np.'), findsOneWidget);

    await show(t, InvoiceDraftScreen(past: [sale()]));
    expect(
      find.widgetWithText(TextField, 'Example Client Ltd'),
      findsOneWidget,
    );
    expect(find.text('Brutto 0,00 zł'), findsOneWidget);
    expect(find.textContaining('· PLN'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets("one sale's page, and Wystaw podobną from it", (t) async {
    var asked = 0;
    await show(
      t,
      InvoiceScreen(
        doc: sale(c: copy(), status: 'paid', dueOn: '2026-12-14'),
        onSimilar: () => asked++,
      ),
    );
    expect(find.text('Faktura 1/11/2026'), findsOneWidget);
    expect(find.text('Termin: 14.12.2026'), findsOneWidget);
    expect(
      find.byWidgetPredicate(
        (w) => w is Icon && w.semanticLabel == 'Zapłacono',
      ),
      findsOneWidget,
    );
    expect(find.text('Wystawiona: 30.11.2026'), findsOneWidget);
    expect(find.text('Sprzedaż: 29.11.2026'), findsOneWidget);
    expect(find.text('Consulting services'), findsOneWidget);
    await t.tap(find.text('Powiel'));
    expect(asked, 1);

    await show(t, InvoiceScreen(doc: sale(), onSimilar: () {}));
    expect(find.text('Termin: —'), findsOneWidget);
    expect(find.text('GB'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('the list: a sale with its copy offers Wystaw podobną', (
    t,
  ) async {
    await show(
      t,
      DocsScreen(
        title: 'Lista przychodów',
        docs: [sale(c: copy(), status: 'sent')],
        sales: true,
      ),
    );
    await t.tap(find.textContaining('1/11/2026'));
    await t.pumpAndSettle();
    await t.tap(find.text('Powiel'));
    await t.pumpAndSettle();
    expect(appPage('Faktura'), findsOneWidget);
    expect(
      find.widgetWithText(TextField, 'Consulting services'),
      findsOneWidget,
    );
    await expectWcagAaa(t);
  });
}
