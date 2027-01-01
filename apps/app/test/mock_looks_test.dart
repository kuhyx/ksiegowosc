// The drawn screens in the look of mBank's form and the provider's phone app
// (ui/mock_looks.dart), each kind of part, and the pick by `look`.
import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/guide.dart';
import 'package:ksiegowosc_app/ui/guide_screen.dart';
import 'package:ksiegowosc_app/ui/mbank_form_mock.dart';
import 'package:ksiegowosc_app/ui/mock_looks.dart';
import 'package:material_ui/material_ui.dart';

const _all = [
  MockPart(MockKind.section, 'Dane firmy'),
  MockPart(MockKind.field, 'NIP', value: '1111111111', mark: true),
  MockPart(MockKind.field, 'Rodzaj księgowości', on: true),
  MockPart(MockKind.choice, 'Nie', on: true),
  MockPart(MockKind.check, 'Tak'),
  MockPart(MockKind.add, 'Dodaj konto'),
  MockPart(MockKind.card, 'Konto firmowe', value: 'PL00 0000'),
  MockPart(MockKind.card, 'Bez numeru'),
  MockPart(MockKind.toggle, 'Ustaw jako domyślne', on: true),
  MockPart(MockKind.button, 'dalej'),
  MockPart(MockKind.button, 'cofnij', on: true),
  MockPart(MockKind.text, 'Tekst'),
  MockPart(MockKind.text, 'Imię', value: 'Jan'),
];

GuidePage _page(String? look, {int? progress}) => GuidePage.fromJson({
  'title': 't',
  'lines': <Object?>[],
  'mock': {
    'screen': 'Ekran',
    'parts': <Object?>[],
    'look': ?look,
    'progress': ?progress,
  },
});

Future<void> _show(WidgetTester t, Widget w) => t.pumpWidget(
  MaterialApp(
    theme: buildLightTheme(),
    darkTheme: buildDarkTheme(),
    home: Scaffold(body: SingleChildScrollView(child: w)),
  ),
);

void main() {
  test('MockPart.fromJson reads help, focus and max', () {
    final p = MockPart.fromJson({
      'kind': 'field',
      'label': 'REGON',
      'help': true,
      'focus': true,
      'max': 19,
    });
    expect([p.help, p.focus, p.max], [true, true, 19]);
    final q = MockPart.fromJson({'kind': 'field', 'label': 'x'});
    expect([q.help, q.focus, q.max], [false, false, null]);
  });

  test('GuidePage.fromJson reads the look and the per cent', () {
    final p = _page('mbank', progress: 44);
    expect([p.look, p.progress], ['mbank', 44]);
    expect([_page(null).look, _page(null).progress], [null, null]);
  });

  testWidgets('mBank form: the browser bar, the per cent, every part', (
    t,
  ) async {
    await _show(
      t,
      const MbankFormMock(title: 'Rachunki firmowe', parts: _all, progress: 33),
    );
    expect(find.text('form.mbank.pl'), findsOneWidget);
    expect(find.text('33%'), findsOneWidget);
    expect(find.text('DANE FIRMY'), findsOneWidget);
    expect(find.text('1111111111'), findsOneWidget);
    expect(find.byKey(const ValueKey('mark')), findsOneWidget);
    expect(find.byIcon(Icons.expand_more), findsOneWidget);
    expect(find.text('cofnij'), findsOneWidget);
    expect(find.text('Jan'), findsOneWidget);
    expect(find.byIcon(Icons.info), findsNWidgets(2));
    await _show(t, const MbankFormMock(title: 'x', parts: []));
    expect(find.byType(LinearProgressIndicator), findsNothing);
    await expectWcagAaa(t);
  });

  testWidgets('mBank form: help, focus, count, radios side by side', (t) async {
    await _show(
      t,
      const MbankFormMock(
        title: 'Rachunki firmowe',
        parts: [
          MockPart(MockKind.field, 'Nazwa', value: 'Jan', help: true, max: 19),
          MockPart(MockKind.field, 'REGON', value: '1', help: true),
          MockPart(MockKind.field, 'Pusta', max: 5),
          MockPart(MockKind.field, 'Miasto', value: 'M', focus: true),
          MockPart(MockKind.field, 'Data rozpoczęcia', value: '02.02.2026'),
          MockPart(MockKind.text, 'Kraj', value: 'Polska', on: true),
          MockPart(MockKind.text, '', value: '+48', on: true),
          MockPart(MockKind.choice, 'Tak', mark: true),
          MockPart(MockKind.choice, 'Nie', on: true),
          MockPart(MockKind.choice, 'Nie, działalność na licencji innego'),
          MockPart(MockKind.check, 'Karta', on: true),
          MockPart(MockKind.check, 'Kredyt'),
          MockPart(MockKind.toggle, 'Zgoda'),
        ],
      ),
    );
    expect(find.byIcon(Icons.help_outline), findsNWidgets(2));
    expect(find.text('3/19'), findsOneWidget);
    expect(find.text('0/5'), findsOneWidget);
    expect(find.byIcon(Icons.calendar_month), findsOneWidget);
    expect(find.text('+48'), findsOneWidget);
    final tak = t.getCenter(find.text('Tak'));
    final nie = t.getCenter(find.text('Nie'));
    expect(tak.dy, nie.dy);
    expect(nie.dx, greaterThan(tak.dx));
    expect(find.byIcon(Icons.check_box), findsOneWidget);
    expect(find.byIcon(Icons.check_box_outline_blank), findsOneWidget);
    final miasto = t.widget<InputDecorator>(
      find.ancestor(
        of: find.text('Miasto'),
        matching: find.byType(InputDecorator),
      ),
    );
    expect(miasto.isFocused, isTrue);
    await expectWcagAaa(t);
  });

  testWidgets('a drawn button looks alive, and pressing it does nothing', (
    t,
  ) async {
    await _show(
      t,
      Column(children: [mockButton('dalej'), mockButton('c', second: true)]),
    );
    for (final type in [FilledButton, OutlinedButton]) {
      final button = find.byType(type);
      expect(t.widget<ButtonStyleButton>(button).enabled, isTrue);
      expect(button.hitTestable(), findsNothing);
      t.widget<ButtonStyleButton>(button).onPressed!();
    }
    await t.pump();
    expect(find.text('dalej'), findsOneWidget);
    expect(find.text('c'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('The provider app: the cards, the switch, the blue key', (
    t,
  ) async {
    await _show(t, const ProviderAppMock(title: 'Rachunki', parts: _all));
    expect(find.text('Rachunki'), findsOneWidget);
    expect(find.text('PL00 0000'), findsOneWidget);
    expect(find.text('1111111111'), findsOneWidget);
    expect(find.text('Rodzaj księgowości'), findsOneWidget);
    expect(find.byType(Checkbox), findsNWidgets(3));
    await _show(
      t,
      const SizedBox(
        width: 220,
        child: ProviderAppMock(
          title: 'Dane konta',
          parts: [MockPart(MockKind.toggle, 'Ustaw jako domyślne')],
        ),
      ),
    );
    expect(t.takeException(), isNull);
    await expectWcagAaa(t);
  });

  testWidgets('The provider app: Start, your account, Ustawienia', (t) async {
    await _show(
      t,
      const ProviderAppMock(
        title: 'Biuro',
        parts: [
          MockPart(MockKind.avatar, 'Twoje konto', mark: true),
          MockPart(MockKind.tile, 'Dodaj koszt'),
          MockPart(MockKind.tile, 'Nowa faktura', mark: true),
          MockPart(MockKind.tile, 'Nieznany'),
          MockPart(MockKind.tab, 'Start', on: true),
          MockPart(MockKind.tab, 'Konto', mark: true),
          MockPart(MockKind.tab, 'Inny'),
        ],
      ),
    );
    expect(find.byIcon(Icons.arrow_back), findsNothing);
    expect(find.text('Biuro'), findsOneWidget);
    expect(find.byKey(const ValueKey('avatar')), findsOneWidget);
    expect(find.byKey(const ValueKey('mark')), findsNWidgets(3));
    expect(find.byIcon(Icons.circle_outlined), findsNWidgets(2));
    final start = t.widget<Icon>(find.byIcon(Icons.home_outlined));
    final konto = t.widget<Icon>(find.byIcon(Icons.credit_card));
    final accent = Theme.of(t.element(find.byIcon(Icons.home_outlined)))
        .colorScheme
        .primary;
    expect([start.color, konto.color], [accent, null]);
    final cam = t.getCenter(find.byIcon(Icons.photo_camera_outlined));
    final add = t.getCenter(find.byIcon(Icons.add));
    expect(cam.dy, add.dy);
    await _show(
      t,
      const ProviderAppMock(
        title: '',
        parts: [
          MockPart(MockKind.title, 'Jan Kowalski'),
          MockPart(MockKind.text, 'ul. Testowa 1'),
          MockPart(MockKind.section, 'Faktury'),
          MockPart(MockKind.row, 'Termin płatności', value: '14 dni'),
          MockPart(MockKind.row, 'Konto na fakturach', mark: true),
          MockPart(MockKind.row, 'Inna'),
          MockPart(MockKind.section, 'Finanse'),
          MockPart(MockKind.row, 'Bank'),
        ],
      ),
    );
    expect(find.byIcon(Icons.arrow_back), findsOneWidget);
    expect(find.text('Jan Kowalski'), findsOneWidget);
    expect(find.text('14 dni'), findsOneWidget);
    expect(find.byIcon(Icons.chevron_right), findsNWidgets(4));
    final a = t.getTopLeft(find.text('Termin płatności'));
    final b = t.getTopLeft(find.text('Bank'));
    expect(b.dy, greaterThan(t.getTopLeft(find.text('FINANSE')).dy));
    expect(a.dx, b.dx);
    await expectWcagAaa(t);
  });

  testWidgets('mockFor picks the look; the plain card draws new kinds', (
    t,
  ) async {
    for (final (look, type) in [
      ('mbank', MbankFormMock),
      ('provider', ProviderAppMock),
      (null, MockScreen),
    ]) {
      await _show(t, mockFor(_page(look), 'Ekran'));
      expect(find.byType(type), findsOneWidget);
    }
    await _show(t, const MockScreen(title: 'x', parts: _all));
    expect(find.text('Dodaj konto'), findsOneWidget);
    await expectWcagAaa(t);
  });
}
