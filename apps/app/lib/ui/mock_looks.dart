/// Drawn screens in the look of the place they copy (guide.dart `look`):
/// The provider's phone app ("provider") here, mBank's account form in
/// mbank_form_mock.dart; both as on the phone on 12.12.2026.
library;

import 'package:ksiegowosc_app/guide.dart';
import 'package:material_ui/material_ui.dart';

const _red = Color(0xFFD00000);
const _providerBlue = Color(0xFF1E88E5);
const _grey = Color(0xFF6B6B6B);

/// [w] with a red ring when it is the one you tap.
Widget markRing(Widget w, {required bool mark}) => Padding(
  padding: const EdgeInsets.symmetric(vertical: 4),
  child: mark
      ? DecoratedBox(
          key: const ValueKey('mark'),
          decoration: BoxDecoration(
            border: Border.all(color: _red, width: 3),
            borderRadius: BorderRadius.circular(6),
          ),
          child: Padding(padding: const EdgeInsets.all(4), child: w),
        )
      : w,
);

/// The rounded frame of a drawn screen, on [bg].
Widget mockFrame(Widget child, Color bg) => ClipRRect(
  borderRadius: BorderRadius.circular(12),
  child: DecoratedBox(
    decoration: BoxDecoration(
      color: bg,
      border: Border.all(color: const Color(0xFF9E9E9E)),
      borderRadius: BorderRadius.circular(12),
    ),
    child: child,
  ),
);

const _small = TextStyle(fontSize: 12, color: _grey);
const _dark = TextStyle(color: Color(0xFF222222), fontWeight: FontWeight.w600);

/// The icons the provider's phone app puts by its keys and list lines (13.12.2026).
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
  'Usługi dodatkowe': Icons.payments_outlined,
  'Mobilna autoryzacja': Icons.history,
  'Dokumenty': Icons.insert_drive_file_outlined,
  'Polecaj biuro i zarabiaj': Icons.sell_outlined,
  'Wsparcie biura': Icons.chat_bubble_outline,
  'Pomoc': Icons.help_outline,
  'Ustawienia': Icons.settings_outlined,
  'Termin płatności': Icons.calendar_today_outlined,
  'Numer konta na fakturze': Icons.pin_outlined,
  'Domyślny sposób zapłaty': Icons.account_balance_wallet_outlined,
  'Integracja z KSeF': Icons.integration_instructions_outlined,
  'Połącz konto z innego banku': Icons.account_balance_outlined,
  'Ustawienia bankowości': Icons.tune,
};

/// The provider's phone app: a grey page, a round back key (or, on Start, the
/// round person key and the blue name), white rounded cards and lists, round
/// keys with their names, a switch, a wide blue button, the bottom bar.
class ProviderAppMock extends StatelessWidget {
  const new({required this.title, required this.parts, super.key});

  final String title;
  final List<MockPart> parts;

  static final _card = BoxDecoration(
    color: Colors.white,
    borderRadius: BorderRadius.circular(14),
  );

  static Widget _avatar(MockPart p) => markRing(
    const CircleAvatar(
      key: ValueKey('avatar'),
      radius: 16,
      backgroundColor: Color(0xFFE4E6EA),
      child: Icon(Icons.person_outline, size: 18, color: _grey),
    ),
    mark: p.mark,
  );

  /// A round key with its name under it; the first one is filled blue.
  static Widget _tile(MockPart p, {required bool first}) => markRing(
    Column(
      children: [
        CircleAvatar(
          radius: 18,
          backgroundColor: first ? _providerBlue : const Color(0xFFE3EEFB),
          child: Icon(
            _icons[p.label] ?? Icons.circle_outlined,
            size: 18,
            color: first ? Colors.white : _providerBlue,
          ),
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

  /// A line of a white list: icon, name, value, ">".
  static Widget _row(MockPart p) => markRing(
    Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          Icon(
            _icons[p.label] ?? Icons.circle_outlined,
            size: 18,
            color: _grey,
          ),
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
          const Icon(Icons.chevron_right, size: 18, color: _grey),
        ],
      ),
    ),
    mark: p.mark,
  );

  /// A key of the bottom bar; the open one is blue.
  static Widget _tab(MockPart p) {
    final c = p.on ? _providerBlue : const Color(0xFF444444);
    return markRing(
      Column(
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
      ),
      mark: p.mark,
    );
  }

  /// The parts in order: a run of tiles is one line, a run of list lines one
  /// white card, a run of tabs the bar at the bottom.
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
                  color: _providerBlue,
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
        MockKind.row => Container(
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          decoration: _card,
          child: Column(children: [for (final p in run) _row(p)]),
        ),
        MockKind.tab => Container(
          margin: const EdgeInsets.only(top: 12),
          padding: const EdgeInsets.only(top: 8),
          decoration: const BoxDecoration(
            border: Border(top: BorderSide(color: Color(0xFFDDDDDD))),
          ),
          child: Row(children: [for (final p in run) Expanded(child: _tab(p))]),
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
    MockKind.text => Text(
      p.label,
      textAlign: TextAlign.center,
      style: const TextStyle(fontWeight: FontWeight.w600, color: _grey),
    ),
    MockKind.add => Container(
      padding: const EdgeInsets.all(12),
      decoration: _card,
      child: Row(
        children: [
          const CircleAvatar(
            radius: 16,
            backgroundColor: Color(0xFFEDEEF0),
            child: Icon(Icons.add, color: _grey),
          ),
          const SizedBox(width: 10),
          Text(p.label, style: const TextStyle(fontWeight: FontWeight.bold)),
        ],
      ),
    ),
    MockKind.section => Text(
      p.label.toUpperCase(),
      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
    ),
    MockKind.card => Container(
      padding: const EdgeInsets.all(12),
      decoration: _card,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(p.label, style: const TextStyle(fontWeight: FontWeight.bold)),
          Text(p.value ?? '', style: _small),
        ],
      ),
    ),
    MockKind.field => Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(color: const Color(0xFFBDBDBD)),
        borderRadius: BorderRadius.circular(8),
      ),
      child: (p.value ?? '').isEmpty
          ? Text(
              p.label,
              style: const TextStyle(fontWeight: FontWeight.w600, color: _grey),
            )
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
        Switch(value: p.on, onChanged: null),
      ],
    ),
    MockKind.button => Container(
      padding: const EdgeInsets.symmetric(vertical: 12),
      decoration: BoxDecoration(
        color: _providerBlue,
        borderRadius: BorderRadius.circular(8),
      ),
      alignment: Alignment.center,
      child: Text(
        p.label,
        style: const TextStyle(
          color: Colors.white,
          fontWeight: FontWeight.bold,
        ),
      ),
    ),
    _ => Text(
      p.label,
      textAlign: TextAlign.center,
      style: const TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.bold,
        color: _grey,
      ),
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
                backgroundColor: Color(0xFFE4E6EA),
                child: Icon(Icons.arrow_back, size: 18, color: _grey),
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
    // Start is white, the other screens grey.
    parts.firstOrNull?.kind == MockKind.avatar
        ? Colors.white
        : const Color(0xFFF2F3F5),
  );
}
