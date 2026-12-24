import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/taxes.dart';
import 'package:ksiegowosc_app/ui/parts.dart';
import 'package:ksiegowosc_app/ui/pay_screen.dart';
import 'package:material_ui/material_ui.dart';

/// "Podatki i ZUS" on Start: the month's sum, then ZUS (with
/// its parts), PIT and VAT, each ZAPŁACONO or "Opłać do" a day one work
/// day before the real deadline, with Zapłać once the sum is final.
class TaxesCard extends StatelessWidget {
  const new({required this.month, super.key});

  final TaxMonth month;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final name = monthName(month.period);
    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.sm,
          vertical: AppSpacing.xs,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SmallSum(label: 'Podatki i ZUS', grosze: month.total),
            for (final i in month.items) ...[
              const Divider(),
              _Item(item: i, month: name, today: month.today),
            ],
            if (!month.booked) ...[
              const Divider(),
              Row(
                children: [
                  Icon(Icons.info, color: context.statusColors.warning),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      '${_cap(name.split(' ').first)} nie został jeszcze '
                      'zaksięgowany. Kwoty podatków mogą ulec zmianie.',
                      style: t.bodySmall,
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

String _cap(String w) => '${w[0].toUpperCase()}${w.substring(1)}';

class _Item extends StatelessWidget {
  const new({required this.item, required this.month, required this.today});

  final TaxItem item;
  final String month;
  final String today;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final i = item;
    final late = !i.paid && daysTo(today, i.payBy) < 0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(child: Text('${i.kind} za $month', style: t.titleSmall)),
            if (i.paid) ...[
              const PayPill(PayState.paid),
              const SizedBox(width: AppSpacing.sm),
            ],
            Text(i.amount == null ? 'jeszcze nie wiadomo' : pln(i.amount)),
          ],
        ),
        for (final (label, grosze) in i.parts ?? const <(String, int)>[])
          Row(
            children: [
              Expanded(child: Text(label, style: t.bodySmall)),
              Text(pln(grosze), style: t.bodySmall),
            ],
          ),
        if (!i.paid) ...[
          const SizedBox(height: AppSpacing.xs),
          Row(
            children: [
              Icon(
                Icons.schedule,
                size: 16,
                color: late ? context.statusColors.danger : null,
              ),
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: Text('Opłać do ${plDate(i.payBy)}', style: t.bodySmall),
              ),
              if (i.transfer != null)
                FilledButton.icon(
                  onPressed: () => showModalBottomSheet<void>(
                    context: context,
                    isScrollControlled: true,
                    builder: (_) => SafeArea(
                      child: SingleChildScrollView(
                        child: TransferCard(t: i.transfer!, today: today),
                      ),
                    ),
                  ),
                  icon: const Icon(Icons.payments),
                  label: const Text('Zapłać'),
                ),
            ],
          ),
        ],
        if (i.diff)
          Text(
            'Kwota różni się od tej w biurze: sprawdź na liście terminów.',
            style: t.bodySmall?.copyWith(color: context.statusColors.danger),
          ),
      ],
    );
  }
}
