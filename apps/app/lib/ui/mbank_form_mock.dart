/// mBank's account form "Rachunki firmowe" as a phone shows it in a
/// browser tab (guide.dart look "mbank"): the dark bar of
/// form.mbank.pl and mBank's coloured line, the bar of how far you are,
/// sections in capitals, framed fields with the label inside, blue drop-down
/// arrows and "?", radios, the info box, the red "dalej" and "cofnij".
library;

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/guide.dart';
import 'package:ksiegowosc_app/ui/mock_looks.dart';
import 'package:material_ui/material_ui.dart';

const _small = TextStyle(fontSize: 11);
const _stripe = [
  Color(0xFF2E7D32),
  Color(0xFFF7941D),
  Color(0xFF8CC63F),
  Color(0xFF0065B3),
  Color(0xFF00A650),
];

/// A run of radios with short labels ("Tak", "Nie") sits on one line.
bool _short(MockPart p) => p.kind == MockKind.choice && p.label.length <= 12;

class MbankFormMock extends StatelessWidget {
  const new({
    required this.title,
    required this.parts,
    this.progress,
    super.key,
  });

  final String title;
  final List<MockPart> parts;
  final int? progress;

  static Widget _labelled(MockPart p) => (p.value ?? '').isEmpty
      ? Text(p.label)
      : Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (p.label.isNotEmpty) Text(p.label, style: _small),
            Text(p.value!),
          ],
        );

  static Widget _field(MockPart p) {
    final box = InputDecorator(
      isFocused: p.focus,
      decoration: const InputDecoration(),
      child: Row(
        children: [
          Expanded(child: _labelled(p)),
          if (p.on) const Icon(Icons.expand_more),
          if (p.label.startsWith('Data')) const Icon(Icons.calendar_month),
        ],
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: box),
            if (p.help) ...[
              const SizedBox(width: 8),
              const Icon(Icons.help_outline),
            ],
          ],
        ),
        if (p.max case final m?)
          Padding(
            padding: EdgeInsets.only(right: p.help ? 32 : 0),
            child: Text(
              '${(p.value ?? '').length}/$m',
              textAlign: TextAlign.end,
              style: _small,
            ),
          ),
      ],
    );
  }

  static Widget _radio(MockPart p) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(
        p.kind == MockKind.check
            ? (p.on ? Icons.check_box : Icons.check_box_outline_blank)
            : (p.on ? Icons.radio_button_checked : Icons.radio_button_off),
        size: 20,
      ),
      const SizedBox(width: 8),
      Flexible(child: Text(p.label)),
    ],
  );

  static Widget _part(MockPart p) => switch (p.kind) {
    MockKind.section => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: AppSpacing.md),
        Text(
          p.label.toUpperCase(),
          style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
        ),
        const Divider(),
      ],
    ),
    MockKind.text when (p.value ?? '').isNotEmpty && p.on => InputDecorator(
      decoration: const InputDecoration(),
      child: Row(
        children: [
          Expanded(child: _labelled(p)),
          const Icon(Icons.expand_more),
        ],
      ),
    ),
    MockKind.text when (p.value ?? '').isNotEmpty => Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      child: _labelled(p),
    ),
    MockKind.card => AppCard(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.info, size: 20),
          const SizedBox(width: 8),
          Expanded(child: Text(p.label)),
        ],
      ),
    ),
    MockKind.field => _field(p),
    MockKind.choice || MockKind.check || MockKind.toggle => _radio(p),
    MockKind.add => Row(
      children: [
        const Icon(Icons.add_circle_outline),
        const SizedBox(width: 8),
        Expanded(child: Text(p.label)),
      ],
    ),
    MockKind.button => mockButton(p.label, second: p.on),
    _ => Text(p.label),
  };

  /// The parts in order; a run of short radios becomes one line.
  List<Widget> _rows() {
    final out = <Widget>[];
    for (var i = 0; i < parts.length; i++) {
      if (_short(parts[i])) {
        final run = [
          for (var j = i; j < parts.length && _short(parts[j]); j++) parts[j],
        ];
        i += run.length - 1;
        out.add(
          Row(
            children: [
              for (final p in run)
                Expanded(child: markRing(_radio(p), mark: p.mark)),
            ],
          ),
        );
      } else {
        out.add(markRing(_part(parts[i]), mark: parts[i].mark));
      }
    }
    return out;
  }

  @override
  Widget build(BuildContext context) => mockFrame(
    Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const AppPanel(
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            child: Row(
              children: [
                Icon(Icons.close, size: 18),
                SizedBox(width: 8),
                Icon(Icons.lock, size: 14),
                Expanded(
                  child: Text(
                    'form.mbank.pl',
                    style: TextStyle(fontWeight: FontWeight.bold),
                  ),
                ),
                Icon(Icons.arrow_back, size: 18),
                SizedBox(width: 10),
                Icon(Icons.refresh, size: 18),
                SizedBox(width: 10),
                Icon(Icons.open_in_browser, size: 18),
              ],
            ),
          ),
        ),
        Row(
          children: [
            for (final c in _stripe)
              Expanded(child: Container(height: 3, color: c)),
          ],
        ),
        Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const Icon(Icons.chevron_left),
                  Expanded(child: Text(title)),
                  const Icon(Icons.close),
                ],
              ),
              if (progress case final n?) ...[
                Align(
                  alignment: Alignment(n / 50 - 1, 0),
                  child: Text('$n%', style: _small),
                ),
                LinearProgressIndicator(value: n / 100),
              ],
              ..._rows(),
            ],
          ),
        ),
      ],
    ),
  );
}
