import 'package:design_system/design_system.dart';
import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/firm.dart';
import 'package:ksiegowosc_app/site_app.dart';
import 'package:ksiegowosc_app/ui/loader.dart';
import 'package:ksiegowosc_app/ui/pit36_pdf.dart';
import 'package:material_ui/material_ui.dart';

/// "Moja firma": the NIP, REGON, PESEL, address, taxes, ZUS, accounts and
/// KSeF keys of your firm, each with a copy button (GET /api/firm). The
/// PIT-36 preview (GET /api/pit36) comes in the same shape, under its
/// own [title].
class FirmScreen extends StatelessWidget {
  const new({
    required this.firm,
    required this.onSignedOut,
    this.title = 'Firma',
    this.actions = const [],
    super.key,
  });

  final Future<Firm> firm;
  final VoidCallback onSignedOut;
  final String title;

  /// The page's buttons (Moja firma: Koniec roku, Zmiana konta).
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) => AppPage(
    name: title,
    actions: actions,
    body: Loader<Firm>(
      future: firm,
      onSignedOut: onSignedOut,
      builder: (context, f) => [
        for (final w in f.warnings)
          AppCard(
            margin: const EdgeInsets.all(AppSpacing.xs),
            padding: EdgeInsets.zero,
            child: ListTile(
              leading: const Icon(Icons.warning_amber),
              title: Text(w),
            ),
          ),
        for (final s in f.sections) _SectionCard(s),
        Padding(
          padding: const EdgeInsets.all(AppSpacing.sm),
          child: Text(
            'Źródło: ${f.source}.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ),
      ],
    ),
  );
}

/// Opens the PIT-36 of the year as the books stand (Terminy, Kontrola), with
/// its key to the same on the MF's print forms ([Pit36PdfButton]).
Future<void> openPit36(
  BuildContext context,
  Api api,
  VoidCallback onSignedOut,
) => Navigator.of(context).push(
  MaterialPageRoute<void>(
    builder: (_) => FirmScreen(
      title: 'PIT-36 (podgląd)',
      firm: api.pit36(),
      onSignedOut: onSignedOut,
      // The browser build has no printing.
      actions: [
        if (!siteApp) Pit36PdfButton(api: api, onSignedOut: onSignedOut),
      ],
    ),
  ),
);

class _SectionCard extends StatelessWidget {
  const new(this.section);

  final FirmSection section;

  @override
  Widget build(BuildContext context) => AppCard(
    margin: const EdgeInsets.all(AppSpacing.xs),
    padding: EdgeInsets.zero,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.sm,
            AppSpacing.sm,
            AppSpacing.sm,
            0,
          ),
          child: Text(
            section.title,
            style: Theme.of(context).textTheme.titleSmall,
          ),
        ),
        for (final r in section.rows) _Row(r),
      ],
    ),
  );
}

/// One line; a secret one shows dots till you tap it.
class _Row extends StatefulWidget {
  const new(this.row);

  final FirmRow row;

  @override
  State<_Row> createState() => _RowState();
}

class _RowState extends State<_Row> {
  late bool _hidden = widget.row.secret;

  Future<void> _copy() async {
    await Clipboard.setData(ClipboardData(text: widget.row.copy!));
    if (mounted) {
      showToast(context, 'Skopiowano: ${widget.row.label}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.row;
    return ListTile(
      title: Text(r.label),
      subtitle: SelectionArea(
        child: Text(
          _hidden ? '•' * r.value.length : r.value,
          style: Theme.of(context).textTheme.bodyLarge,
        ),
      ),
      onTap: r.secret ? () => setState(() => _hidden = !_hidden) : null,
      trailing: r.copy == null
          ? null
          : IconButton(
              tooltip: 'Kopiuj: ${r.label}',
              icon: const Icon(Icons.copy),
              onPressed: _copy,
            ),
    );
  }
}
