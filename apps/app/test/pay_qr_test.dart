// The ZUS transfer's QR code: drawn on the PC's wide screen only; a tax
// transfer says why it has none.
import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:ksiegowosc_app/ui/pay_screen.dart';
import 'package:material_ui/material_ui.dart';

const zus = Transfer(
  due: '2026-12-20',
  to: 'ZUS',
  account: '11111111111111111111111111',
  amount: 100000,
  title: 'ZUS 2026-11',
  what: 'składki',
  qr: ['101', '010', '101'],
);

const tax = Transfer(
  due: '2026-12-20',
  to: 'mikrorachunek',
  account: '11111111111111111111111111',
  amount: 5000,
  title: '/TI/N1/OKR/26M11/SFP/PPL/TXT/PPL 26M11',
  what: 'PIT',
  symbol: 'PPL',
  period: '26M11',
);

Future<void> card(WidgetTester t, Transfer tr, double width) async {
  t.view.physicalSize = Size(width, 1400);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(
    MaterialApp(
      theme: buildDarkTheme(),
      home: Scaffold(
        body: ListView(
          children: [TransferCard(t: tr, today: '2026-12-07')],
        ),
      ),
    ),
  );
  await t.pumpAndSettle();
}

void main() {
  testWidgets('the PC: the ZUS code and how to scan it', (t) async {
    await card(t, zus, 1000);
    expect(find.byKey(const ValueKey('qr')), findsOneWidget);
    expect(find.text('Zeskanuj'), findsOneWidget);
    final p =
        t.widget<CustomPaint>(find.byKey(const ValueKey('qr'))).painter!
            as QrPainter;
    expect(p.shouldRepaint(const QrPainter(['1'])), isTrue);
    expect(p.shouldRepaint(p), isFalse);
    await expectWcagAaa(t);
  });

  testWidgets('the phone: no code', (t) async {
    await card(t, zus, 400);
    expect(find.byKey(const ValueKey('qr')), findsNothing);
    expect(find.textContaining('Zeskanuj'), findsNothing);
    await expectWcagAaa(t);
  });

  testWidgets('tax on the PC: no code, and why', (t) async {
    await card(t, tax, 1000);
    expect(find.byKey(const ValueKey('qr')), findsNothing);
    expect(find.text('Podatkowy'), findsOneWidget);
    expect(find.text('Przepisz'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('ZUS with no code from the server: nothing more', (t) async {
    const bare = Transfer(
      due: '2026-12-20',
      to: 'ZUS',
      account: '1',
      amount: 1,
      title: 'x',
      what: 'x',
    );
    await card(t, bare, 1000);
    expect(find.byKey(const ValueKey('qr')), findsNothing);
    expect(find.text('Przepisz'), findsNothing);
    await expectWcagAaa(t);
  });

  test('qr comes from the JSON', () {
    final t = Transfer.fromJson({
      'due': 'd',
      'to': 'ZUS',
      'account': 'a',
      'amount': 1,
      'title': 't',
      'what': 'w',
      'qr': ['10', '01'],
    });
    expect(t.qr, ['10', '01']);
  });
}
