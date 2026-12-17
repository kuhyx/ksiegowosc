/// The KSeF read key's end (GET /api/ksef/key; docs/official.md). KSeF ends
/// each key 90 days after you made it and nothing makes it longer, so Start
/// asks for a new one from 14 days before (the server's `warning`).
library;

/// What GET /api/ksef/key says.
class KsefKey {
  const new({this.expires, this.daysLeft, this.warning});

  factory fromJson(Map<String, Object?> j) => KsefKey(
    expires: j['expires'] as String?,
    daysLeft: (j['daysLeft'] as num?)?.toInt(),
    warning: j['warning'] as String?,
  );

  /// The key's last day, when known.
  final String? expires;

  /// Days till then; below 0 once it ended.
  final int? daysLeft;

  /// The daily note's line; set only from 14 days before the end.
  final String? warning;

  /// Shown on Start: the key ends within 14 days, or it ended.
  bool get needsYou => warning != null && daysLeft != null;

  /// The one line on Start.
  String get line {
    final d = daysLeft!;
    if (d < 0) return 'Klucz KSeF wygasł $expires';
    if (d == 0) return 'Klucz KSeF wygasa dziś';
    return 'Klucz KSeF wygasa za $d ${d == 1 ? 'dzień' : 'dni'}';
  }

  /// What to do, for the sheet behind "Jak?".
  static const how =
      'To klucz do odczytu faktur z KSeF (Sprawdź u źródła). Zrób nowy na '
      'komputerze, w terminalu: ksiegowosc ksef read-key. Otworzy '
      'Aplikację Podatnika KSeF: zaloguj się, wybierz Tokeny, potem Generuj '
      'token, zaznacz tylko przeglądanie faktur i skopiuj token. Program sam '
      'weźmie go ze schowka. Nowy klucz działa 90 dni; KSeF nie daje '
      'dłuższego.';
}
