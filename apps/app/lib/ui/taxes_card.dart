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
    return AppCard(
      margin: const EdgeInsets.all(AppSpacing.xs),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xs,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SmallSum(label: 'Razem', grosze: month.total),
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
                    '${_cap(name.split(' ').first)}: wstępnie',
                    style: t.bodySmall,
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

String _cap(String w) => '${w[0].toUpperCase()}${w.substring(1)}';

/// [left] and [right] at the two ends of a line; with large letters [right]
/// goes under [left] instead of being cut off.
class _Sides extends StatelessWidget {
  const new({required this.left, required this.right});

  final Widget left;
  final Widget? right;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: double.infinity,
    child: Wrap(
      spacing: AppSpacing.sm,
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [left, ?right],
    ),
  );
}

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
        _Sides(
          left: Text('${i.kind} za $month', style: t.titleSmall),
          right: Wrap(
            spacing: AppSpacing.sm,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (i.paid) const PayStatus(PayState.paid),
              Text(i.amount == null ? 'nieznane' : pln(i.amount)),
            ],
          ),
        ),
        for (final (label, grosze) in i.parts ?? const <(String, int)>[])
          _Sides(
            left: Text(label, style: t.bodySmall),
            right: Text(pln(grosze), style: t.bodySmall),
          ),
        if (!i.paid) ...[
          const SizedBox(height: AppSpacing.xs),
          _Sides(
            left: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  Icons.schedule,
                  size: 16,
                  color: late ? context.statusColors.danger : null,
                ),
                const SizedBox(width: AppSpacing.xs),
                Flexible(
                  child: Text('Termin: ${plDate(i.payBy)}', style: t.bodySmall),
                ),
              ],
            ),
            right: i.transfer == null
                ? null
                : FilledButton.icon(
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
          ),
        ],
        if (i.diff)
          Text(
            '≠ biuro',
            style: t.bodySmall?.copyWith(color: context.statusColors.danger),
          ),
      ],
    );
  }
}
