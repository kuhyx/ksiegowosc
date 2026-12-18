// The charts and tables of the Oszczędzanie tab (savings_screen.dart).
import 'dart:math' as math;

import 'package:design_system/design_system.dart';
import 'package:material_ui/material_ui.dart';

/// A card with a title (and a grey line under it) over [children].
class Section extends StatelessWidget {
  const new(this.title, this.children, {super.key, this.under});

  final String title;
  final String? under;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: t.titleMedium),
            if (under != null) Text(under!, style: t.bodySmall),
            const SizedBox(height: AppSpacing.sm),
            ...children,
          ],
        ),
      ),
    );
  }
}

/// Distinct hues for a chart's parts; the last ("Pozostałe") grey.
List<Color> chartColors(BuildContext context, int n) {
  final c = Theme.of(context).colorScheme;
  final s = context.statusColors;
  final hues = [c.primary, c.tertiary, s.warning, s.success, s.danger, s.info];
  return [
    for (var i = 0; i < n; i++)
      if (i == n - 1 && n > 1) c.outline else hues[i % hues.length],
  ];
}

/// under each, its whole as the tooltip.
/// Bars side by side, each a stack of parts, as tall as the space; a label
class Bars extends StatelessWidget {
  const new({super.key, required this.columns});

  final List<(String, List<(Color, int)>, String)> columns;

  @override
  Widget build(BuildContext context) {
    var top = 1;
    for (final (_, parts, _) in columns) {
      top = math.max(top, parts.fold(0, (a, p) => a + math.max(0, p.$2)));
    }
    final small = Theme.of(context).textTheme.bodySmall;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (label, parts, tip) in columns)
          Expanded(
            child: Tooltip(
              message: tip,
              child: Column(
                children: [
                  Expanded(
                    child: LayoutBuilder(
                      builder: (context, box) => Column(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          for (final (color, v) in parts.reversed)
                            if (v > 0)
                              Container(
                                width: math.min(18, box.maxWidth * 0.7),
                                height: box.maxHeight * v / top,
                                color: color,
                              ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(label, style: small, maxLines: 1),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// The colour key under a chart.
class Legend extends StatelessWidget {
  const new(this.items, {super.key});

  final List<(Color, String)> items;

  @override
  Widget build(BuildContext context) {
    final small = Theme.of(context).textTheme.bodySmall;
    return Wrap(
      spacing: AppSpacing.md,
      runSpacing: AppSpacing.xs,
      children: [
        for (final (c, l) in items)
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.circle, size: AppSpacing.sm, color: c),
              const SizedBox(width: AppSpacing.xs),
              Text(l, style: small),
            ],
          ),
      ],
    );
  }
}

/// right; with [shares] a thin bar under each row's name.
/// A small table: the first column wide and to the left, the rest to the
class SmallTable extends StatelessWidget {
  const new({super.key, required this.head, required this.rows, this.shares});

  final List<String> head;
  final List<List<String>> rows;
  final List<double>? shares;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final c = Theme.of(context).colorScheme;
    Widget row(List<String> cells, TextStyle? style) => Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final (i, cell) in cells.indexed)
          Expanded(
            flex: i == 0 ? 3 : 2,
            child: Text(
              cell,
              style: style,
              textAlign: i == 0 ? TextAlign.start : TextAlign.end,
            ),
          ),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        row(head, t.labelMedium?.copyWith(color: c.onSurfaceVariant)),
        const Divider(height: AppSpacing.sm),
        for (final (i, r) in rows.indexed)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 3),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                row(r, t.bodyMedium),
                if (shares case final s?)
                  FractionallySizedBox(
                    widthFactor: s[i].clamp(0.0, 1.0),
                    child: Container(height: 3, color: c.primary),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}
