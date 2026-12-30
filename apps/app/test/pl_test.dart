import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/pl.dart';

/// English words the server writes; none may stay in the Polish.
final _english = RegExp(
  r'\b(pay|send|for|the|and|check|yearly|runs|change|goes|ends|starts|'
  'unless|social|health|after|month|closes|differs|none|due|'
  'each|you|in|of|is|has|shows|know|left|clean|row|whole|read|'
  'files|missing|yet|optional|then|invoices|name|waiting|confirmed|'
  'needs|input|not|new|add|dry|equals|compare|works|only|keep|plan|'
  r'outlives|lost|days|last|servers|notes)\b',
);

void main() {
  test('each text the server sends comes out in Polish (server_texts.json, '
      'checked against the server by due.test.ts)', () {
    final file = jsonDecode(
      File('test/server_texts.json').readAsStringSync(),
    ) as Map<String, Object?>;
    final texts = [
      for (final k in ['due', 'kontrola']) ...(file[k]! as List).cast<String>(),
    ];
    expect(texts, isNotEmpty);
    for (final en in texts) {
      final s = pl(en);
      // Paths and program names (they hold '/' or a file ending) stay.
      final words = s.replaceAll(RegExp(r'\S*(/|\.ts|\.json|\.md)\S*'), '');
      expect(_english.hasMatch(words), isFalse, reason: '$en\n-> $s');
    }
  });

  test('the Polish of a few texts, word for word', () {
    expect(
      pl('send DRA and pay ZUS for 2026-06 (social + health)'),
      'DRA 06/2026 + zł',
    );
    expect(
      pl(
        'pay PIT-5 advance for 2026-12 (none due if the PIT-36 goes in and '
        'gets paid first) (after the month closes)',
      ),
      'PIT-5 12/2026 (PIT-36 → 0 zł) (> miesiąc)',
    );
    expect(
      pl(
        'skala, 19% or ryczałt in 2027? A change goes to CEIDG by this day '
        '(cli.ts forms 2027); the provider now runs ryczalt12 for 2027 (tax.json '
        '"form" once you leave the provider)',
      ),
      'CEIDG-1 2027: forma?; Biuro 2027: 12% (tax.json: "form")',
    );
    expect(
      pl(
        'send PIT-36 for 2026 and pay the rest of the tax (art. 45 ust. 1); '
        'send the KPiR as JPK_PKPIR by the same day (art. 24a ust. 1e; '
        'jpk-year-cli.ts makes it)',
      ),
      'PIT-36 2026 + dopłata (art. 45 ust. 1); JPK_PKPIR (art. 24a ust. 1e)',
    );
    expect(
      pl(
        'the provider now runs nowa for 2027 (tax.json "form" once you leave '
        'the provider)',
      ),
      'Biuro 2027: nowa (tax.json: "form")',
    );
  });

  test(
    "a month's checks beside the provider (Kontrola, Miesiące obok biura)",
    () {
      expect(
        pl('ryczałt 2026-11 due 2026-12-21'),
        'Ryczałt 11/2026 → 2026-12-21',
      );
      expect(pl('KPiR income 2026-11'), 'KPiR + 11/2026');
      expect(pl('KPiR costs 2026-11'), 'KPiR − 11/2026');
      expect(pl('cannot build: x'), 'Błąd: x');
      expect(pl('no company.json'), '✗ company.json');
      expect(
        [
          for (final t in ['built', 'same XML', 'XML differs', 'KSeF copy'])
            pl(t),
        ],
        ['zbudowana', '= XML', '≠ XML', '⧉ KSeF'],
      );
      expect(
        [
          for (final t in ['none', 'failed', 'no invoices this month']) pl(t),
        ],
        ['brak', 'błąd', '0 faktur'],
      );
    },
  );

  test('a text with an unknown part stays as the server sent it', () {
    expect(pl('something new'), 'something new');
    expect(
      pl('send DRA and pay ZUS for 2026-06 (social + health); a new part'),
      'send DRA and pay ZUS for 2026-06 (social + health); a new part',
    );
  });

  test('a duty title: a Polish name, or the form name as it is', () {
    expect(dutyTitle('tax-form', null), 'Forma');
    expect(dutyTitle('ZUS-forms', '2026-12'), 'ZUA/ZWUA 12/2026');
    expect(dutyTitle('PIT-5', '2026-11'), 'PIT-5 11/2026');
  });
}
