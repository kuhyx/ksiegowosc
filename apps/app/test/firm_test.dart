import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/firm.dart';
import 'package:ksiegowosc_app/ui/firm_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'pages.dart';

void main() {
  final json = <String, Object?>{
    'sections': [
      {
        'title': 'Firma',
        'rows': [
          {'label': 'NIP', 'value': '1234563218', 'copy': '1234563218'},
          {
            'label': 'PESEL',
            'value': '44051401359',
            'copy': '44051401359',
            'secret': true,
          },
          {'label': 'Właściciel', 'value': 'Jan Test'},
        ],
      },
    ],
    'warnings': ['NIP w company.json różni się od NIP w biurze.'],
    'source': 'biuro i tax.json',
  };

  test('Firm.fromJson: sections, rows, copy and secret; none missing', () {
    final f = Firm.fromJson(json);
    final rows = f.sections.single.rows;
    expect(
      [rows[0].copy, rows[0].secret, rows[1].secret, rows[2].copy],
      ['1234563218', false, true, null],
    );
    expect(f.warnings, hasLength(1));
    final bare = Firm.fromJson(const {'sections': <Object?>[]});
    expect([bare.warnings, bare.source], [isEmpty, '']);
  });

  testWidgets('Moja firma: each line, a warning, the PESEL hidden till '
      'tapped, and a copy button that copies', (t) async {
    String? copied;
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'Clipboard.setData') {
          copied = (call.arguments as Map<Object?, Object?>)['text'] as String?;
        }
        return null;
      },
    );
    var out = 0;
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: FirmScreen(
          firm: Future.syncValue(Firm.fromJson(json)),
          onSignedOut: () => out++,
        ),
      ),
    );
    await t.pumpAndSettle();
    expect(appPage('Firma'), findsOne);
    expect(
      find.text('NIP w company.json różni się od NIP w biurze.'),
      findsOne,
    );
    expect(find.text('1234563218'), findsOne);
    expect(find.text('44051401359'), findsNothing);
    expect(find.text('•' * 11), findsOne);
    expect(find.byTooltip('Kopiuj: Właściciel'), findsNothing);
    await t.tap(find.text('PESEL'));
    await t.pump();
    expect(find.text('44051401359'), findsOne);
    await t.tap(find.byTooltip('Kopiuj: NIP'));
    await t.pump();
    expect(copied, '1234563218');
    expect(find.text('Skopiowano: NIP'), findsOne);
    expect(find.text('Źródło: biuro i tax.json.'), findsOne);
    expect(out, 0);
    await toastGone(t);
    await expectWcagAaa(t);
  });
}
