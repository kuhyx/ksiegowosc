import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/savings_api.dart';
import 'package:ksiegowosc_app/ui/savings_parts.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

/// Allegro's page of what you bought.
final Uri allegroBought = Uri.parse(
  'https://allegro.pl/moje-allegro/zakupy/kupione',
);

/// The box for the Allegro page "Kupione", copied whole: its orders are
/// added to the saved ones.
class AllegroPaste extends StatefulWidget {
  const new({
    required this.api,
    required this.first,
    required this.onSignedOut,
    required this.onAdded,
    super.key,
  });

  final Api api;

  /// No orders saved yet.
  final bool first;
  final VoidCallback onSignedOut;
  final VoidCallback onAdded;

  @override
  State<AllegroPaste> createState() => _AllegroPasteState();
}

class _AllegroPasteState extends State<AllegroPaste> {
  final _text = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    String line;
    try {
      final r = await widget.api.importAllegro(_text.text);
      line =
          'Na stronie ${r.found} zamówień, nowych ${r.added}; '
          'zapisanych razem ${r.orders}.';
      _text.clear();
      widget.onAdded();
    } on ApiException catch (e) {
      if (e.signedOut) {
        widget.onSignedOut();
        return;
      }
      line = 'Nie udało się: $e';
    }
    if (mounted) setState(() => _busy = false);
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(line)));
  }

  @override
  Widget build(BuildContext context) => Section(
    widget.first ? 'Dodaj zakupy z Allegro' : 'Nowe zakupy z Allegro',
    [
      TextField(
        controller: _text,
        minLines: 2,
        maxLines: 5,
        decoration: const InputDecoration(
          border: OutlineInputBorder(),
          hintText: 'Wklej tu całą stronę Kupione',
        ),
        onChanged: (_) => setState(() {}),
      ),
      const SizedBox(height: AppSpacing.sm),
      Wrap(
        alignment: WrapAlignment.end,
        spacing: AppSpacing.sm,
        runSpacing: AppSpacing.sm,
        children: [
          OutlinedButton.icon(
            onPressed: () =>
                launchUrl(allegroBought, mode: LaunchMode.externalApplication),
            icon: const Icon(Icons.open_in_new),
            label: const Text('Otwórz Allegro'),
          ),
          FilledButton.icon(
            onPressed: _busy || _text.text.trim().isEmpty ? null : _add,
            icon: const Icon(Icons.add_shopping_cart),
            label: const Text('Dodaj zamówienia'),
          ),
        ],
      ),
    ],
    under:
        '„Otwórz Allegro”, klikaj „Pokaż więcej” do zamówień już dodanych '
        '(za pierwszym razem do końca), zaznacz wszystko (Ctrl+A), skopiuj i '
        'wklej. Te same zamówienia nie dodadzą się dwa razy.',
  );
}
