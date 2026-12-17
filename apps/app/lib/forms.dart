/// The answer of `/api/forms`: "Co się bardziej opłaca", skala, 19% and
/// ryczałt for a year. All sums in grosze, for the whole year.
library;

/// One tax form's cost for the year.
class FormCost {
  const new({
    required this.form,
    required this.label,
    required this.tax,
    required this.health,
    required this.total,
    required this.onHand,
  });

  factory fromJson(Map<String, Object?> j) => FormCost(
    form: '${j['form']}',
    label: '${j['label']}',
    tax: (j['tax']! as num).toInt(),
    health: (j['health']! as num).toInt(),
    total: (j['total']! as num).toInt(),
    onHand: (j['onHand']! as num).toInt(),
  );

  /// "skala", "liniowy" or "ryczalt12".
  final String form;
  final String label;
  final int tax;
  final int health;

  /// Tax and health together.
  final int total;

  /// Revenue less costs, social ZUS and [total]: what is left "na rękę".
  final int onHand;
}

class FormsAnswer {
  const new({
    required this.year,
    required this.per,
    required this.revenue,
    required this.costs,
    required this.social,
    required this.rate,
    required this.rates,
    required this.forms,
    required this.notes,
    this.breakEvenSkala,
    this.breakEvenLiniowy,
  });

  factory fromJson(Map<String, Object?> j) {
    final be = (j['breakEven'] as Map<String, Object?>?) ?? const {};
    int? n(Object? v) => v is num ? v.toInt() : null;
    return FormsAnswer(
      year: (j['year']! as num).toInt(),
      per: '${j['per']}',
      revenue: (j['revenue']! as num).toInt(),
      costs: (j['costs']! as num).toInt(),
      social: (j['social']! as num).toInt(),
      rate: (j['rate']! as num).toDouble(),
      rates: [
        for (final r in j['rates']! as List<Object?>) (r! as num).toDouble(),
      ],
      forms: [
        for (final f in j['forms']! as List<Object?>)
          FormCost.fromJson(f! as Map<String, Object?>),
      ],
      notes: [for (final x in (j['notes'] as List<Object?>?) ?? []) '$x'],
      breakEvenSkala: n(be['skala']),
      breakEvenLiniowy: n(be['liniowy']),
    );
  }

  final int year;

  /// "month" or "year": how you typed the sums in.
  final String per;
  final int revenue;
  final int costs;
  final int social;

  /// The ryczałt rate in %, e.g. 12 or 8.5.
  final double rate;
  final List<double> rates;

  /// Cheapest first.
  final List<FormCost> forms;
  final List<String> notes;

  /// The least yearly costs at which skala (or 19%) costs you no more than
  /// ryczałt; 0 when it already does; null when no costs get it there.
  final int? breakEvenSkala;
  final int? breakEvenLiniowy;
}

/// 12 -> "12", 8.5 -> "8,5".
String rateLabel(double r) =>
    (r == r.roundToDouble() ? r.toInt().toString() : '$r').replaceAll('.', ',');

/// Sums typed in Polish style ("7 500,50", "7500.5") as the server takes
/// them ("7500.50"); "" stays "" (the server then takes its default).
String zlotyQuery(String typed) {
  final t = typed.replaceAll(RegExp(r'[\s zł]'), '').replaceAll(',', '.');
  return t;
}
