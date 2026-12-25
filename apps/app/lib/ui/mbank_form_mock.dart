/// mBank's account form "Rachunki firmowe" as a phone shows it in a
/// browser tab (guide.dart look "mbank"): the dark bar of
/// form.mbank.pl and mBank's coloured line, the bar of how far you are,
/// sections in capitals, framed fields with the label inside, blue drop-down
/// arrows and "?", radios, the info box, the red "dalej" and "cofnij".
library;

import 'package:ksiegowosc_app/guide.dart';
import 'package:ksiegowosc_app/ui/mock_looks.dart';
import 'package:material_ui/material_ui.dart';

const _red = Color(0xFFB00000);
const _blue = Color(0xFF0B5CAD);
const _grey = Color(0xFF6B6B6B);
const _line = Color(0xFFBDBDBD);
const _small = TextStyle(fontSize: 11, color: _grey);
const _dark = TextStyle(color: Color(0xFF222222));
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

  static Widget _labelled(MockPart p, {Color label = _grey}) =>
      (p.value ?? '').isEmpty
      ? Text(p.label, style: const TextStyle(color: _grey))
      : Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (p.label.isNotEmpty)
              Text(p.label, style: _small.copyWith(color: label)),
            Text(p.value!, style: _dark),
          ],
        );

  static Widget _field(MockPart p) {
    final box = Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(
          color: p.focus ? _blue : const Color(0xFF555555),
          width: p.focus ? 2 : 1,
        ),
      ),
      child: Row(
        children: [
          Expanded(child: _labelled(p, label: p.focus ? _blue : _grey)),
          if (p.on) const Icon(Icons.expand_more, color: _blue),
          if (p.label.startsWith('Data'))
            const Icon(Icons.calendar_month, color: _blue),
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
              const Icon(Icons.help_outline, color: _blue),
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
        color: p.on ? _blue : _grey,
        size: 20,
      ),
      const SizedBox(width: 8),
      Flexible(child: Text(p.label, style: _dark)),
    ],
  );

  static Widget _part(MockPart p) => switch (p.kind) {
    MockKind.section => Container(
      padding: const EdgeInsets.only(top: 12, bottom: 4),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: _line)),
      ),
      child: Text(
        p.label.toUpperCase(),
        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
      ),
    ),
    MockKind.text when (p.value ?? '').isNotEmpty && p.on => Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      color: const Color(0xFFF0F0F0),
      child: Row(
        children: [
          Expanded(child: _labelled(p)),
          const Icon(Icons.expand_more, color: _grey),
        ],
      ),
    ),
    MockKind.text when (p.value ?? '').isNotEmpty => Padding(
      padding: const EdgeInsets.symmetric(horizontal: 12),
      child: _labelled(p),
    ),
    MockKind.card => Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(color: const Color(0xFFE0E0E0)),
        boxShadow: const [BoxShadow(color: Color(0x22000000), blurRadius: 4)],
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.info, color: Color(0xFF43A047), size: 20),
          const SizedBox(width: 8),
          Expanded(child: Text(p.label, style: _dark)),
        ],
      ),
    ),
    MockKind.field => _field(p),
    MockKind.choice || MockKind.check || MockKind.toggle => _radio(p),
    MockKind.add => Row(
      children: [
        const Icon(Icons.add_circle_outline, color: _blue),
        const SizedBox(width: 8),
        Expanded(child: Text(p.label, style: _dark)),
      ],
    ),
    MockKind.button => Container(
      padding: const EdgeInsets.symmetric(vertical: 10),
      decoration: BoxDecoration(
        color: p.on ? Colors.white : _red,
        border: Border.all(color: p.on ? _line : _red),
        borderRadius: BorderRadius.circular(24),
      ),
      alignment: Alignment.center,
      child: Text(
        p.label,
        style: TextStyle(
          color: p.on ? _red : Colors.white,
          fontWeight: FontWeight.bold,
        ),
      ),
    ),
    _ => Text(p.label, style: _dark),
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
        Container(
          color: const Color(0xFF231F1C),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          child: const Row(
            children: [
              Icon(Icons.close, color: Colors.white, size: 18),
              SizedBox(width: 8),
              Icon(Icons.lock, color: Colors.white, size: 14),
              Text(
                'form.mbank.pl',
                style: TextStyle(
                  color: Colors.white,
                  fontWeight: FontWeight.bold,
                ),
              ),
              Spacer(),
              Icon(Icons.arrow_back, color: Colors.white70, size: 18),
              SizedBox(width: 10),
              Icon(Icons.refresh, color: Colors.white70, size: 18),
              SizedBox(width: 10),
              Icon(Icons.open_in_browser, color: Colors.white70, size: 18),
            ],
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
                  const Icon(Icons.chevron_left, color: _blue),
                  Expanded(child: Text(title, style: _dark)),
                  const Icon(Icons.close, color: _blue),
                ],
              ),
              if (progress case final n?) ...[
                Align(
                  alignment: Alignment(n / 50 - 1, 0),
                  child: Text('$n%', style: _small),
                ),
                // one-look: content, a drawing of mBank's own bar
                LinearProgressIndicator(
                  value: n / 100,
                  // one-look: content
                  minHeight: 2,
                  color: _blue,
                  // one-look: content
                  backgroundColor: const Color(0xFFE0E0E0),
                ),
              ],
              ..._rows(),
            ],
          ),
        ),
      ],
    ),
    Colors.white,
  );
}
