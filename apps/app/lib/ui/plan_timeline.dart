import 'dart:math' as math;

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/steps.dart';
import 'package:material_ui/material_ui.dart';

/// Kontrola's timeline (GET /api/plan): what to do, left to right in time,
/// from the first of this month to the end of the month of the last day.
/// Each step is a row: its name and days ([FirmStep.when]) over a bar from
/// the day it can start (today at the soonest) to the day it is due; a step
/// with no due day runs on to the right edge, fading. A red line is today.
/// A tap on a row shows that step's card under the timeline, open.
class PlanTimeline extends StatefulWidget {
  const new({
    required this.steps,
    required this.today,
    required this.card,
    this.asked,
    super.key,
  });

  /// The steps with days, each with its place in the whole list.
  final List<(int, FirmStep)> steps;
  final DateTime today;

  /// The card of the step at that place in the whole list.
  final Widget Function(int i) card;

  /// The step whose card shows by itself, on the screen.
  final FirmStep? asked;

  @override
  State<PlanTimeline> createState() => _PlanTimelineState();
}

const _months = [
  'sty',
  'lut',
  'mar',
  'kwi',
  'maj',
  'cze',
  'lip',
  'sie',
  'wrz',
  'paź',
  'lis',
  'gru',
];

/// "2027-02-15" as a day (UTC, so no summer time shifts a day).
DateTime _day(String iso) => DateTime.utc(
  int.parse(iso.substring(0, 4)),
  int.parse(iso.substring(5, 7)),
  int.parse(iso.substring(8, 10)),
);

class _PlanTimelineState extends State<PlanTimeline> {
  /// The step whose card shows ([_id]), or none; by name, not by row, so a
  /// list loaded again (a step gone or moved) keeps it or drops it.
  String? _picked;

  final GlobalKey _card = GlobalKey();

  @override
  void initState() {
    super.initState();
    _show(widget.asked);
  }

  @override
  void didUpdateWidget(PlanTimeline old) {
    super.didUpdateWidget(old);
    if (widget.asked != old.asked) _show(widget.asked);
  }

  /// Opens the card of [s] and scrolls to it.
  void _show(FirmStep? s) {
    if (s == null) return;
    _picked = _id(s);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final card = _card.currentContext;
      if (card != null) Scrollable.ensureVisible(card);
    });
  }

  static String _id(FirmStep s) => '${s.title}\n${s.when}';

  static const _row = 44.0;
  static const _axis = 18.0;

  DateTime get _today =>
      DateTime.utc(widget.today.year, widget.today.month, widget.today.day);

  DateTime _start(FirmStep s) {
    final f = s.from == null ? null : _day(s.from!);
    return f == null || f.isBefore(_today) ? _today : f;
  }

  /// The due day (not before the start), or none: it runs on.
  DateTime? _end(FirmStep s) {
    if (s.due == null) return null;
    final d = _day(s.due!);
    final start = _start(s);
    return d.isBefore(start) ? start : d;
  }

  @override
  Widget build(BuildContext context) {
    final c = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final first = DateTime.utc(_today.year, _today.month);
    var last = DateTime.utc(_today.year, _today.month + 1);
    for (final (_, s) in widget.steps) {
      final e = _end(s) ?? _start(s);
      if (!e.isBefore(last)) last = DateTime.utc(e.year, e.month + 1);
    }
    final days = last.difference(first).inDays;
    final picked = widget.steps.indexWhere((e) => _id(e.$2) == _picked);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        LayoutBuilder(
          builder: (context, box) {
            final w = box.maxWidth;
            double x(DateTime d) => d.difference(first).inDays / days * w;
            final xt = x(_today) + w / days / 2;
            final todayLabel = 'dziś ${_today.day}.${_today.month}';
            final rows = widget.steps.length;
            return SizedBox(
              height: _axis * 2 + rows * _row,
              child: Stack(
                children: [
                  for (
                    var m = first;
                    m.isBefore(last);
                    m = DateTime.utc(m.year, m.month + 1)
                  ) ...[
                    Positioned(
                      left: x(m),
                      top: 0,
                      bottom: _axis,
                      child: Container(
                        width: 1,
                        color: c.outlineVariant.withValues(alpha: 0.5),
                      ),
                    ),
                    Positioned(
                      left: x(m) + 3,
                      top: 1,
                      child: Text(
                        m.month == 1 || m == first
                            ? '${_months[m.month - 1]} ${m.year}'
                            : _months[m.month - 1],
                        style: t.labelSmall?.copyWith(
                          color: c.onSurfaceVariant,
                        ),
                      ),
                    ),
                  ],
                  Positioned(
                    left: xt - 1,
                    top: _axis,
                    bottom: _axis,
                    child: Container(width: 2, color: c.error),
                  ),
                  Positioned(
                    left: (xt - 40).clamp(0, math.max(0, w - 80)),
                    width: 80,
                    bottom: 1,
                    child: Text(
                      todayLabel,
                      maxLines: 1,
                      textAlign: TextAlign.center,
                      style: t.labelSmall?.copyWith(color: c.error),
                    ),
                  ),
                  for (final (k, (_, s)) in widget.steps.indexed)
                    _rowOf(context, k, s, x, w),
                ],
              ),
            );
          },
        ),
        if (picked >= 0)
          KeyedSubtree(
            key: ValueKey(_picked),
            child: KeyedSubtree(
              key: _card,
              child: widget.card(widget.steps[picked].$1),
            ),
          )
        else
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(Icons.touch_app, size: 18, color: c.onSurfaceVariant),
              const SizedBox(width: AppSpacing.xs),
              Text(
                'Dotknij',
                style: t.bodySmall?.copyWith(color: c.onSurfaceVariant),
              ),
            ],
          ),
      ],
    );
  }

  /// Row [k]: the bar, the name over it (kept on the screen), all one tap.
  Widget _rowOf(
    BuildContext context,
    int k,
    FirmStep s,
    double Function(DateTime) x,
    double w,
  ) {
    final c = Theme.of(context).colorScheme;
    final on = _id(s) == _picked;
    final style = Theme.of(context).textTheme.labelMedium
        ?.copyWith(fontWeight: on ? FontWeight.bold : null);
    final end = _end(s);
    final x0 = x(_start(s));
    final x1 = end == null ? w : x(end.add(const Duration(days: 1)));
    final color = on ? c.tertiary : c.primary;
    final text = '${s.title} · ${s.when}';
    final tp = TextPainter(
      text: TextSpan(text: text, style: style),
      textDirection: TextDirection.ltr,
      maxLines: 1,
    )..layout();
    final left = math.max(0, math.min(x0, w - tp.width)).toDouble();
    tp.dispose();
    return Positioned(
      left: 0,
      right: 0,
      top: _axis + k * _row,
      height: _row,
      child: Semantics(
        button: true,
        selected: on,
        child: AppTap(
          onTap: () => setState(() => _picked = on ? null : _id(s)),
          child: Stack(
            children: [
              Positioned(
                left: x0,
                width: math.max(x1 - x0, 6),
                top: 28,
                height: 9,
                child: CustomPaint(painter: _Bar(color, open: end == null)),
              ),
              Positioned(
                left: left,
                width: w - left,
                top: 6,
                child: Text(
                  text,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: style,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// One step on the timeline; a step with no end fades out to the right.
class _Bar extends CustomPainter {
  const new(this.color, {required this.open});

  final Color color;
  final bool open;

  @override
  void paint(Canvas canvas, Size size) {
    final box = Offset.zero & size;
    final paint = Paint()..color = color;
    if (open) {
      paint.shader = LinearGradient(colors: [color, color.withValues(alpha: 0)])
          .createShader(box);
    }
    canvas.drawRRect(
      RRect.fromRectAndRadius(box, const Radius.circular(AppSpacing.xs)),
      paint,
    );
  }

  @override
  bool shouldRepaint(_Bar old) => old.color != color || old.open != open;
}
