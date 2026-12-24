import 'package:design_system/design_system.dart';
import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/official.dart';
import 'package:ksiegowosc_app/official_checks.dart';
import 'package:ksiegowosc_app/official_fill.dart';
import 'package:material_ui/material_ui.dart';

/// "Sprawdź u źródła": each official page where you see for yourself that a
/// payment, a return or an invoice got where it should (official.dart).
class OfficialScreen extends StatelessWidget {
  const new({this.open = openLink, this.checks, this.ids, super.key});

  final LinkOpener open;

  /// Your ids, to fill the pages' forms on the phone (Api.officialIds).
  final Future<OfficialIds> Function()? ids;

  /// What the app checked by itself (Api.official); none: no such card.
  final Future<List<CheckLine>>? checks;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Sprawdź u źródła')),
    body: ListView(
      padding: const EdgeInsets.all(AppSpacing.md),
      children: [
        Text(
          'Strony urzędów, nie nasze. Tam sprawdzisz sam, że pieniądze i '
          'pliki doszły tam, gdzie trzeba. Wpisuj NIP tylko na tych '
          'stronach (adres musi kończyć się na gov.pl, zus.pl albo '
          'eskladka.pl). Na telefonie strona otwiera się w aplikacji: pasek '
          'u góry pokazuje jej prawdziwy adres, a X wraca tutaj. Tam, gdzie '
          'się da, aplikacja sama wpisze Twój NIP, PESEL albo numer JPK.',
          style: Theme.of(context).textTheme.bodySmall,
        ),
        if (checks != null) ChecksCard(checks!),
        for (final g in officialGroups) ...[
          Padding(
            padding: const EdgeInsets.only(top: AppSpacing.md),
            child: Text(g.title, style: Theme.of(context).textTheme.titleSmall),
          ),
          for (final o in g.links) OfficialTile(o, open: open, ids: ids),
        ],
      ],
    ),
  );
}

/// "Sprawdzone przez aplikację": the lines the server read from the state's
/// services just now; a failure says so and leaves the pages below.
class ChecksCard extends StatelessWidget {
  const new(this.checks, {super.key});

  final Future<List<CheckLine>> checks;

  static const Map<CheckState, IconData> _icons = {
    CheckState.ok: Icons.check_circle,
    CheckState.info: Icons.info_outline,
    CheckState.warn: Icons.warning_amber,
  };

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: FutureBuilder<List<CheckLine>>(
        future: checks,
        builder: (context, snap) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Sprawdzone przez aplikację',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: AppSpacing.xs),
            if (snap.hasError)
              Text('Nie udało się sprawdzić: ${snap.error}')
            else if (snap.data == null)
              const LinearProgressIndicator()
            else
              for (final l in snap.data!)
                Padding(
                  padding: const EdgeInsets.only(bottom: AppSpacing.xs),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(
                        _icons[l.state],
                        size: 20,
                        color: l.state == CheckState.warn
                            ? Theme.of(context).colorScheme.error
                            : null,
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(child: Text(l.text)),
                    ],
                  ),
                ),
          ],
        ),
      ),
    ),
  );
}

/// One page: its name, what to do there, its address to read, and buttons
/// to open it or copy it.
class OfficialTile extends StatelessWidget {
  const new(this.o, {this.open = openLink, this.ids, super.key});

  final Official o;
  final LinkOpener open;
  final Future<OfficialIds> Function()? ids;

  Future<void> _open(BuildContext context) async {
    final messenger = ScaffoldMessenger.of(context);
    var ok = false;
    try {
      ok = await open(context, o, ids: ids);
    } on Object catch (_) {}
    if (!ok) {
      messenger.showSnackBar(
        SnackBar(content: Text('Nie otwarto. Wpisz adres sam: ${o.url}')),
      );
    }
  }

  Future<void> _copy(BuildContext context) async {
    await Clipboard.setData(ClipboardData(text: o.url));
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text('Skopiowano adres: ${o.url}')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final small = Theme.of(context).textTheme.bodySmall;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(o.name, style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: AppSpacing.xs),
            Text(o.how),
            SelectableText(o.url, style: small),
            Wrap(
              alignment: WrapAlignment.end,
              children: [
                TextButton.icon(
                  style: AppButton.small,
                  icon: const Icon(Icons.copy),
                  label: const Text('Kopiuj adres'),
                  onPressed: () => _copy(context),
                ),
                OutlinedButton.icon(
                  style: AppButton.small,
                  icon: const Icon(Icons.open_in_new),
                  label: const Text('Otwórz'),
                  onPressed: () => _open(context),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// What a send to KSeF ended in; with [link] (KOD I, the QR on the PDF) a
/// button opens KSeF's own page for the invoice.
Future<void> showSent(
  BuildContext context,
  String msg, {
  String? link,
  LinkOpener open = openLink,
}) => showDialog<void>(
  context: context,
  builder: (c) => AlertDialog(
    content: Text(msg),
    actions: [
      if (link != null)
        TextButton.icon(
          icon: const Icon(Icons.open_in_new),
          label: const Text('Sprawdź w KSeF'),
          onPressed: () =>
              OfficialTile(Official('KSeF', link, ''), open: open)._open(c),
        ),
      TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK')),
    ],
  ),
);
