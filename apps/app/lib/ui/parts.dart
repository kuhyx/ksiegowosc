import 'dart:math' as math;

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:material_ui/material_ui.dart';

/// A small label over a bold sum that shrinks to fit its column, and an
/// optional grey line under it; three of these share a row on Start.
class SmallSum extends StatelessWidget {
  const new({
    required this.label,
    required this.grosze,
    this.sign = false,
    this.under,
    super.key,
  });

  final String label;
  final int grosze;

  /// Puts a "+" before a sum above zero (a gain).
  final bool sign;
  final String? under;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: t.bodySmall, maxLines: 2),
        // A gap on the right, so a long sum never runs into the next one.
        Padding(
          padding: const EdgeInsetsDirectional.only(end: AppSpacing.sm),
          child: FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              '${sign && grosze > 0 ? '+ ' : ''}${pln(grosze)}',
              style: t.titleMedium?.copyWith(fontWeight: FontWeight.bold),
            ),
          ),
        ),
        if (under != null) Text(under!, style: t.bodySmall),
      ],
    );
  }
}

/// A sale's payment mark: paid, to pay or late; nothing for a cost.
class PayPill extends StatelessWidget {
  const new(this.state, {super.key});

  final PayState state;

  @override
  Widget build(BuildContext context) {
    final s = context.statusColors;
    final (String text, Color fill) = switch (state) {
      PayState.paid => ('ZAPŁACONO', s.success),
      PayState.open => ('DO ZAPŁATY', s.warning),
      PayState.late => ('PO TERMINIE', s.danger),
      PayState.unknown => ('', s.info),
    };
    if (text.isEmpty) return const SizedBox.shrink();
    return DecoratedBox(
      decoration: BoxDecoration(
        color: fill,
        borderRadius: BorderRadius.circular(AppRadius.lg),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.sm,
          vertical: AppSpacing.xs,
        ),
        child: Text(
          text,
          style: TextStyle(
            color: s.onStatus,
            fontSize: AppTextSize.caption,
            fontWeight: FontWeight.bold,
          ),
        ),
      ),
    );
  }
}

/// "LISTOPAD 2026" over a month's group of invoices.
class MonthHeader extends StatelessWidget {
  const new(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(
      AppSpacing.md,
      AppSpacing.md,
      AppSpacing.md,
      AppSpacing.xs,
    ),
    child: Text(
      text,
      style: Theme.of(context).textTheme.labelLarge
          ?.copyWith(letterSpacing: 1.5),
    ),
  );
}

/// A round key with a label under it, as in the provider's row on Start; the
/// row gives each key an equal share of its width.
class RoundAction extends StatelessWidget {
  const new({
    required this.icon,
    required this.label,
    required this.onTap,
    super.key,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(AppRadius.md),
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.xs),
          child: Column(
            children: [
              DecoratedBox(
                decoration: BoxDecoration(
                  color: c.primary,
                  shape: BoxShape.circle,
                ),
                child: Padding(
                  padding: const EdgeInsets.all(AppSpacing.sm),
                  child: Icon(
                    icon,
                    size: AppTextSize.title,
                    color: c.onPrimary,
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
              Text(
                label,
                textAlign: TextAlign.center,
                maxLines: 2,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A screen's [children] top to bottom, filling it: an [Expanded] child
/// takes what is left, so the page fits the phone with no scrolling. On a
/// screen shorter than [minHeight] it scrolls rather than cut anything off.
class FitBody extends StatelessWidget {
  const new({required this.children, this.minHeight = 560, super.key});

  final List<Widget> children;
  final double minHeight;

  @override
  Widget build(BuildContext context) => Center(
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 960),
      child: LayoutBuilder(
        builder: (context, box) {
          final page = Padding(
            padding: const EdgeInsets.all(AppSpacing.sm),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: children,
            ),
          );
          if (box.maxHeight >= minHeight) return page;
          return SingleChildScrollView(
            child: SizedBox(height: minHeight, child: page),
          );
        },
      ),
    ),
  );
}

/// Each month's income (green) and costs (red) as two bars, as tall as the
/// space they get.
class MonthBars extends StatelessWidget {
  const new({required this.months, super.key});

  final List<BookMonth> months;

  @override
  Widget build(BuildContext context) {
    var top = 1;
    for (final m in months) {
      top = math.max(top, math.max(m.income, m.costs));
    }
    final s = context.statusColors;
    Widget bar(int v, Color c) => FractionallySizedBox(
      heightFactor: v <= 0 ? 0 : math.max(0.02, v / top),
      child: Container(
        width: AppSpacing.sm,
        decoration: BoxDecoration(
          color: c,
          borderRadius: const BorderRadius.vertical(
            top: Radius.circular(AppSpacing.xs),
          ),
        ),
      ),
    );
    final small = Theme.of(context).textTheme.bodySmall;
    return Semantics(
      label: 'Przychody i koszty w każdym miesiącu',
      child: Column(
        children: [
          Expanded(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final m in months)
                  Expanded(
                    child: Column(
                      children: [
                        Expanded(
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              bar(m.income, s.success),
                              const SizedBox(width: 2),
                              bar(m.costs, s.danger),
                            ],
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        Text(monthShort(m.period), style: small),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(Icons.circle, size: AppSpacing.sm, color: s.success),
              Text(' przychody   ', style: small),
              Icon(Icons.circle, size: AppSpacing.sm, color: s.danger),
              Text(' koszty', style: small),
            ],
          ),
        ],
      ),
    );
  }
}
