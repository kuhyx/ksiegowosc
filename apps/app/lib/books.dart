/// The answer of `/api/books`: the year's sales and costs from the provider
/// snapshot (read-only), as the provider's "Przychody" and "Koszty" show them.
library;

import 'package:ksiegowosc_app/due.dart';

/// One invoice: a sale or a cost. Sums in grosze.
class BookDoc {
  const new({
    required this.number,
    required this.date,
    required this.party,
    required this.country,
    required this.net,
    this.vat,
    this.ksef,
    this.status,
    this.paidOn,
    this.dueOn,
    this.category,
    this.copy,
  });

  factory fromJson(Map<String, Object?> j) => BookDoc(
    number: '${j['number']}',
    date: '${j['date']}',
    party: '${j['party']}',
    country: '${j['country']}',
    net: (j['net']! as num).toInt(),
    vat: (j['vat'] as num?)?.toInt(),
    ksef: j['ksef'] as String?,
    status: j['status'] as String?,
    paidOn: j['paidOn'] as String?,
    dueOn: j['dueOn'] as String?,
    category: j['category'] as String?,
    copy: j['copy'] == null
        ? null
        : InvoiceCopy.fromJson(j['copy']! as Map<String, Object?>),
  );

  final String number;
  final String date;
  final String party;
  final String country;
  final int net;
  final int? vat;

  /// The KSeF number, or null when the invoice has none (yet).
  final String? ksef;

  /// A sale: the provider's status ("paid", "sent", ...), the day paid, the day due.
  final String? status;
  final String? paidOn;
  final String? dueOn;

  /// A cost: the provider's category.
  final String? category;

  /// A sale: what "Wystaw podobną" takes over; null when the provider lacks it.
  final InvoiceCopy? copy;

  bool get paid => status == 'paid';
}

/// One line of an invoice; the price in grosze.
typedef InvoiceLine = ({
  String name,
  String unit,
  num quantity,
  int unitNet,
  String vat,
});

/// A sale's client, lines and terms (the server's InvoiceCopy).
class InvoiceCopy {
  const new({
    required this.client,
    required this.address,
    required this.lines,
    required this.currency,
    required this.service,
    required this.paymentDays,
    required this.issued,
    required this.sold,
  });

  factory fromJson(Map<String, Object?> j) {
    final c = j['client']! as Map<String, Object?>;
    return InvoiceCopy(
      client: '${c['name']}',
      address: [
        '${c['street']}',
        '${c['postCode']} ${c['city']}'.trim(),
        '${c['country']}',
      ].where((l) => l.isNotEmpty).join(', '),
      lines: [
        for (final l in j['lines']! as List<Object?>)
          if (l is Map<String, Object?>)
            (
              name: '${l['name']}',
              unit: '${l['unit']}',
              quantity: l['quantity']! as num,
              unitNet: (l['unitNet']! as num).toInt(),
              vat: '${l['vat']}',
            ),
      ],
      currency: '${j['currency']}',
      service: j['saleType'] == 'service',
      paymentDays: (j['paymentDays']! as num).toInt(),
      issued: '${j['issued']}',
      sold: '${j['sold']}',
    );
  }

  final String client;

  /// One line: street, post code and city, country.
  final String address;
  final List<InvoiceLine> lines;
  final String currency;

  /// A service ("Usługa"), else goods ("Towar").
  final bool service;
  final int paymentDays;
  final String issued;
  final String sold;
}

/// The costs of one provider category in the year, in grosze.
typedef CostKind = ({String category, int net});

CostKind _kind(Map<String, Object?> j) =>
    (category: '${j['category']}', net: (j['net']! as num).toInt());

class BookMonth {
  const new({
    required this.period,
    required this.income,
    required this.costs,
    required this.gain,
  });

  factory fromJson(Map<String, Object?> j) => BookMonth(
    period: '${j['period']}',
    income: (j['income']! as num).toInt(),
    costs: (j['costs']! as num).toInt(),
    gain: (j['gain']! as num).toInt(),
  );

  final String period;
  final int income;
  final int costs;
  final int gain;
}

class BooksAnswer {
  const new({
    required this.year,
    required this.sales,
    required this.costs,
    required this.months,
    required this.total,
    this.byCategory = const [],
    this.form = 'skala',
  });

  factory fromJson(Map<String, Object?> j) => BooksAnswer(
    year: (j['year']! as num).toInt(),
    sales: [
      for (final d in j['sales']! as List<Object?>)
        BookDoc.fromJson(d! as Map<String, Object?>),
    ],
    costs: [
      for (final d in j['costs']! as List<Object?>)
        BookDoc.fromJson(d! as Map<String, Object?>),
    ],
    months: [
      for (final m in j['months']! as List<Object?>)
        BookMonth.fromJson(m! as Map<String, Object?>),
    ],
    byCategory: [
      for (final k in (j['byCategory'] as List<Object?>?) ?? const <Object?>[])
        _kind(k! as Map<String, Object?>),
    ],
    total: BookMonth.fromJson({
      'period': '${j['year']}',
      ...j['total']! as Map<String, Object?>,
    }),
    form: (j['form'] as String?) ?? 'skala',
  );

  final int year;
  final List<BookDoc> sales;
  final List<BookDoc> costs;
  final List<BookMonth> months;
  final BookMonth total;

  /// The costs by the provider's category, the biggest first.
  final List<CostKind> byCategory;

  /// The year's tax form: "skala", "ryczalt12" or "liniowy".
  final String form;
}

/// The cash on the firm's bank account, from the operations `ksiegowosc
/// bank` saved on the PC (GET /api/balance; read-only, the bank is not asked).
class BankBalance {
  const new({required this.balance, required this.date});

  factory fromJson(Map<String, Object?> j) => BankBalance(
    balance: (j['balance'] as num?)?.toInt(),
    date: j['date'] as String?,
  );

  /// Grosze after the newest saved operation; null when none is saved.
  final int? balance;

  /// That operation's day.
  final String? date;
}

const _monthNames = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
];

/// "2026-11" or "2026-11-30" -> "LISTOPAD 2026", as the provider heads its lists.
String monthTitle(String date) =>
    '${_monthNames[int.parse(date.substring(5, 7)) - 1].toUpperCase()} '
    '${date.substring(0, 4)}';

/// "2026-11" -> "lis", under a chart's bar.
String monthShort(String period) =>
    _monthNames[int.parse(period.substring(5, 7)) - 1].substring(0, 3);

/// The local day as YYYY-MM-DD.
String isoDay(DateTime t) => t.toIso8601String().substring(0, 10);

/// The invoices by month (YYYY-MM), the newest month and invoice first.
List<(String, List<BookDoc>)> byMonth(List<BookDoc> docs) {
  final sorted = [...docs]..sort((a, b) => b.date.compareTo(a.date));
  final out = <(String, List<BookDoc>)>[];
  for (final d in sorted) {
    final m = d.date.substring(0, 7);
    if (out.isEmpty || out.last.$1 != m) {
      out.add((m, [d]));
    } else {
      out.last.$2.add(d);
    }
  }
  return out;
}

/// A sale's payment, for its mark; costs carry no status (unknown).
enum PayState { paid, open, late, unknown }

PayState payState(BookDoc d, String today) {
  if (d.status == null) return PayState.unknown;
  if (d.paid) return PayState.paid;
  final due = d.dueOn;
  return due != null && due.compareTo(today) < 0
      ? PayState.late
      : PayState.open;
}

/// The chips over a list, as the provider's: all, not paid, with or without KSeF.
enum DocFilter { all, unpaid, ksef, noKsef }

/// The invoices that pass [filter] and hold [query] in the number, the
/// party or the KSeF number (any case).
List<BookDoc> pick(List<BookDoc> docs, DocFilter filter, String query) {
  final q = query.trim().toLowerCase();
  return [
    for (final d in docs)
      if (_keep(d, filter) &&
          (q.isEmpty ||
              '${d.number} ${d.party} ${d.ksef ?? ''}'.toLowerCase().contains(
                q,
              )))
        d,
  ];
}

bool _keep(BookDoc d, DocFilter f) => switch (f) {
  DocFilter.all => true,
  DocFilter.unpaid => d.status != null && !d.paid,
  DocFilter.ksef => d.ksef != null,
  DocFilter.noKsef => d.ksef == null,
};

/// On the tax scale, income less costs above 120 000 zł pays 32%, not 12%
/// (art. 27 ust. 1 PIT). In grosze.
const skalaThreshold = 12000000;

/// On ryczałt the health contribution steps up when the year's revenue
/// passes 60 000 zł and 300 000 zł (art. 81 ust. 2h ustawy o świadczeniach).
const ryczaltSteps = [6000000, 30000000];

/// Income less costs above 1 000 000 zł pays 4% more, the danina
/// solidarnościowa (art. 30h PIT); the only step 19% (liniowy) has.
const solidarityThreshold = 100000000;

/// The next tax step of the year's form: what it counts, how far it is.
typedef TaxStep = ({String label, String counts, int value, int limit});

/// The step [form] really has, for the bar on Start; sums in grosze.
TaxStep taxStep(String form, BookMonth total) {
  final gain = total.gain < 0 ? 0 : total.gain;
  if (form == 'ryczalt12') {
    final limit = ryczaltSteps.firstWhere(
      (l) => total.income <= l,
      orElse: () => ryczaltSteps.last,
    );
    return (
      label: total.income > ryczaltSteps.last
          ? 'Zdrowotna: najwyższy próg (ryczałt)'
          : 'Wyższa zdrowotna od ${pln(limit)} (ryczałt)',
      counts: 'przychód',
      value: total.income,
      limit: limit,
    );
  }
  if (form == 'liniowy') {
    return (
      label: 'Danina solidarnościowa (19%)',
      counts: 'dochód',
      value: gain,
      limit: solidarityThreshold,
    );
  }
  return (
    label: 'Próg 32% (skala)',
    counts: 'dochód',
    value: gain,
    limit: skalaThreshold,
  );
}
