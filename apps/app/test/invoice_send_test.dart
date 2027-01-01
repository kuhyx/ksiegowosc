// "Podgląd PDF" and "Wyślij do KSeF" on the invoice form: the KSeF card
// (test host, the real one, unknown), the preview page, the question before
// sending and the answer after; and the three server calls under them.
import 'dart:convert';
import 'dart:typed_data';

import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/ui/invoice_draft_screen.dart';
import 'package:material_ui/material_ui.dart';

/// A 1x1 PNG.
final Uint8List png = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGA'
  'hKmMIQAAAABJRU5ErkJggg==',
);

BookDoc sale() => BookDoc(
  number: '1/11/2026',
  date: '2026-11-30',
  party: 'Example Client Ltd',
  country: 'GB',
  net: 300000,
  copy: InvoiceCopy.fromJson({
    'client': {
      'name': 'Example Client Ltd',
      'street': '1 Main St',
      'postCode': 'N1 1AA',
      'city': 'London',
      'country': 'GB',
      'taxId': '111111111',
    },
    'lines': [
      {
        'name': 'Consulting services',
        'unit': 'szt.',
        'quantity': 2,
        'unitNet': 150000,
        'vat': 'np',
      },
    ],
    'currency': 'PLN',
    'saleType': 'service',
    'paymentDays': 14,
    'issued': '2026-11-30',
    'sold': '2026-11-29',
  }),
);

/// The server: [live] null answers the KSeF state with an error.
Api api({
  bool? live = false,
  bool sendFails = false,
  bool previewFails = false,
  bool pdf = true,
  List<Object?>? sent,
}) => Api(
  Uri.parse('https://books.example.test'),
  client: MockClient((req) async {
    final path = '${req.method} ${req.url.path}';
    return switch (path) {
      'GET /api/invoices/ksef' when live == null => http.Response('x', 502),
      'GET /api/invoices/ksef' => http.Response(
        jsonEncode({'live': live, 'since': live! ? '2027-01-02' : null}),
        200,
      ),
      'POST /api/invoices/preview' when previewFails => http.Response(
        jsonEncode({'error': 'Brak Chromium.'}),
        500,
      ),
      'POST /api/invoices/preview' => http.Response.bytes(png, 200),
      'POST /api/invoices' when sendFails => http.Response(
        jsonEncode({'error': 'KSeF odrzucił.'}),
        400,
      ),
      _ => () {
        sent?.add(jsonDecode(req.body));
        return http.Response(
          jsonEncode({
            'number': '1/12/2026',
            'ksef': 'K-1',
            'live': live,
            'pdf': pdf,
          }),
          200,
        );
      }(),
    };
  }),
);

Future<void> show(WidgetTester t, Api a, {BookDoc? from}) async {
  t.view.physicalSize = const Size(1000, 3000);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(const SizedBox());
  await t.pumpWidget(
    MaterialApp(
      theme: buildDarkTheme(),
      home: InvoiceDraftScreen(
        from: from ?? sale(),
        today: '2026-12-10',
        api: a,
      ),
    ),
  );
  await t.pumpAndSettle();
}

Future<void> send(WidgetTester t, String yes) async {
  await t.tap(find.text('Wyślij'));
  await t.pumpAndSettle();
  await t.tap(find.text(yes).last);
  await t.pumpAndSettle();
}

void main() {
  test(
    'the calls: state, preview bytes, an error with and without JSON',
    () async {
      expect((await api(live: true).ksef()).since, '2027-01-02');
      expect(await api().invoicePreview({}), png);
      await expectLater(
        api(previewFails: true).invoicePreview({}),
        throwsA(
          isA<ApiException>().having(
            (e) => '$e',
            'text',
            contains('Brak Chromium'),
          ),
        ),
      );
      final bare = Api(
        Uri.parse('https://books.example.test'),
        client: MockClient((_) async => http.Response('<html>', 500)),
      );
      await expectLater(
        bare.invoicePreview({}),
        throwsA(
          isA<ApiException>().having((e) => '$e', 'text', contains('HTTP 500')),
        ),
      );
    },
  );

  testWidgets('test host: the card, the preview, a trial send', (t) async {
    final sent = <Object?>[];
    await show(t, api(sent: sent));
    expect(find.text('Testowy'), findsOneWidget);
    expect(find.textContaining('go-live ksef'), findsOneWidget);

    await t.tap(find.text('Podgląd'));
    await t.pumpAndSettle();
    expect(find.byType(Image), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await send(t, 'Anuluj');
    expect(sent, isEmpty);
    await send(t, 'Próbuj');
    expect(sent.single, {
      'from': '1/11/2026',
      'issued': '2026-12-10',
      'sold': '2026-12-10',
      'name': 'Consulting services',
      'quantity': 2,
      'unitNet': 150000,
      'vat': 'np',
    });
    expect(find.text('Próba: 1/12/2026 · KSeF K-1'), findsOneWidget);
    await expectWcagAaa(t);
    await t.tap(find.text('OK'));
    await t.pumpAndSettle();
    await expectWcagAaa(t);
  });

  testWidgets('the real KSeF: the warning, a real send with no PDF', (t) async {
    await show(t, api(live: true, pdf: false));
    expect(find.text('PRAWDZIWY · 2027-01-02'), findsOneWidget);
    expect(find.textContaining('go-live off ksef'), findsOneWidget);
    await send(t, 'Wyślij');
    expect(find.textContaining('Wysłano: 1/12/2026'), findsOneWidget);
    expect(find.textContaining('Brak: PDF'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('unknown state: asks as for the real one; errors shown', (
    t,
  ) async {
    await show(t, api(live: null, sendFails: true, previewFails: true));
    expect(find.text('Nieznany'), findsOneWidget);

    await t.tap(find.text('Podgląd'));
    await t.pumpAndSettle();
    expect(find.textContaining('Brak Chromium.'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await send(t, 'Wyślij');
    expect(find.textContaining('Niewysłane:'), findsOneWidget);
    expect(find.textContaining('KSeF odrzucił.'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('keys off while a field is wrong or there is no past sale', (
    t,
  ) async {
    FilledButton key() =>
        t.widget<FilledButton>(find.widgetWithText(FilledButton, 'Wyślij'));
    await show(t, api());
    for (final (field, bad) in [
      ('Ilość', '0'),
      ('Nazwa', ' '),
      ('Wystawiona', 'x'),
    ]) {
      final f = find.widgetWithText(TextField, field);
      final was = t.widget<TextField>(f).controller!.text;
      await t.enterText(f, bad);
      await t.pump();
      expect(key().onPressed, isNull, reason: field);
      await t.enterText(f, was);
      await t.pump();
      expect(key().onPressed, isNotNull, reason: field);
    }

    await t.pumpWidget(const SizedBox());
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: InvoiceDraftScreen(api: api(), today: '2026-12-10'),
      ),
    );
    await t.pumpAndSettle();
    expect(key().onPressed, isNull);
    await expectWcagAaa(t);
  });
}
