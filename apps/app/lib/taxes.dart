/// The answer of `/api/taxes`: last month's ZUS, PIT and VAT, as the provider's
/// Start shows them under "Podatki i ZUS".
library;

import 'package:ksiegowosc_app/screens.dart';

/// One of the month's three sums.
class TaxItem {
  const new({
    required this.kind,
    required this.paid,
    required this.due,
    required this.payBy,
    this.amount,
    this.parts,
    this.draft = false,
    this.diff = false,
    this.transfer,
  });

  factory fromJson(Map<String, Object?> j) {
    final p = j['parts'] as Map<String, Object?>?;
    final t = j['transfer'] as Map<String, Object?>?;
    return TaxItem(
      kind: j['kind']! as String,
      amount: (j['amount'] as num?)?.toInt(),
      parts: p == null
          ? null
          : [
              for (final (k, label) in const [
                ('social', 'Składki społeczne'),
                ('health', 'Składki zdrowotne'),
                ('work', 'Fundusz pracy'),
              ])
                (label, (p[k]! as num).toInt()),
            ],
      paid: j['paid'] == true,
      due: j['due']! as String,
      payBy: j['payBy']! as String,
      draft: j['draft'] == true,
      diff: j['diff'] == true,
      transfer: t == null ? null : Transfer.fromJson(t),
    );
  }

  /// "ZUS", "PIT" or "VAT".
  final String kind;

  /// In grosze; null while nobody knows it.
  final int? amount;

  /// ZUS only: (name, grosze) for each part.
  final List<(String, int)>? parts;
  final bool paid;

  /// The real deadline, YYYY-MM-DD.
  final String due;

  /// The day shown: one work day before [due], on purpose.
  final String payBy;

  /// The provider still has it as a draft: the sum may change.
  final bool draft;

  /// Our sum differs from the provider's.
  final bool diff;

  /// The transfer to make, once the sum is final and unpaid.
  final Transfer? transfer;
}

class TaxMonth {
  const new({
    required this.today,
    required this.period,
    required this.booked,
    required this.total,
    required this.items,
  });

  factory fromJson(Map<String, Object?> j) => TaxMonth(
    today: j['today']! as String,
    period: j['period']! as String,
    booked: j['booked'] == true,
    total: (j['total']! as num).toInt(),
    items: [
      for (final i in j['items']! as List<Object?>)
        TaxItem.fromJson(i! as Map<String, Object?>),
    ],
  );

  final String today;

  /// YYYY-MM.
  final String period;
  final bool booked;
  final int total;
  final List<TaxItem> items;
}

const _months = [
  'styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', //
  'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień',
];

/// "2026-11" -> "listopad 2026".
String monthName(String period) =>
    '${_months[int.parse(period.substring(5, 7)) - 1]} '
    '${period.substring(0, 4)}';

/// "2026-12-18" -> "18.12.2026".
String plDate(String iso) =>
    '${iso.substring(8, 10)}.${iso.substring(5, 7)}.${iso.substring(0, 4)}';
