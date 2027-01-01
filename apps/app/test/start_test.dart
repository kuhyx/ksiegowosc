// The new Start: Wystaw fakturę and Dodaj koszt, the firm account, last
// month's taxes and ZUS (paid, to pay by a day, Zapłać), the latest
// invoices with Wystaw podobną, and Statystyki behind a key.
import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/ui/main_screen.dart';
import 'package:ksiegowosc_app/ui/official_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';
import 'pages.dart';

class Picker implements FilePicker {
  Picked? next;

  @override
  bool supported = true;

  @override
  Future<Picked?> pick() async => next;
}

Future<FakeServer> show(
  WidgetTester t, {
  String taxes = 'draft',
  String balance = 'one',
  FilePicker? picker,
}) async {
  t.view.physicalSize = const Size(1000, 3000);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  final s = FakeServer()
    ..signedIn = true
    ..taxesMode = taxes
    ..balanceMode = balance;
  await t.pumpWidget(const SizedBox());
  await t.pumpWidget(
    MaterialApp(
      theme: buildDarkTheme(),
      home: MainScreen(
        api: Api(Uri.parse('http://localhost:8787'), client: s.client),
        onSignedOut: () {},
        picker: picker ?? Picker(),
      ),
    ),
  );
  await t.pumpAndSettle();
  return s;
}

void main() {
  testWidgets('November not booked: ZUS paid, PIT to pay, the note', (t) async {
    await show(t);
    expect(find.text('Faktura'), findsOneWidget);
    expect(find.text('Koszt'), findsOneWidget);
    expect(find.text('ZUS za listopad 2026'), findsOneWidget);
    expect(find.text('Zdrowotna'), findsOneWidget);
    expect(find.text('FP'), findsOneWidget);
    expect(find.text('ZAPŁACONO'), findsOneWidget);
    expect(find.text('PIT za listopad 2026'), findsOneWidget);
    expect(find.text('Termin: 18.12.2026'), findsOneWidget);
    expect(find.text('Listopad: wstępnie'), findsOneWidget);
    expect(find.text('Zapłać'), findsNothing);
    expect(find.text('Faktury'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('booked: Zapłać shows the transfer; a sum not known yet', (
    t,
  ) async {
    await show(t, taxes: 'booked');
    expect(find.textContaining(': wstępnie'), findsNothing);
    expect(find.text('nieznane'), findsOneWidget);
    expect(find.text('≠ biuro'), findsOneWidget);
    await t.tap(find.text('Zapłać'));
    await t.pumpAndSettle();
    expect(find.text('/TI/N1/OKR/26M11/SFP/PIT5/'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('no taxes: an error; no balance: brak danych', (t) async {
    await show(t, taxes: 'fail');
    expect(find.text('Błąd'), findsOneWidget);
    for (final mode in ['none', 'fail']) {
      await show(t, balance: mode);
      expect(find.text('Niepołączone'), findsOneWidget);
      expect(find.textContaining('ksiegowosc bank link'), findsOneWidget);
    }
    await expectWcagAaa(t);
  });

  testWidgets('Dodaj koszt sends a file; backing out sends nothing', (t) async {
    final p = Picker();
    await show(t, picker: p);
    await t.tap(find.text('Koszt'));
    await t.pumpAndSettle();
    expect(find.byType(SnackBar), findsNothing);
    p.next = (name: 'paragon.jpg', bytes: Uint8List(3));
    await t.tap(find.text('Koszt'));
    await t.pumpAndSettle();
    expect(find.text('Zapisano: z-telefonu/paragon.jpg'), findsOneWidget);

    await show(t, picker: Picker()..supported = false);
    final key = t.widget<OutlinedButton>(
      find.ancestor(
        of: find.text('Koszt'),
        matching: find.byWidgetPredicate((w) => w is OutlinedButton),
      ),
    );
    expect(key.onPressed, isNull);
    await expectWcagAaa(t);
  });

  testWidgets('Wystaw fakturę; an invoice, then Wystaw podobną', (t) async {
    await show(t);
    await t.tap(find.text('Faktura'));
    await t.pumpAndSettle();
    expect(appPage('Faktura'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.textContaining('1/11/2026'));
    await t.pumpAndSettle();
    expect(find.text('Faktura 1/11/2026'), findsOneWidget);
    await t.tap(find.text('Powiel'));
    await t.pumpAndSettle();
    expect(
      find.widgetWithText(TextField, 'Consulting services'),
      findsOneWidget,
    );
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('Firma'));
    await t.pumpAndSettle();
    expect(find.text('1234563218'), findsOneWidget);
    expect(find.text('Źródło: biuro (kopia 2026-12-10) i tax.json.'), findsOne);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('Źródła'));
    await t.pumpAndSettle();
    expect(find.text('PIT/VAT'), findsNWidgets(2));
    expect(find.text('Sprawdzone'), findsOneWidget);
    expect(find.textContaining('Wykaz: — '), findsOneWidget);
    expect(find.text('JPK_V7 03/2026: UPO'), findsOneWidget);
    final ids = await t
        .widget<OfficialScreen>(find.byType(OfficialScreen))
        .ids!();
    expect(
      (ids.goodNip, ids.goodPesel, ids.goodRef),
      ('1234563218', null, 'a' * 32),
    );
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.text('Statystyki'));
    await t.pumpAndSettle();
    expect(find.text('Przychody (4)'), findsOneWidget);
    await expectWcagAaa(t);
  });
}
