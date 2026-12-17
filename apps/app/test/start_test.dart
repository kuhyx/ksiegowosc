// The new Start: Wystaw fakturę and Dodaj koszt, the firm account, last
// month's taxes and ZUS (paid, to pay by a day, Zapłać), the latest
// invoices with Wystaw podobną, and Statystyki behind a key.
import 'package:design_system/design_system.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/ui/main_screen.dart';
import 'package:ksiegowosc_app/ui/official_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';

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
    expect(find.text('Wystaw fakturę'), findsOneWidget);
    expect(find.text('Dodaj koszt'), findsOneWidget);
    expect(find.text('ZUS za listopad 2026'), findsOneWidget);
    expect(find.text('Składki zdrowotne'), findsOneWidget);
    expect(find.text('Fundusz pracy'), findsOneWidget);
    expect(find.text('ZAPŁACONO'), findsOneWidget);
    expect(find.text('PIT za listopad 2026'), findsOneWidget);
    expect(find.text('Opłać do 18.12.2026'), findsOneWidget);
    expect(
      find.text(
        'Listopad nie został jeszcze zaksięgowany. '
        'Kwoty podatków mogą ulec zmianie.',
      ),
      findsOneWidget,
    );
    expect(find.text('Zapłać'), findsNothing);
    expect(find.text('Ostatnie faktury'), findsOneWidget);
  });

  testWidgets('booked: Zapłać shows the transfer; a sum not known yet', (
    t,
  ) async {
    await show(t, taxes: 'booked');
    expect(find.textContaining('nie został jeszcze'), findsNothing);
    expect(find.text('jeszcze nie wiadomo'), findsOneWidget);
    expect(find.textContaining('różni się od tej w biurze'), findsOneWidget);
    await t.tap(find.text('Zapłać'));
    await t.pumpAndSettle();
    expect(find.text('/TI/N1/OKR/26M11/SFP/PIT5/'), findsOneWidget);
  });

  testWidgets('no taxes: an error; no balance: brak danych', (t) async {
    await show(t, taxes: 'fail');
    expect(find.text('Błąd'), findsOneWidget);
    for (final mode in ['none', 'fail']) {
      await show(t, balance: mode);
      expect(
        find.textContaining('brak danych: bank nie jest połączony.'),
        findsOneWidget,
      );
      expect(find.textContaining('ksiegowosc bank link'), findsOneWidget);
    }
  });

  testWidgets('Dodaj koszt sends a file; backing out sends nothing', (t) async {
    final p = Picker();
    await show(t, picker: p);
    await t.tap(find.text('Dodaj koszt'));
    await t.pumpAndSettle();
    expect(find.byType(SnackBar), findsNothing);
    p.next = (name: 'paragon.jpg', bytes: Uint8List(3));
    await t.tap(find.text('Dodaj koszt'));
    await t.pumpAndSettle();
    expect(
      find.text('Zapisano na komputerze jako z-telefonu/paragon.jpg'),
      findsOneWidget,
    );

    await show(t, picker: Picker()..supported = false);
    final key = t.widget<OutlinedButton>(
      find.ancestor(
        of: find.text('Dodaj koszt'),
        matching: find.byWidgetPredicate((w) => w is OutlinedButton),
      ),
    );
    expect(key.onPressed, isNull);
  });

  testWidgets('Wystaw fakturę; an invoice, then Wystaw podobną', (t) async {
    await show(t);
    await t.tap(find.text('Wystaw fakturę'));
    await t.pumpAndSettle();
    expect(find.text('Nowa faktura'), findsOneWidget);
    await t.pageBack();
    await t.pumpAndSettle();

    await t.tap(find.textContaining('1/11/2026'));
    await t.pumpAndSettle();
    expect(find.text('Faktura 1/11/2026'), findsOneWidget);
    await t.tap(find.text('Wystaw podobną'));
    await t.pumpAndSettle();
    expect(
      find.widgetWithText(TextField, 'Software development'),
      findsOneWidget,
    );
    await t.pageBack();
    await t.pumpAndSettle();
    await t.pageBack();
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('Moja firma'));
    await t.pumpAndSettle();
    expect(find.text('1234563218'), findsOneWidget);
    expect(
      find.text('Źródło: biuro (kopia 2026-12-10) i tax.json.'),
      findsOne,
    );
    await t.pageBack();
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('Sprawdź u źródła'));
    await t.pumpAndSettle();
    expect(find.text('PIT i VAT: przelewy'), findsOneWidget);
    expect(find.text('Sprawdzone przez aplikację'), findsOneWidget);
    expect(find.textContaining('To normalne'), findsOneWidget);
    expect(find.text('JPK_V7 07/2026: UPO'), findsOneWidget);
    final ids = await t
        .widget<OfficialScreen>(find.byType(OfficialScreen))
        .ids!();
    expect(
      (ids.goodNip, ids.goodPesel, ids.goodRef),
      ('1234563218', null, 'a' * 32),
    );
    await t.pageBack();
    await t.pumpAndSettle();

    await t.tap(find.text('Statystyki'));
    await t.pumpAndSettle();
    expect(find.text('Przychody (4)'), findsOneWidget);
  });
}
