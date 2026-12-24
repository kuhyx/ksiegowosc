/// What the server checked by itself on the state's own services
/// (GET /api/official, docs/official.md): the firm on the MF white list and
/// each JPK_V7 at the MF gate. Read-only; nothing is sent.
library;

import 'package:ksiegowosc_app/due.dart';

/// How one line reads: fine, just so you know, or look at it.
enum CheckState { ok, info, warn }

/// One line of the checks.
class CheckLine {
  const new(this.text, this.state);

  final String text;
  final CheckState state;
}

String _month(String? p) {
  final m = RegExp(r'^(\d{4})-(\d{2})$').firstMatch(p ?? '');
  return m == null ? 'bez okresu' : '${m[2]}/${m[1]}';
}

/// The white list line. Not on the list is normal while you are not an
/// active VAT payer (art. 113 exemption); a listed firm has its account
/// from the invoices checked.
CheckLine whiteListLine(Map<String, Object?> w) {
  final date = w['date'] ?? '';
  final id = '${w['requestId'] ?? ''}'.isEmpty
      ? ''
      : ' Nr zapytania MF: ${w['requestId']}.';
  if (w['listed'] == false) {
    return CheckLine(
      'Biała lista VAT ($date): Twojej firmy na niej nie ma. To normalne, '
      'póki nie jesteś czynnym podatnikiem VAT.$id',
      CheckState.info,
    );
  }
  final status = w['statusVat'] == null ? '' : ' (${w['statusVat']})';
  if (w['error'] != null) {
    return CheckLine(
      'Biała lista VAT$status: nie sprawdzono (${w['error']}).',
      CheckState.warn,
    );
  }
  if (w['onList'] == true) {
    return CheckLine(
      'Biała lista VAT ($date)$status: konto ${w['account']} z faktur '
      'jest na liście.$id',
      CheckState.ok,
    );
  }
  return CheckLine(
    'Biała lista VAT ($date)$status: konta ${w['account']} z faktur NIE ma '
    'na liście. Dodaj je w CEIDG, zanim klient zapłaci ponad 15 000 zł.$id',
    CheckState.warn,
  );
}

/// The KSeF line: your sales invoices in the real KSeF against the provider's.
/// Off until you give the app a token to read with, by hand. When the token
/// says the day it ends, the line says it, and warns 14 days before.
CheckLine ksefLine(Map<String, Object?> k, {String? today}) {
  final line = _ksefList(k);
  final expires = k['expires'] as String?;
  if (expires == null || today == null) return line;
  final left = daysTo(today, expires);
  if (left < 0) {
    return CheckLine(
      'KSeF: token do odczytu wygasł $expires. Zrób nowy w swoim '
      'terminalu: ksiegowosc ksef read-key',
      CheckState.warn,
    );
  }
  if (left <= 14) {
    return CheckLine(
      '${line.text} Token do odczytu wygasa $expires: zrób nowy, '
      'ksiegowosc ksef read-key',
      CheckState.warn,
    );
  }
  return CheckLine('${line.text} Token ważny do $expires.', line.state);
}

CheckLine _ksefList(Map<String, Object?> k) {
  if (k['on'] != true) {
    return const CheckLine(
      'KSeF: aplikacja nie ma tokena do odczytu. Żeby sprawdzała faktury '
      'w KSeF, uruchom w swoim terminalu: ksiegowosc ksef read-key '
      '(token z Aplikacji Podatnika, tylko z prawem przeglądania faktur).',
      CheckState.info,
    );
  }
  if (k['error'] != null) {
    return CheckLine('KSeF: nie sprawdzono (${k['error']}).', CheckState.warn);
  }
  final missing = [for (final m in k['missing']! as List<Object?>) '$m'];
  final extra = [for (final m in k['extra']! as List<Object?>) '$m'];
  final more = extra.isEmpty
      ? ''
      : ' W KSeF są też faktury spoza biura: ${extra.join(', ')}.';
  if (missing.isNotEmpty) {
    return CheckLine(
      'KSeF (od ${k['from']}): brak faktur z biura: '
      '${missing.join(', ')}.$more',
      CheckState.warn,
    );
  }
  return CheckLine(
    'KSeF (od ${k['from']}): ${k['found']} faktur sprzedaży; każda '
    'z biura tam jest.$more',
    CheckState.ok,
  );
}

/// The lines of GET /api/official: the white list, each JPK_V7, KSeF.
List<CheckLine> officialLines(Map<String, Object?> j) => [
  whiteListLine((j['whiteList'] as Map<String, Object?>?) ?? const {}),
  for (final r in (j['jpk'] as List<Object?>?) ?? const <Object?>[])
    if (r case final Map<String, Object?> m)
      CheckLine(
        'JPK_V7 ${_month(m['period'] as String?)}: ${m['description']}',
        m['ok'] == true ? CheckState.ok : CheckState.warn,
      ),
  if (((j['jpk'] as List<Object?>?) ?? const []).isEmpty)
    const CheckLine(
      'JPK_V7: brak UPO w plikach z biura (provider-manual), więc nie ma '
      'czego sprawdzić w bramce MF.',
      CheckState.info,
    ),
  if (j['ksef'] case final Map<String, Object?> k)
    ksefLine(k, today: j['today'] as String?),
];
