/// Polish for the texts the server writes in English (the PC's CLI shares
/// them): a duty's name and what to do, a transfer's line, a warning.
/// A text with any part we do not know stays as the server sent it.
library;

const _names = {
  'tax-form': 'Forma',
  'ZUS-forms': 'ZUA/ZWUA',
  'ZUS-health-year': 'Zdrowotna',
  'ryczałt': 'Ryczałt',
  'late-filing': '⚠ Deklaracja',
  'late-payment': '⚠ Wpłata',
};

/// A month as the screen says it: 2026-11 is 11/2026; anything else stays.
String _mm(String period) {
  final m = RegExp(r'^(\d{4})-(\d{2})$').firstMatch(period);
  return m == null ? period : '${m[2]}/${m[1]}';
}

/// A duty's title: its Polish name (a form keeps its own) and its month.
String dutyTitle(String kind, String? period) =>
    '${_names[kind] ?? kind} ${_mm(period ?? '')}'.trim();

const _forms = {'skala': 'skala', 'liniowy': '19%', 'ryczalt12': '12%'};

const _p = r'(\d{4}-\d{2})';
const _y = r'(\d{4})';

/// Program hints for the PC: no use on the phone, so they go first.
final _hints = <(RegExp, String)>[
  (RegExp(r'; (jpk-year-)?cli\.ts [^)]*'), ''),
  (RegExp(r' \((fields: )?cli\.ts [^)]*\)'), ''),
];

final _clauses = <(RegExp, String Function(Match))>[
  (
    RegExp('^send JPK_V7M for $_p, pay VAT\$'),
    (m) => 'JPK_V7M ${_mm(m[1]!)} + VAT',
  ),
  (
    RegExp('^send JPK_V7M for $_p \\(no VAT to pay\\)\$'),
    (m) => 'JPK_V7M ${_mm(m[1]!)} · 0 zł',
  ),
  (
    RegExp(
      '^pay PIT-5 advance for $_p'
      r'( \(none due if the PIT-36 goes in and gets paid first\))?$',
    ),
    (m) =>
        'PIT-5 ${_mm(m[1]!)}'
        '${m[2] == null ? '' : ' (PIT-36 → 0 zł)'}',
  ),
  (
    RegExp(
      '^send DRA and pay ZUS for $_p '
      r'\(social \+ health\)$',
    ),
    (m) => 'DRA ${_mm(m[1]!)} + zł',
  ),
  (
    RegExp(
      r'^pay ZUS \(your accountant sends the DRA\) for '
      '$_p '
      r'\(social \+ health\)$',
    ),
    (m) => 'ZUS ${_mm(m[1]!)}',
  ),
  (
    RegExp(
      '^pay ryczałt for $_p'
      r'(: 12% of (.+))?$',
    ),
    (m) =>
        'Ryczałt ${_mm(m[1]!)}'
        '${m[2] == null ? '' : ': 12% × ${m[3]}'}',
  ),
  (
    RegExp(
      '^pay the 19% advance for $_p'
      r'(: 19% of (.+) since January, less paid)?$',
    ),
    (m) =>
        'PIT-5L ${_mm(m[1]!)}'
        '${m[2] == null ? '' : ': 19% × ${m[3]} − wpłacone'}',
  ),
  (
    RegExp(
      r'^ZWUA ends code (05 \d0), ZUA starts code (05 \d0) \((preferential|full)'
      r' ZUS\)(, unless we pick Mały ZUS Plus)? from (\d{4}-\d{2}-\d{2})$',
    ),
    (m) =>
        'ZWUA/ZUA ${m[5]}: ${m[1]} → ${m[2]}'
        '${m[4] == null ? '' : ' · Mały ZUS Plus?'}',
  ),
  (
    RegExp(
      '^send PIT-36 for $_y'
      r' and pay the rest of the tax \((art\. [^)]+)\)$',
    ),
    (m) => 'PIT-36 ${m[1]} + dopłata (${m[2]})',
  ),
  (
    RegExp(r'^send the KPiR as JPK_PKPIR by the same day \((art\. [^)]+)\)$'),
    (m) => 'JPK_PKPIR (${m[1]})',
  ),
  (
    RegExp(
      '^send PIT-28 for $_y'
      r', 15 Feb to 30 Apr \((art\. [^)]+)\), and the '
      r'ewidencja as JPK_EWP by the same day \((art\. [^)]+)\)$',
    ),
    (m) => 'PIT-28 ${m[1]}: 15.02–30.04 (${m[2]}) + JPK_EWP (${m[3]})',
  ),
  (
    RegExp(
      '^send PIT-36L for $_y'
      r' and pay the rest \((art\. [^)]+)\), and the '
      r'KPiR as JPK_PKPIR by the same day \((art\. [^)]+)\)$',
    ),
    (m) => 'PIT-36L ${m[1]} + dopłata (${m[2]}) + JPK_PKPIR (${m[3]})',
  ),
  (
    RegExp(
      '^yearly health settlement for $_y in the DRA for April'
      r"(: the tier of the whole year's revenue for each month)?$",
    ),
    (m) => 'DRA/04 · ${m[1]}${m[2] == null ? '' : ' · próg: Σ12'}',
  ),
  (
    RegExp(r'^`cli\.ts dra (\d{4}-04)` fills its block XII$'),
    (m) => 'XII: cli.ts dra ${m[1]}',
  ),
  (
    RegExp(
      '^skala, 19% or ryczałt in $_y'
      r'\? A change goes to CEIDG by this day$',
    ),
    (m) => 'CEIDG-1 ${m[1]}: forma?',
  ),
  (
    RegExp(
      r'^the provider now runs (\S+) for '
      '$_y'
      r' \(tax.json "form" once you leave the provider\)$',
    ),
    (m) => 'Biuro ${m[2]}: ${_forms[m[1]] ?? m[1]} (tax.json: "form")',
  ),
  (
    RegExp(
      '^check that (.+) sent a PIT-11 for $_y'
      r' \(also in e-Urząd Skarbowy\)$',
    ),
    (m) => 'PIT-11 ${m[2]}: ${m[1]}? → e-Urząd',
  ),
  (
    RegExp(r"^tax\.json zusAccount differs from the provider's$"),
    (_) => 'tax.json zusAccount ≠ biuro',
  ),
  // Kontrola: an alert, a point before leaving the provider, a month's check.
  (
    RegExp(
      '^(\\S+) $_p'
      r': (.+) → (.+ zł) \((new|[+-]?\d+%)\)$',
    ),
    (m) =>
        '${dutyTitle(m[1]!, m[2])}: ${m[3]} → ${m[4]} '
        '(${m[5] == 'new' ? '+' : m[5]})',
  ),
  (
    RegExp(
      '^PIT-36 $_y'
      r' filed \(ours\)$',
    ),
    (m) => 'PIT-36 ${m[1]} ✓ nasz',
  ),
  (RegExp(r'^clean in a row: (.+)$'), (m) => 'Czyste: ${m[1]}'),
  (RegExp(r'^DIFF in (.+)$'), (m) => '≠ ${m[1]}'),
  (RegExp(r'^waiting for you: (.+)$'), (m) => 'Czeka: ${_one(m[1]!) ?? m[1]}'),
  (RegExp(r'^you confirmed it on (\d{4}-\d{2}-\d{2})$'), (m) => '✓ ${m[1]}'),
  (
    RegExp(
      r'^file ours by (\d{4}-\d{2}-\d{2}) \(app: Koniec roku > '
      r'PIT-36 za (\d{4})\), then (gate-cli\.ts confirm pit36)$',
    ),
    (m) => 'Rozliczenie > PIT-36 ${m[2]} → ${m[1]}; ${m[3]}',
  ),
  (
    RegExp(
      '^$_p'
      r' ran OK on (\d{4}-\d{2}-\d{2})$',
    ),
    (m) => '${_mm(m[1]!)} ✓ ${m[2]}',
  ),
  (RegExp(r'^run: (bun .+)$'), (m) => '▶ ${m[1]}'),
  (RegExp(r'^none yet: (bun .+)$'), (m) => '0 · ▶ ${m[1]}'),
  (
    RegExp(r'^(\d{4}-\d{2}-\d{2}): (\d+) files, (\d+) missing( \(too old\))?$'),
    (m) =>
        '${m[1]}: ${m[2]} plików, ✗ ${m[3]}'
        '${m[4] == null ? '' : ' · ⏳'}',
  ),
  (RegExp(r'^then (gate-cli\.ts .+)$'), (m) => '→ ${m[1]}'),
  (
    RegExp(
      '^the invoices name (.+?): an account that comes with a provider may '
      r'close when you leave\. run: (ksiegowosc bank switch) \(a firm account '
      r'elsewhere, CEIDG, your client; docs/bank\.md\); or, if you keep that '
      r'account: (gate-cli\.ts confirm bank)$',
    ),
    (m) =>
        'Konto ${m[1] == 'no bank' ? '—' : m[1]} ⚠: ${m[2]} | ✓ ${m[3]} '
        '(docs/bank.md)',
  ),
  (RegExp(r'^the invoices name (.+)$'), (m) => 'Faktury: ${m[1]}'),
  (
    RegExp(
      '^(\\S+) $_p'
      r' due (\d{4}-\d{2}-\d{2})$',
    ),
    (m) => '${dutyTitle(m[1]!, m[2])} → ${m[3]}',
  ),
  (
    RegExp('^KPiR (income|costs) $_p\$'),
    (m) => 'KPiR ${m[1] == 'income' ? '+' : '−'} ${_mm(m[2]!)}',
  ),
  (RegExp(r'^cannot build: (.+)$'), (m) => 'Błąd: ${m[1]}'),
  (RegExp(r'^no (company\.json)$'), (m) => '✗ ${m[1]}'),
];

/// Texts with no part that changes.
const _fixed = {
  'Each sales invoice of the month has its KSeF number.': 'KSeF ✓',
  'Each cost of the month is in the books: from KSeF, by mail, and paid by '
          'card.':
      'Koszty ✓',
  '`due` shows no DIFF against the provider for the month.': 'Terminy: 0 ≠',
  'You know why each alert above happened (or there is none).': 'Alerty ✓',
  'Each tax and ZUS payment of last month left the bank account.': 'Wpłaty ✓',
  'e-Urząd Skarbowy and eZUS show no debt you did not expect.':
      'e-Urząd/eZUS: 0 zł',
  '3 clean months in a row vs the provider': '3 miesiące ✓',
  'a whole month on both test servers': '⚗×2: 1 miesiąc',
  'a restore test in the last 40 days, no file lost': '↺ ≤40 dni',
  "the firm's bank account outlives the provider": 'Konto ∞',
  'no clean months in a row yet': '0 miesięcy ✓',
  'optional': 'opcja',
  'not in the provider': '✗ biuro',
  'needs your input': 'czeka',
  'none': 'brak',
  'no invoices this month': '0 faktur',
  'failed': 'błąd',
  'built': 'zbudowana',
  'same XML': '= XML',
  'XML differs': '≠ XML',
  'KSeF copy': '⧉ KSeF',
  'add "pesel" to ~/.config/ksiegowosc/tax.json for the DRA':
      '+ "pesel": ~/.config/ksiegowosc/tax.json',
  'the year-end e-mail asks your accountant to send them (Koniec roku)':
      '✉ Rozliczenie',
};

String? _one(String part) {
  final fixed = _fixed[part];
  if (fixed != null) return fixed;
  final hit = _clauses
      .map((c) => (c.$1.firstMatch(part), c.$2))
      .where((c) => c.$1 != null)
      .firstOrNull;
  return hit?.$2(hit.$1!);
}

const _after = ' (after the month closes)';

/// [en] in Polish: whole, else part by part ("; "); unchanged if a part
/// is unknown.
String pl(String en) {
  var s = en;
  for (final (re, to) in _hints) {
    s = s.replaceAll(re, to);
  }
  final after = s.endsWith(_after);
  if (after) s = s.substring(0, s.length - _after.length);
  final tail = after ? ' (> miesiąc)' : '';
  final parts = s.split('; ').map(_one).toList();
  if (!parts.contains(null)) return '${parts.join('; ')}$tail';
  final whole = _one(s);
  return whole == null ? en : '$whole$tail';
}
