// The Oszczędzanie tab's data (GET /api/savings, tools/bank/src/savings.ts):
// where the money goes, what repeats, the limits, the wait list, the Allegro
// orders and your own notes. The server sends złoty; these keep grosze.

typedef Json = Map<String, Object?>;

int _gr(Object? zl) => (((zl as num?) ?? 0) * 100).round();
int? _grOrNull(Object? zl) => zl == null ? null : _gr(zl);
List<Json> _list(Object? v) => [...((v as List?) ?? const []).cast<Json>()];
String _s(Object? v) => (v as String?) ?? '';
int _n(Object? v) => (v as num?)?.toInt() ?? 0;

/// A label and a sum: a part of a month's bar, a year, a month.
class Part {
  const new(this.label, this.grosze);

  final String label;
  final int grosze;
}

/// One month's spending, split into the biggest groups and "Pozostałe".
class SpendMonth {
  const new({required this.month, required this.total, required this.parts});

  factory fromJson(Json j) => SpendMonth(
    month: _s(j['month']),
    total: _gr(j['total']),
    parts: [
      for (final p in _list(j['parts'])) Part(_s(p['label']), _gr(p['zl'])),
    ],
  );

  /// YYYY-MM.
  final String month;
  final int total;
  final List<Part> parts;
}

/// A spending group: a month on average, a year, its share of all spent.
class SpendGroup {
  const new({
    required this.label,
    required this.month,
    required this.year,
    required this.share,
    required this.n,
  });

  factory fromJson(Json j) => SpendGroup(
    label: _s(j['label']),
    month: _gr(j['month']),
    year: _gr(j['year']),
    share: _n(j['share']),
    n: _n(j['n']),
  );

  final String label;
  final int month;
  final int year;

  /// Percent of all spent.
  final int share;
  final int n;
}

/// Who gets the most in a year.
class Payee {
  const new({
    required this.payee,
    required this.label,
    required this.year,
    required this.n,
  });

  factory fromJson(Json j) => Payee(
    payee: _s(j['payee']),
    label: _s(j['label']),
    year: _gr(j['year']),
    n: _n(j['n']),
  );

  final String payee;
  final String label;
  final int year;
  final int n;
}

/// A payment that comes back each month (a subscription, a bill).
class Recurring {
  const new({
    required this.payee,
    required this.label,
    required this.month,
    required this.year,
    required this.months,
    required this.last,
    required this.stopped,
    required this.rise,
  });

  factory fromJson(Json j) => Recurring(
    payee: _s(j['payee']),
    label: _s(j['label']),
    month: _gr(j['month']),
    year: _gr(j['year']),
    months: _n(j['months']),
    last: _s(j['last']),
    stopped: j['stopped'] == true,
    rise: _grOrNull(j['rise']),
  );

  final String payee;
  final String label;
  final int month;
  final int year;

  /// In how many months it came.
  final int months;

  /// The last day it came.
  final String last;

  /// It has not come lately.
  final bool stopped;

  /// How much more a month than when it started; null: no rise.
  final int? rise;
}

/// A way to spend less, and about how much it saves a year.
class Idea {
  const new(this.text, this.year);

  factory fromJson(Json j) => Idea(_s(j['text']), _grOrNull(j['year']));

  final String text;
  final int? year;
}

/// What the bank lines say (null in [Savings.bank] with none fetched).
class BankSpend {
  const new({
    required this.from,
    required this.to,
    required this.months,
    required this.spent,
    required this.income,
    required this.saved,
    required this.monthly,
    required this.groups,
    required this.payees,
    required this.repeats,
    required this.ideas,
  });

  factory fromJson(Json j) {
    final t = (j['totals'] as Json?) ?? const {};
    return BankSpend(
      from: _s(j['from']),
      to: _s(j['to']),
      months: _n(j['months']),
      spent: _gr(t['spent']),
      income: _gr(t['income']),
      saved: _gr(t['saved']),
      monthly: [for (final m in _list(j['monthly'])) SpendMonth.fromJson(m)],
      groups: [for (final g in _list(j['groups'])) SpendGroup.fromJson(g)],
      payees: [for (final p in _list(j['payees'])) Payee.fromJson(p)],
      repeats: [for (final r in _list(j['repeats'])) Recurring.fromJson(r)],
      ideas: [for (final i in _list(j['ideas'])) Idea.fromJson(i)],
    );
  }

  final String from;
  final String to;

  /// How many months the lines cover.
  final int months;
  final int spent;
  final int income;
  final int saved;
  final List<SpendMonth> monthly;
  final List<SpendGroup> groups;
  final List<Payee> payees;
  final List<Recurring> repeats;
  final List<Idea> ideas;

  /// Spent a month on average.
  int get perMonth => months > 0 ? spent ~/ months : spent;
}

/// A monthly limit set with `bank cap` (Żabka and such).
class Cap {
  const new({
    required this.words,
    required this.limit,
    required this.spent,
    required this.pace,
  });

  factory fromJson(Json j) => Cap(
    words: _s(j['words']),
    limit: _gr(j['limit']),
    spent: _gr(j['spent']),
    pace: _gr(j['pace']),
  );

  final String words;
  final int limit;

  /// This month so far.
  final int spent;

  /// The month's end at this pace.
  final int pace;
}

/// A buy you sleep on (`bank wait`).
class Wait {
  const new({
    required this.what,
    required this.since,
    required this.ready,
    this.grosze,
  });

  factory fromJson(Json j) => Wait(
    what: _s(j['what']),
    grosze: _grOrNull(j['zl']),
    since: _s(j['since']),
    ready: j['ready'] == true,
  );

  final String what;
  final int? grosze;
  final String since;

  /// The night is over: bought or drop?
  final bool ready;
}

/// One thing bought again and again on Allegro, at its low, mean and high
/// price for one.
class AllegroRepeat {
  const new({
    required this.name,
    required this.times,
    required this.qty,
    required this.total,
    required this.min,
    required this.avg,
    required this.max,
  });

  factory fromJson(Json j) => AllegroRepeat(
    name: _s(j['name']),
    times: _n(j['times']),
    qty: _n(j['qty']),
    total: _gr(j['total']),
    min: _gr(j['min']),
    avg: _gr(j['avg']),
    max: _gr(j['max']),
  );

  final String name;

  /// On how many days.
  final int times;

  /// How many pieces.
  final int qty;
  final int total;
  final int min;
  final int avg;
  final int max;
}

/// An Allegro group: all time and in the last 12 months.
class AllegroGroup {
  const new({
    required this.group,
    required this.total,
    required this.last12,
    required this.n,
  });

  factory fromJson(Json j) => AllegroGroup(
    group: _s(j['group']),
    total: _gr(j['total']),
    last12: _gr(j['last12']),
    n: _n(j['n']),
  );

  final String group;
  final int total;
  final int last12;
  final int n;
}

/// One big order.
class AllegroBuy {
  const new({required this.date, required this.title, required this.total});

  factory fromJson(Json j) => AllegroBuy(
    date: _s(j['date']),
    title: _s(j['title']),
    total: _gr(j['total']),
  );

  final String date;
  final String title;
  final int total;
}

/// The Allegro orders (null in [Savings.allegro] till the page is pasted).
class AllegroSpend {
  const new({
    required this.orders,
    required this.total,
    required this.from,
    required this.to,
    required this.last12,
    required this.years,
    required this.months,
    required this.groups,
    required this.repeats,
    required this.biggest,
    required this.tips,
  });

  factory fromJson(Json j) => AllegroSpend(
    orders: _n(j['orders']),
    total: _gr(j['total']),
    from: _s(j['from']),
    to: _s(j['to']),
    last12: _gr(j['last12']),
    years: [
      for (final y in _list(j['years'])) Part(_s(y['year']), _gr(y['total'])),
    ],
    months: [
      for (final m in _list(j['months'])) Part(_s(m['month']), _gr(m['total'])),
    ],
    groups: [for (final g in _list(j['groups'])) AllegroGroup.fromJson(g)],
    repeats: [for (final r in _list(j['repeats'])) AllegroRepeat.fromJson(r)],
    biggest: [for (final b in _list(j['biggest'])) AllegroBuy.fromJson(b)],
    tips: [for (final t in _list(j['tips'])) Idea.fromJson(t)],
  );

  final int orders;
  final int total;
  final String from;
  final String to;
  final int last12;

  /// Each year's sum (label: YYYY).
  final List<Part> years;

  /// The 24 months to today (label: YYYY-MM).
  final List<Part> months;
  final List<AllegroGroup> groups;
  final List<AllegroRepeat> repeats;
  final List<AllegroBuy> biggest;
  final List<Idea> tips;
}

/// Your own note: what you found out or decided, and what it saves.
class Note {
  const new({required this.title, required this.text, this.save});

  factory fromJson(Json j) => Note(
    title: _s(j['title']),
    text: _s(j['text']),
    save: j['save'] as String?,
  );

  final String title;
  final String text;
  final String? save;
}

/// The whole tab.
class Savings {
  const new({
    required this.today,
    required this.bank,
    required this.caps,
    required this.wait,
    required this.dropped,
    required this.waitSaved,
    required this.allegro,
    required this.notes,
  });

  factory fromJson(Json j) {
    final w = (j['wait'] as Json?) ?? const {};
    return Savings(
      today: _s(j['today']),
      bank: j['bank'] == null ? null : BankSpend.fromJson(j['bank']! as Json),
      caps: [for (final c in _list(j['caps'])) Cap.fromJson(c)],
      wait: [for (final i in _list(w['items'])) Wait.fromJson(i)],
      dropped: _n(w['dropped']),
      waitSaved: _gr(w['saved']),
      allegro: j['allegro'] == null
          ? null
          : AllegroSpend.fromJson(j['allegro']! as Json),
      notes: [for (final n in _list(j['notes'])) Note.fromJson(n)],
    );
  }

  final String today;
  final BankSpend? bank;
  final List<Cap> caps;
  final List<Wait> wait;

  /// Buys dropped after the night, and what they would have cost.
  final int dropped;
  final int waitSaved;
  final AllegroSpend? allegro;
  final List<Note> notes;

  /// Every way to spend less, the biggest saving first (no sum last).
  List<Idea> get ideas =>
      [...?bank?.ideas, ...?allegro?.tips]
        ..sort((a, b) => (b.year ?? -1).compareTo(a.year ?? -1));
}

/// Whole złoty for the tables: 123456 gr -> "1 235 zł".
String zl(int grosze) {
  final r = (grosze.abs() + 50) ~/ 100;
  final s = r.toString().replaceAllMapped(
    RegExp(r'\B(?=(\d{3})+(?!\d))'),
    (_) => ' ',
  );
  return '${grosze < 0 && r > 0 ? '-' : ''}$s zł';
}
