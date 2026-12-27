/// One row of `/api/due` (the server's DueRow), plus the pure helpers the
/// list needs: money in Polish form and how urgent a row is.
library;

/// What the provider shows for the same duty.
class ProviderSide {
  const new({required this.amount, required this.status, required this.done});

  factory fromJson(Map<String, Object?> j) => ProviderSide(
    amount: (j['amount']! as num).toInt(),
    status: j['status']! as String,
    done: j['done']! as bool,
  );

  /// In grosze.
  final int amount;
  final String status;
  final bool done;
}

/// A tax or ZUS duty: what to file or pay, and by when.
class DueRow {
  const new({
    required this.date,
    required this.kind,
    required this.what,
    required this.check,
    this.period,
    this.amount,
    this.provider,
    this.pay,
    this.note = '',
    this.waits,
  });

  factory fromJson(Map<String, Object?> j) => DueRow(
    date: j['date']! as String,
    kind: j['kind']! as String,
    what: j['what']! as String,
    check: (j['check'] as String?) ?? '',
    period: j['period'] as String?,
    amount: (j['amount'] as num?)?.toInt(),
    provider: j['provider'] == null
        ? null
        : ProviderSide.fromJson(j['provider']! as Map<String, Object?>),
    pay: (j['pay'] as num?)?.toInt(),
    note: (j['note'] as String?) ?? '',
    waits: j['waits'] as String?,
  );

  /// YYYY-MM-DD.
  final String date;
  final String kind;
  final String what;

  /// "same", "DIFF" (our sum differs from the provider's) or "".
  final String check;
  final String? period;

  /// Our sum, in grosze.
  final int? amount;
  final ProviderSide? provider;

  /// The sum to pay, in grosze; null while the month still runs.
  final int? pay;

  /// What it asks of you, in a few words ("wyślij plik, zapłać").
  final String note;

  /// What must come before you can do anything ("plik JPK z biura"), else null.
  final String? waits;

  /// The steps that hand you the file, the page and the transfer.
  String get steps =>
      '/api/due/steps?kind=${Uri.encodeQueryComponent(kind)}&date=$date';

  bool get done => provider?.done ?? false;
}

/// The answer of `/api/due`.
class DueList {
  const new({required this.today, required this.rows});

  factory fromJson(Map<String, Object?> j) => DueList(
    today: j['today']! as String,
    rows: [
      for (final r in j['rows']! as List<Object?>)
        DueRow.fromJson(r! as Map<String, Object?>),
    ],
  );

  final String today;
  final List<DueRow> rows;
}

/// 123456 gr -> "1 234,56 zł" (groups split by a no-break space, comma
/// before the grosze). Null gives "".
String pln(int? grosze) {
  if (grosze == null) return '';
  final a = grosze.abs();
  final zl = (a ~/ 100).toString().replaceAllMapped(
    RegExp(r'\B(?=(\d{3})+(?!\d))'),
    (_) => ' ',
  );
  final gr = (a % 100).toString().padLeft(2, '0');
  return '${grosze < 0 ? '-' : ''}$zl,$gr zł';
}

/// Whole days from [today] to [date] (both YYYY-MM-DD).
/// Read as UTC dates, so a DST change does not cut a day short.
int daysTo(String today, String date) =>
    DateTime.parse('${date}T00:00:00Z')
        .difference(DateTime.parse('${today}T00:00:00Z'))
        .inDays;

/// How a row should stand out.
enum Urgency { late, soon, diff, none }

/// diff: our sum differs from the provider's; late: past and not done;
/// soon: within 7 days and not done.
Urgency urgency(DueRow r, String today) {
  if (r.check == 'DIFF') return Urgency.diff;
  if (r.done) return Urgency.none;
  final d = daysTo(today, r.date);
  if (d < 0) return Urgency.late;
  return d <= 7 ? Urgency.soon : Urgency.none;
}

/// "za 3 dni", "dziś", "2 dni temu".
String daysLabel(int d) => switch (d) {
  0 => 'dziś',
  1 => 'jutro',
  -1 => 'wczoraj',
  > 0 => 'za $d dni',
  _ => '${-d} dni temu',
};

/// What [r] costs: the sum to pay (0 is 0), else ours, else the provider's.
int _sum(DueRow r) => r.pay ?? r.amount ?? r.provider?.amount ?? 0;

/// "Do odłożenia" on Start: the sum of the open duties
/// due from today to [days] days on (our sum, else the provider's), and the
/// rows.
({int sum, List<DueRow> rows}) toSetAside(DueList d, {int days = 40}) {
  final rows = [
    for (final r in d.rows)
      if (!r.done && _sum(r) > 0 && daysTo(d.today, r.date) <= days) r,
  ];
  var sum = 0;
  for (final r in rows) {
    sum += _sum(r);
  }
  return (sum: sum, rows: rows);
}
