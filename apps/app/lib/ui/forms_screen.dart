import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/forms.dart';
import 'package:ksiegowosc_app/ui/loader.dart';
import 'package:material_ui/material_ui.dart';

/// "Co się bardziej opłaca": skala, 19% and ryczałt side by side for the
/// revenue, costs and social ZUS you type in (per month or per year), and
/// the costs at which skala or 19% catch up with ryczałt.
class FormsScreen extends StatefulWidget {
  const new({required this.api, required this.onSignedOut, super.key});

  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<FormsScreen> createState() => _FormsScreenState();
}

class _FormsScreenState extends State<FormsScreen> {
  final _revenue = TextEditingController();
  final _costs = TextEditingController();
  final _social = TextEditingController();
  String _per = 'month';
  double? _rate;
  int? _year;
  late Future<FormsAnswer> _answer = widget.api.forms(per: _per);

  @override
  void dispose() {
    _revenue.dispose();
    _costs.dispose();
    _social.dispose();
    super.dispose();
  }

  void _count() => setState(() {
    _answer = widget.api.forms(
      year: _year,
      per: _per,
      revenue: zlotyQuery(_revenue.text),
      costs: zlotyQuery(_costs.text),
      social: zlotyQuery(_social.text),
      rate: _rate,
    );
  });

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Porównanie')),
    body: Loader<FormsAnswer>(
      future: _answer,
      onSignedOut: widget.onSignedOut,
      builder: (context, a) => [
        _inputs(context, a),
        _Table(forms: a.forms, per: _per),
        _BreakEven(a: a),
        for (final n in a.notes)
          Padding(
            padding: const EdgeInsets.only(top: AppSpacing.xs),
            child: Text(n, style: Theme.of(context).textTheme.bodySmall),
          ),
      ],
    ),
  );

  Widget _inputs(BuildContext context, FormsAnswer a) {
    final now = DateTime.now().year;
    final year = _year ?? a.year;
    final rate = _rate ?? a.rate;
    final unit = _per == 'month' ? 'zł/mies.' : 'zł/rok';
    String typical(int yearly) =>
        'domyślnie ${pln(_per == 'month' ? yearly ~/ 12 : yearly)}';
    return AppCard(
      margin: const EdgeInsets.all(AppSpacing.xs),
      padding: const EdgeInsets.all(AppSpacing.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: AppSpacing.sm,
            runSpacing: AppSpacing.sm,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'month', label: Text('Miesięcznie')),
                  ButtonSegment(value: 'year', label: Text('Rocznie')),
                ],
                selected: {_per},
                onSelectionChanged: (s) => setState(() => _per = s.first),
              ),
              AppMenuField<int>(
                tooltip: 'Rok',
                initialValue: year,
                items: [
                  for (final y in {now, now + 1, a.year, year}.toList()..sort())
                    DropdownMenuItem(value: y, child: Text('Rok $y')),
                ],
                onChanged: (y) => setState(() => _year = y),
              ),
              AppMenuField<double>(
                tooltip: 'Stawka',
                initialValue: rate,
                items: [
                  for (final r in {...a.rates, rate})
                    DropdownMenuItem(
                      value: r,
                      child: Text('Ryczałt ${rateLabel(r)}%'),
                    ),
                ],
                onChanged: (r) => setState(() => _rate = r),
              ),
            ],
          ),
          TextField(
            controller: _revenue,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: 'Przychód',
              suffixText: unit,
              hintText: typical(a.revenue),
              floatingLabelBehavior: FloatingLabelBehavior.always,
            ),
          ),
          TextField(
            controller: _costs,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: 'Koszty',
              suffixText: unit,
              hintText: 'domyślnie 0 zł',
              floatingLabelBehavior: FloatingLabelBehavior.always,
            ),
          ),
          TextField(
            controller: _social,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: 'ZUS',
              suffixText: unit,
              hintText: typical(a.social),
              floatingLabelBehavior: FloatingLabelBehavior.always,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          FilledButton.icon(
            onPressed: _count,
            icon: const Icon(Icons.calculate),
            label: const Text('Policz'),
          ),
        ],
      ),
    );
  }
}

/// The forms side by side: tax, health, both, and what is left, per month
/// or per year; the cheapest (the first) marked.
class _Table extends StatelessWidget {
  const new({required this.forms, required this.per});

  final List<FormCost> forms;
  final String per;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final best = context.statusColors.success;
    String sum(int g) => pln(per == 'month' ? g ~/ 12 : g);
    Widget cell(String text, {TextStyle? style, bool end = true}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs / 2),
      child: Text(
        text,
        style: style ?? t.bodySmall,
        textAlign: end ? TextAlign.end : TextAlign.start,
      ),
    );
    return AppCard(
      margin: const EdgeInsets.all(AppSpacing.xs),
      padding: const EdgeInsets.all(AppSpacing.sm),
      child: Table(
        columnWidths: const {0: FlexColumnWidth(1.2)},
        defaultVerticalAlignment: TableCellVerticalAlignment.bottom,
        children: [
          TableRow(
            children: [
              cell(per == 'month' ? 'zł/mies.' : 'zł/rok', end: false),
              for (final (i, f) in forms.indexed)
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    if (i == 0)
                      Text(
                        'Najtaniej',
                        style: t.labelSmall?.copyWith(color: best),
                      ),
                    cell(f.label, style: t.labelMedium),
                  ],
                ),
            ],
          ),
          for (final (label, g) in [
            ('Podatek', (FormCost f) => f.tax),
            ('Zdrowotna', (FormCost f) => f.health),
            ('Razem', (FormCost f) => f.total),
            ('Zostaje', (FormCost f) => f.onHand),
          ])
            TableRow(
              children: [
                cell(label, end: false),
                for (final f in forms)
                  cell(
                    sum(g(f)),
                    style: label == 'Zostaje'
                        ? t.bodySmall?.copyWith(fontWeight: FontWeight.bold)
                        : null,
                  ),
              ],
            ),
        ],
      ),
    );
  }
}

class _BreakEven extends StatelessWidget {
  const new({required this.a});

  final FormsAnswer a;

  @override
  Widget build(BuildContext context) {
    // The yearly costs from which a form costs no more than ryczałt;
    // a dash when no costs do it.
    String line(String name, int? g) => switch (g) {
      null => '$name: —',
      final g => '$name ≥ ${pln(g)}/rok · ${pln(g ~/ 12)}/mies.',
    };
    final t = Theme.of(context).textTheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('Koszty', style: t.labelMedium),
        Text(line('Skala', a.breakEvenSkala), style: t.bodySmall),
        Text(line('Liniowy', a.breakEvenLiniowy), style: t.bodySmall),
      ],
    );
  }
}
