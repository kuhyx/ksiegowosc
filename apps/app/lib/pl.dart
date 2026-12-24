/// Polish for the texts the server writes in English (the PC's CLI shares
/// them): a duty's name and what to do, a transfer's line, a warning.
/// A text with any part we do not know stays as the server sent it.
library;

const _names = {
  'tax-form': 'Forma opodatkowania',
  'ZUS-forms': 'Zgłoszenia ZUS',
  'ZUS-health-year': 'Roczna składka zdrowotna',
  'ryczałt': 'Ryczałt',
  'late-filing': 'Spóźniona deklaracja',
  'late-payment': 'Spóźniona wpłata',
};

/// A duty's title: its Polish name (a form keeps its own) and its month.
String dutyTitle(String kind, String? period) =>
    '${_names[kind] ?? kind} ${period ?? ''}'.trim();

const _forms = {
  'skala': 'skalę',
  'liniowy': 'podatek liniowy 19%',
  'ryczalt12': 'ryczałt 12%',
};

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
    (m) => 'Wyślij JPK_V7M za ${m[1]} i zapłać VAT',
  ),
  (
    RegExp('^send JPK_V7M for $_p \\(no VAT to pay\\)\$'),
    (m) => 'Wyślij JPK_V7M za ${m[1]} (bez podatku do zapłaty)',
  ),
  (
    RegExp(
      '^pay PIT-5 advance for $_p'
      r'( \(none due if the PIT-36 goes in and gets paid first\))?$',
    ),
    (m) =>
        'Zapłać zaliczkę PIT-5 za ${m[1]}'
        '${m[2] == null ? '' : ' (nie trzeba, gdy PIT-36 wraz z dopłatą '
                  'pójdzie wcześniej)'}',
  ),
  (
    RegExp(
      '^send DRA and pay ZUS for $_p '
      r'\(social \+ health\)$',
    ),
    (m) => 'Wyślij DRA i zapłać ZUS za ${m[1]} (społeczne i zdrowotna)',
  ),
  (
    RegExp(
      r'^pay ZUS \(your accountant sends the DRA\) for '
      '$_p '
      r'\(social \+ health\)$',
    ),
    (m) =>
        'Zapłać ZUS za ${m[1]} (społeczne i zdrowotna); DRA wysyła '
        'biuro',
  ),
  (
    RegExp(
      '^pay ryczałt for $_p'
      r'(: 12% of (.+))?$',
    ),
    (m) =>
        'Zapłać ryczałt za ${m[1]}'
        '${m[2] == null ? '' : ': 12% od ${m[3]}'}',
  ),
  (
    RegExp(
      '^pay the 19% advance for $_p'
      r'(: 19% of (.+) since January, less paid)?$',
    ),
    (m) =>
        'Zapłać zaliczkę 19% za ${m[1]}'
        '${m[2] == null ? '' : ': 19% od ${m[3]} od stycznia, minus '
                  'wpłacone'}',
  ),
  (
    RegExp(
      r'^ZWUA ends code (05 \d0), ZUA starts code (05 \d0) \((preferential|full)'
      r' ZUS\)(, unless we pick Mały ZUS Plus)? from (\d{4}-\d{2}-\d{2})$',
    ),
    (m) =>
        'Od ${m[5]}: ZWUA kończy kod ${m[1]}, ZUA zaczyna kod ${m[2]} '
        '(${m[3] == 'full' ? 'pełny' : 'preferencyjny'} ZUS)'
        '${m[4] == null ? '' : ', chyba że wybierzesz Mały ZUS Plus'}',
  ),
  (
    RegExp(
      '^send PIT-36 for $_y'
      r' and pay the rest of the tax \((art\. [^)]+)\)$',
    ),
    (m) => 'Złóż PIT-36 za ${m[1]} i dopłać resztę podatku (${m[2]})',
  ),
  (
    RegExp(r'^send the KPiR as JPK_PKPIR by the same day \((art\. [^)]+)\)$'),
    (m) => 'tego samego dnia wyślij KPiR jako JPK_PKPIR (${m[1]})',
  ),
  (
    RegExp(
      '^send PIT-28 for $_y'
      r', 15 Feb to 30 Apr \((art\. [^)]+)\), and the '
      r'ewidencja as JPK_EWP by the same day \((art\. [^)]+)\)$',
    ),
    (m) =>
        'Złóż PIT-28 za ${m[1]} od 15 lutego do 30 kwietnia (${m[2]}), a '
        'ewidencję jako JPK_EWP do tego samego dnia (${m[3]})',
  ),
  (
    RegExp(
      '^send PIT-36L for $_y'
      r' and pay the rest \((art\. [^)]+)\), and the '
      r'KPiR as JPK_PKPIR by the same day \((art\. [^)]+)\)$',
    ),
    (m) =>
        'Złóż PIT-36L za ${m[1]} i dopłać resztę (${m[2]}), a KPiR jako '
        'JPK_PKPIR do tego samego dnia (${m[3]})',
  ),
  (
    RegExp(
      '^yearly health settlement for $_y in the DRA for April'
      r"(: the tier of the whole year's revenue for each month)?$",
    ),
    (m) =>
        'Roczne rozliczenie składki zdrowotnej za ${m[1]} w DRA za '
        'kwiecień${m[2] == null ? '' : ': próg z przychodu całego roku dla '
                  'każdego miesiąca'}',
  ),
  (
    RegExp(r'^`cli\.ts dra (\d{4}-04)` fills its block XII$'),
    (m) => 'blok XII wypełnia program na komputerze (DRA za ${m[1]})',
  ),
  (
    RegExp(
      '^skala, 19% or ryczałt in $_y'
      r'\? A change goes to CEIDG by this day$',
    ),
    (m) =>
        'Skala, 19% czy ryczałt w ${m[1]}? Zmianę zgłoś w CEIDG do tego dnia',
  ),
  (
    RegExp(
      r'^the provider now runs (\S+) for '
      '$_y'
      r' \(tax.json "form" once you leave the provider\)$',
    ),
    (m) =>
        'Biuro liczy teraz ${_forms[m[1]] ?? m[1]} na ${m[2]} (po odejściu '
        'z biura: "form" w tax.json)',
  ),
  (
    RegExp(
      '^check that (.+) sent a PIT-11 for $_y'
      r' \(also in e-Urząd Skarbowy\)$',
    ),
    (m) =>
        'Sprawdź, czy ${m[1]} wysłał PIT-11 za ${m[2]} (także w e-Urzędzie '
        'Skarbowym)',
  ),
  (
    RegExp(r"^tax\.json zusAccount differs from the provider's$"),
    (_) => 'Konto ZUS w tax.json różni się od konta w biurze',
  ),
  // Kontrola: an alert, a point before leaving the provider, a month's check.
  (
    RegExp(
      '^(\\S+) $_p'
      r': (.+) → (.+ zł) \((new|[+-]?\d+%)\)$',
    ),
    (m) =>
        '${dutyTitle(m[1]!, m[2])}: ${m[3]} → ${m[4]} '
        '(${m[5] == 'new' ? 'nowa' : m[5]})',
  ),
  (
    RegExp(
      '^PIT-36 $_y'
      r' filed \(ours\)$',
    ),
    (m) => 'PIT-36 za ${m[1]} wysłany (nasz)',
  ),
  (RegExp(r'^clean in a row: (.+)$'), (m) => 'czyste z rzędu: ${m[1]}'),
  (RegExp(r'^DIFF in (.+)$'), (m) => 'RÓŻNICA w ${m[1]}'),
  (
    RegExp(r'^waiting for you: (.+)$'),
    (m) => 'czeka na ciebie: ${_one(m[1]!) ?? m[1]}',
  ),
  (
    RegExp(r'^you confirmed it on (\d{4}-\d{2}-\d{2})$'),
    (m) => 'potwierdzone ${m[1]}',
  ),
  (
    RegExp(
      r'^file ours by (\d{4}-\d{2}-\d{2}) \(app: Koniec roku > '
      r'PIT-36 za (\d{4})\), then (gate-cli\.ts confirm pit36)$',
    ),
    (m) =>
        'wyślij nasz do ${m[1]} (aplikacja: Koniec roku > PIT-36 za '
        '${m[2]}), potem ${m[3]}',
  ),
  (
    RegExp(
      '^$_p'
      r' ran OK on (\d{4}-\d{2}-\d{2})$',
    ),
    (m) => '${m[1]} przeszedł bez błędu ${m[2]}',
  ),
  (RegExp(r'^run: (bun .+)$'), (m) => 'uruchom na komputerze: ${m[1]}'),
  (
    RegExp(r'^none yet: (bun .+)$'),
    (m) => 'jeszcze żadnego, uruchom na komputerze: ${m[1]}',
  ),
  (
    RegExp(r'^(\d{4}-\d{2}-\d{2}): (\d+) files, (\d+) missing( \(too old\))?$'),
    (m) =>
        '${m[1]}: plików ${m[2]}, brakuje ${m[3]}'
        '${m[4] == null ? '' : ' (za dawno)'}',
  ),
  (RegExp(r'^then (gate-cli\.ts .+)$'), (m) => 'potem ${m[1]}'),
  (
    RegExp(
      '^the invoices name (.+?): an account that comes with a provider may '
      r'close when you leave\. run: (ksiegowosc bank switch) \(a firm account '
      r'elsewhere, CEIDG, your client; docs/bank\.md\); or, if you keep that '
      r'account: (gate-cli\.ts confirm bank)$',
    ),
    (m) =>
        'faktury podają ${m[1] == 'no bank' ? 'brak banku' : m[1]}: konto '
        'od biura może zniknąć, gdy od niego odejdziesz. Uruchom ${m[2]} '
        '(konto firmowe w innym banku, CEIDG, klient; docs/bank.md); albo, '
        'jeśli to konto zostaje: ${m[3]}',
  ),
  (RegExp(r'^the invoices name (.+)$'), (m) => 'faktury podają ${m[1]}'),
  (
    RegExp(
      '^(\\S+) $_p'
      r' due (\d{4}-\d{2}-\d{2})$',
    ),
    (m) => '${dutyTitle(m[1]!, m[2])}, termin ${m[3]}',
  ),
  (
    RegExp('^KPiR (income|costs) $_p\$'),
    (m) => 'KPiR ${m[1] == 'income' ? 'przychód' : 'koszty'} ${m[2]}',
  ),
  (RegExp(r'^cannot build: (.+)$'), (m) => 'nie da się zbudować: ${m[1]}'),
  (RegExp(r'^no (company\.json)$'), (m) => 'brak ${m[1]}'),
];

/// Texts with no part that changes.
const _fixed = {
  'Each sales invoice of the month has its KSeF number.':
      'Każda faktura sprzedaży z miesiąca ma numer KSeF.',
  'Each cost of the month is in the books: from KSeF, by mail, and paid by '
          'card.':
      'Każdy koszt z miesiąca jest w księgach: z KSeF, z poczty i opłacony '
      'kartą.',
  '`due` shows no DIFF against the provider for the month.':
      'Terminy nie pokazują RÓŻNICY wobec biura za ten miesiąc.',
  'You know why each alert above happened (or there is none).':
      'Wiesz, skąd wziął się każdy alert powyżej (albo nie ma żadnego).',
  'Each tax and ZUS payment of last month left the bank account.':
      'Każda wpłata podatku i ZUS z zeszłego miesiąca wyszła z konta.',
  'e-Urząd Skarbowy and eZUS show no debt you did not expect.':
      'e-Urząd Skarbowy i eZUS nie pokazują długu, którego się nie '
      'spodziewasz.',
  '3 clean months in a row vs the provider':
      '3 czyste miesiące z rzędu wobec biura',
  'a whole month on both test servers':
      'Cały miesiąc na obu serwerach testowych',
  'a restore test in the last 40 days, no file lost':
      'Test odtworzenia kopii w ostatnich 40 dniach, bez utraty pliku',
  "the firm's bank account outlives the provider":
      'Konto firmy zostaje po odejściu z biura',
  'no clean months in a row yet': 'jeszcze brak czystych miesięcy z rzędu',
  'optional': 'opcja',
  'not in the provider': 'brak w biurze',
  'needs your input': 'czeka na ciebie',
  'none': 'brak',
  'no invoices this month': 'brak faktur w tym miesiącu',
  'failed': 'błąd',
  'built': 'zbudowana',
  'same XML': 'ten sam XML',
  'XML differs': 'XML się różni',
  'KSeF copy': 'kopia KSeF',
  'add "pesel" to ~/.config/ksiegowosc/tax.json for the DRA':
      'dodaj "pesel" do ~/.config/ksiegowosc/tax.json dla DRA',
  'the year-end e-mail asks your accountant to send them (Koniec roku)':
      'e-mail na koniec roku prosi biuro, by je wysłało (Koniec roku)',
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
  final tail = after ? ' (po zamknięciu miesiąca)' : '';
  final parts = s.split('; ').map(_one).toList();
  if (!parts.contains(null)) return '${parts.join('; ')}$tail';
  final whole = _one(s);
  return whole == null ? en : '$whole$tail';
}
