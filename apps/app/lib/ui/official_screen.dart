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
    appBar: AppBar(title: const Text('Źródła')),
    body: ListView(
      padding: const EdgeInsets.all(AppSpacing.md),
      children: [
        // The only addresses to type your ids into.
        const HowChips([
          (Icons.verified_user, '*.gov.pl'),
          (Icons.verified_user, '*.zus.pl'),
          (Icons.verified_user, 'eskladka.pl'),
        ]),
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
  Widget build(BuildContext context) => AppCard(
    margin: const EdgeInsets.all(AppSpacing.xs),
    child: FutureBuilder<List<CheckLine>>(
      future: checks,
      builder: (context, snap) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Sprawdzone', style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: AppSpacing.xs),
          if (snap.hasError)
            Text('Błąd: ${snap.error}')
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
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(l.text),
                          if (l.todo case final todo?) HowChips([todo]),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
        ],
      ),
    ),
  );
}

/// What to type and what to see, as a row of icons with one word each.
class HowChips extends StatelessWidget {
  const new(this.how, {super.key});

  final List<How> how;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: AppSpacing.md,
    runSpacing: AppSpacing.xs,
    children: [
      for (final (icon, text) in how)
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 18),
            const SizedBox(width: AppSpacing.xs),
            Flexible(child: Text(text)),
          ],
        ),
    ],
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
    final bars = Navigator.of(context, rootNavigator: true).context;
    var ok = false;
    try {
      ok = await open(context, o, ids: ids);
    } on Object catch (_) {}
    if (!ok && bars.mounted) {
      showError(bars, 'Przepisz: ${o.url}');
    }
  }

  Future<void> _copy(BuildContext context) async {
    await Clipboard.setData(ClipboardData(text: o.url));
    if (context.mounted) {
      showToast(context, 'Skopiowano: ${o.url}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final small = Theme.of(context).textTheme.bodySmall;
    return AppCard(
      margin: const EdgeInsets.all(AppSpacing.xs),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(o.name, style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: AppSpacing.xs),
          HowChips(o.how),
          SelectableText(o.url, style: small),
          Wrap(
            alignment: WrapAlignment.end,
            children: [
              TextButton.icon(
                icon: const Icon(Icons.copy),
                label: const Text('Kopiuj'),
                onPressed: () => _copy(context),
              ),
              OutlinedButton.icon(
                icon: const Icon(Icons.open_in_new),
                label: const Text('Otwórz'),
                onPressed: () => _open(context),
              ),
            ],
          ),
        ],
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
          label: const Text('KSeF'),
          onPressed: () => OfficialTile(
            Official('KSeF', link, const []),
            open: open,
          )._open(c),
        ),
      TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK')),
    ],
  ),
);
