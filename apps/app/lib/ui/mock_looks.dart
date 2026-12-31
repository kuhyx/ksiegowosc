/// Drawn screens in the look of the place they copy (guide.dart `look`):
/// The provider's phone app ("provider") here, mBank's account form in
/// mbank_form_mock.dart.
library;

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/guide.dart';
import 'package:material_ui/material_ui.dart';

/// [w] as the picked card when it is the one you tap.
Widget markRing(Widget w, {required bool mark}) => Padding(
  padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
  child: mark
      ? AppCard(
          key: const ValueKey('mark'),
          selected: true,
          padding: const EdgeInsets.all(AppSpacing.xs),
          child: w,
        )
      : w,
);

/// The frame of a drawn screen.
Widget mockFrame(Widget child) =>
    AppCard(padding: EdgeInsets.zero, child: child);

/// A drawn button: the look of a button, with nothing to press.
Widget mockButton(String label, {bool second = false}) {
  void nothing() {}
  return Semantics(
    label: label,
    excludeSemantics: true,
    child: ExcludeFocus(
      child: IgnorePointer(
        child: second
            ? OutlinedButton(onPressed: nothing, child: Text(label))
            : FilledButton(onPressed: nothing, child: Text(label)),
      ),
    ),
  );
}

const _small = TextStyle(fontSize: 12);
const _dark = TextStyle(fontWeight: FontWeight.w600);

/// The icons by the keys and list lines of the drawn app; a name not listed
/// here gets a plain circle.
const _icons = <String, IconData>{
  'Dodaj koszt': Icons.photo_camera_outlined,
  'Nowa faktura': Icons.add,
  'Przelew': Icons.swap_horiz,
  'Statystyki': Icons.pie_chart_outline,
  'Start': Icons.home_outlined,
  'Przychody': Icons.description_outlined,
  'Koszty': Icons.account_balance_wallet_outlined,
  'Księgowość': Icons.folder_shared_outlined,
  'Konto': Icons.credit_card,
  'Dokumenty': Icons.insert_drive_file_outlined,
  'Pomoc': Icons.help_outline,
  'Ustawienia': Icons.settings_outlined,
  'Termin płatności': Icons.calendar_today_outlined,
};

/// The provider's phone app, drawn: cards, lists, keys with their names, a
/// switch, a button and the bottom bar.
class ProviderAppMock extends StatelessWidget {
  const new({required this.title, required this.parts, super.key});

  final String title;
  final List<MockPart> parts;

  static Widget _avatar(MockPart p) => markRing(
    const CircleAvatar(
      key: ValueKey('avatar'),
      radius: 16,
      child: Icon(Icons.person_outline, size: 18),
    ),
    mark: p.mark,
  );

  /// A round key with its name under it; the first one is filled.
  static Widget _tile(MockPart p, {required bool first}) => markRing(
    Column(
      children: [
        Builder(
          builder: (context) {
            final scheme = Theme.of(context).colorScheme;
            return CircleAvatar(
              radius: 18,
              backgroundColor: first ? scheme.primary : null,
              child: Icon(
                _icons[p.label] ?? Icons.circle_outlined,
                size: 18,
                color: first ? scheme.onPrimary : null,
              ),
            );
          },
        ),
        const SizedBox(height: 4),
        Text(
          p.label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 11),
        ),
      ],
    ),
    mark: p.mark,
  );

  /// A line of a list card: icon, name, value, ">".
  static Widget _row(MockPart p) => markRing(
    Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          Icon(_icons[p.label] ?? Icons.circle_outlined, size: 18),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              p.label,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
          if ((p.value ?? '').isNotEmpty)
            Text(
              p.value!,
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
            ),
          const Icon(Icons.chevron_right, size: 18),
        ],
      ),
    ),
    mark: p.mark,
  );

  /// A key of the bottom bar; the open one is in the accent.
  static Widget _tab(MockPart p) => markRing(
    Builder(
      builder: (context) {
        final c = p.on ? Theme.of(context).colorScheme.primary : null;
        return Column(
          children: [
            Icon(_icons[p.label] ?? Icons.circle_outlined, size: 18, color: c),
            Text(
              p.label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 10,
                color: c,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        );
      },
    ),
    mark: p.mark,
  );

  /// The parts in order: a run of tiles is one line, a run of list lines one
  /// card, a run of tabs the bar at the bottom.
  List<Widget> _body() {
    final out = <Widget>[];
    for (var i = 0; i < parts.length;) {
      final k = parts[i].kind;
      var j = i;
      while (j < parts.length && parts[j].kind == k) {
        j++;
      }
      final run = parts.sublist(i, j);
      out.add(switch (k) {
        MockKind.avatar => Row(
          children: [
            for (final p in run) _avatar(p),
            const Expanded(
              child: Text(
                'Biuro',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w900,
                  fontStyle: FontStyle.italic,
                ),
              ),
            ),
            const SizedBox(width: 40),
          ],
        ),
        MockKind.tile => Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(
            children: [
              for (final (n, p) in run.indexed)
                Expanded(child: _tile(p, first: n == 0)),
            ],
          ),
        ),
        MockKind.row => AppCard(
          margin: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.md,
            vertical: AppSpacing.xs,
          ),
          child: Column(children: [for (final p in run) _row(p)]),
        ),
        MockKind.tab => Column(
          children: [
            const Divider(),
            Row(children: [for (final p in run) Expanded(child: _tab(p))]),
          ],
        ),
        _ => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [for (final p in run) markRing(_part(p), mark: p.mark)],
        ),
      });
      i = j;
    }
    return out;
  }

  /// One part; a title (and a kind drawn in [_body]) is the centred name.
  Widget _part(MockPart p) => switch (p.kind) {
    MockKind.text => Text(p.label, textAlign: TextAlign.center, style: _dark),
    MockKind.add => AppCard(
      child: Row(
        children: [
          const CircleAvatar(radius: 16, child: Icon(Icons.add)),
          const SizedBox(width: 10),
          Text(p.label, style: const TextStyle(fontWeight: FontWeight.bold)),
        ],
      ),
    ),
    MockKind.section => Text(
      p.label.toUpperCase(),
      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
    ),
    MockKind.card => AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(p.label, style: const TextStyle(fontWeight: FontWeight.bold)),
          Text(p.value ?? '', style: _small),
        ],
      ),
    ),
    MockKind.field => InputDecorator(
      decoration: const InputDecoration(),
      child: (p.value ?? '').isEmpty
          ? Text(p.label, style: _dark)
          : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(p.label, style: _small),
                Text(p.value!, style: _dark),
              ],
            ),
    ),
    MockKind.toggle || MockKind.check || MockKind.choice => Row(
      mainAxisAlignment: MainAxisAlignment.end,
      children: [
        Flexible(
          child: Text(
            p.label,
            textAlign: TextAlign.end,
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
        Checkbox(value: p.on, onChanged: null),
      ],
    ),
    MockKind.button => mockButton(p.label),
    _ => Text(
      p.label,
      textAlign: TextAlign.center,
      style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
    ),
  };

  @override
  Widget build(BuildContext context) => mockFrame(
    Padding(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (parts.firstOrNull?.kind != MockKind.avatar) ...[
            const Align(
              alignment: Alignment.centerLeft,
              child: CircleAvatar(
                radius: 16,
                child: Icon(Icons.arrow_back, size: 18),
              ),
            ),
            const SizedBox(height: 8),
            if (title.isNotEmpty)
              Text(
                title,
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.bold,
                ),
              ),
            const SizedBox(height: 8),
          ],
          ..._body(),
        ],
      ),
    ),
  );
}
