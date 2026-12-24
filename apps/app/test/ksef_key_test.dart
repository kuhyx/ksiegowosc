// The KSeF read key on Start: the model's Polish lines, and the line and
// its sheet against the fake server, only from 14 days before the end.
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/ksef_key.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';

void main() {
  test('KsefKey: the line by days left; needed only with a warning', () {
    KsefKey key(int left) => KsefKey.fromJson({
      'expires': '2027-03-10',
      'daysLeft': left,
      'warning': 'w',
    });
    expect(
      [
        for (final d in [14, 1, 0, -1]) key(d).line,
      ],
      [
        'Klucz KSeF wygasa za 14 dni',
        'Klucz KSeF wygasa za 1 dzień',
        'Klucz KSeF wygasa dziś',
        'Klucz KSeF wygasł 2027-03-10',
      ],
    );
    expect(key(3).needsYou, isTrue);
    expect(KsefKey.fromJson(const {'has': false}).needsYou, isFalse);
    expect(
      KsefKey.fromJson(const {'expires': '2027-03-10', 'daysLeft': 60})
          .needsYou,
      isFalse,
    );
  });

  Future<void> start(WidgetTester t, String mode) async {
    t.view.physicalSize = const Size(1080, 2400); // the phone size of fit_test
    t.view.devicePixelRatio = 2.625;
    addTearDown(t.view.reset);
    final s = FakeServer()
      ..passkeys = 1
      ..signedIn = true
      ..keyMode = mode;
    await t.pumpWidget(app(s, FakePasskeys()));
    await t.pumpAndSettle();
  }

  testWidgets('Start: a key that ends in 5 days shows; Jak? says what to do', (
    t,
  ) async {
    await start(t, 'ends');
    expect(find.text('Klucz KSeF wygasa za 5 dni'), findsOne);
    await t.tap(find.text('Jak?'));
    await t.pumpAndSettle();
    expect(find.textContaining('ksiegowosc ksef read-key'), findsOne);
    expect(find.textContaining('Nowy klucz działa 90 dni'), findsOne);
  });

  testWidgets('Start: an ended key shows its day', (t) async {
    await start(t, 'ended');
    expect(find.text('Klucz KSeF wygasł 2027-03-10'), findsOne);
  });

  for (final mode in ['fine', 'fail']) {
    testWidgets('Start: no line while the key has time, or on a failure '
        '($mode)', (t) async {
      await start(t, mode);
      expect(find.textContaining('Klucz KSeF'), findsNothing);
      expect(find.text('Jak?'), findsNothing);
    });
  }
}
