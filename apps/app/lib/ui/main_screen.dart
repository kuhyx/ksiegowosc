import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/bank_link.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/ksef_key.dart';
import 'package:ksiegowosc_app/site_app.dart';
import 'package:ksiegowosc_app/taxes.dart';
import 'package:ksiegowosc_app/ui/files_screen.dart';
import 'package:ksiegowosc_app/ui/firm_screen.dart';
import 'package:ksiegowosc_app/ui/invoice_draft_screen.dart';
import 'package:ksiegowosc_app/ui/loader.dart';
import 'package:ksiegowosc_app/ui/official_screen.dart';
import 'package:ksiegowosc_app/ui/parts.dart';
import 'package:ksiegowosc_app/ui/start_screen.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:ksiegowosc_app/ui/taxes_card.dart';
import 'package:material_ui/material_ui.dart';

/// Start: the two things you do most (Wystaw fakturę,
/// Dodaj koszt) on top, the firm account, last month's taxes and ZUS with what
/// is left to pay, and the latest invoices. The year's figures sit behind
/// Statystyki.
class MainScreen extends StatefulWidget {
  const new({
    required this.api,
    required this.onSignedOut,
    this.picker,
    super.key,
  });

  final Api api;
  final VoidCallback onSignedOut;
  final FilePicker? picker;

  @override
  State<MainScreen> createState() => _MainScreenState();
}

class _MainScreenState extends State<MainScreen> {
  late final Future<TaxMonth> _taxes = widget.api.taxes();
  late final FilePicker _picker = widget.picker ?? FilePicker();

  /// The sales for "Wystaw fakturę" and the latest list; a failure leaves
  /// them out.
  late final Future<BooksAnswer?> _books = widget.api
      .books()
      .then<BooksAnswer?>((b) => b, onError: (Object _) => null);

  /// The bank card; a failure or no saved operation says "brak danych".
  late final Future<BankBalance?> _cash = widget.api
      .balance()
      .then<BankBalance?>(
        (b) => b.balance == null ? null : b,
        onError: (Object _) => null,
      );

  /// The bank link; shown only when it needs you, hidden on a failure.
  late final Future<BankLink?> _link = widget.api.bank().then<BankLink?>(
    (l) => l.needsYou ? l : null,
    onError: (Object _) => null,
  );

  /// The KSeF read key; shown only from 14 days before it ends.
  late final Future<KsefKey?> _key = widget.api.ksefKey().then<KsefKey?>(
    (k) => k.needsYou ? k : null,
    onError: (Object _) => null,
  );

  late final Future<(BankLink?, KsefKey?)> _needs = (_link, _key).wait;

  void _open(Widget page) =>
      Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page));

  Future<void> _addCost() async {
    final bars = Navigator.of(context, rootNavigator: true).context;
    final line = await sendFile(widget.api, _picker);
    if (line == null) return;
    if (!bars.mounted) return;
    showToast(bars, line);
  }

  Future<void> _newInvoice({BookDoc? from}) async {
    final b = await _books;
    if (!mounted) return;
    _open(
      InvoiceDraftScreen(
        past: b?.sales ?? const [],
        from: from,
        api: widget.api,
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Start'),
      actions: [
        IconButton(
          tooltip: 'Moja firma',
          onPressed: () => _open(
            FirmScreen(
              firm: widget.api.firm(),
              onSignedOut: widget.onSignedOut,
              actions: firmSteps(widget.api, widget.onSignedOut),
            ),
          ),
          icon: const Icon(Icons.business),
        ),
        if (!siteApp)
          IconButton(
            tooltip: 'Sprawdź u źródła',
            onPressed: () => _open(
              OfficialScreen(
                checks: widget.api.official(),
                ids: widget.api.officialIds,
              ),
            ),
            icon: const Icon(Icons.verified_user),
          ),
        TextButton.icon(
          onPressed: () => _open(
            StartScreen(api: widget.api, onSignedOut: widget.onSignedOut),
          ),
          icon: const Icon(Icons.bar_chart),
          label: const Text('Statystyki'),
        ),
      ],
    ),
    body: Loader<TaxMonth>(
      future: _taxes,
      onSignedOut: widget.onSignedOut,
      builder: (context, m) => [
        // In the page there is no KSeF, camera or bank: "Moje dane" adds both.
        if (!siteApp) ...[
          Row(
            children: [
              // The longer label gets the wider half.
              Expanded(
                flex: 8,
                child: FilledButton.icon(
                  onPressed: _newInvoice,
                  icon: const Icon(Icons.receipt_long),
                  label: const Text('Wystaw fakturę'),
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                flex: 7,
                child: OutlinedButton.icon(
                  onPressed: _picker.supported ? _addCost : null,
                  icon: const Icon(Icons.add_a_photo),
                  label: const Text('Dodaj koszt'),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          _account(),
          _needsCard(),
        ],
        TaxesCard(month: m),
        _latest(),
      ],
    ),
  );

  /// "Konto firmowe" with the last known balance, or "brak danych".
  Widget _account() => FutureBuilder<BankBalance?>(
    future: _cash,
    builder: (context, snap) {
      final c = snap.data;
      return AppCard(
        margin: const EdgeInsets.all(AppSpacing.xs),
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.sm,
          vertical: AppSpacing.xs,
        ),
        child: c == null
            ? const ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('Konto firmowe'),
                subtitle: Text(
                  'brak danych: bank nie jest połączony. Gdy założysz '
                  'konto firmowe w swoim banku, połączysz je raz, na '
                  'komputerze: ksiegowosc bank link',
                ),
              )
            : SmallSum(
                label: 'Konto firmowe',
                grosze: c.balance!,
                under: 'stan na ${c.date}',
              ),
      );
    },
  );

  /// What needs you, one row each in one card: the bank link (gone or
  /// ending within 14 days, "Połącz") and the KSeF read key (from 14 days
  /// before it ends, "Jak?"). A whole row opens its sheet. One card of
  /// rows, not a card each with a 48 px button, so Start still fits.
  Widget _needsCard() => FutureBuilder<(BankLink?, KsefKey?)>(
    future: _needs,
    builder: (context, snap) {
      final (l, k) = snap.data ?? (null, null);
      if (l == null && k == null) return const SizedBox.shrink();
      return AppCard(
        margin: const EdgeInsets.all(AppSpacing.xs),
        padding: EdgeInsets.zero,
        child: Column(
          children: [
            if (l != null)
              _need(Icons.link_off, l.line, 'Połącz', (_) {
                return BankSheet(api: widget.api, link: l);
              }),
            if (k != null)
              _need(Icons.key_off, k.line, 'Jak?', (context) {
                return SingleChildScrollView(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        k.line,
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      const Text(KsefKey.how),
                    ],
                  ),
                );
              }),
          ],
        ),
      );
    },
  );

  Widget _need(IconData icon, String line, String act, WidgetBuilder sheet) =>
      ListTile(
        onTap: () =>
            showModalBottomSheet<void>(context: context, builder: sheet),
        leading: Icon(icon),
        title: Text(line),
        trailing: Text(
          act,
          style: Theme.of(context).textTheme.labelLarge
              ?.copyWith(color: Theme.of(context).colorScheme.primary),
        ),
      );

  /// The three latest invoices (one fewer for each thing that needs you, so
  /// Start fits), one line each; one opens with "Wystaw podobną".
  Widget _latest() => FutureBuilder<(BooksAnswer?, (BankLink?, KsefKey?))>(
    future: (_books, _needs).wait,
    builder: (context, snap) {
      final (b, (l, k)) = snap.data ?? (null, (null, null));
      final sales = [...?b?.sales]..sort((a, b) => b.date.compareTo(a.date));
      if (sales.isEmpty) return const SizedBox.shrink();
      return AppCard(
        margin: const EdgeInsets.all(AppSpacing.xs),
        padding: EdgeInsets.zero,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.all(AppSpacing.sm),
              child: Text(
                'Ostatnie faktury',
                style: Theme.of(context).textTheme.titleSmall,
              ),
            ),
            for (final d in sales.take(3 - [l, k].nonNulls.length))
              ListTile(
                title: Text(
                  '${d.number} · ${d.party}',
                  overflow: TextOverflow.ellipsis,
                ),
                trailing: Text(pln(d.net)),
                onTap: () => _open(
                  InvoiceScreen(
                    doc: d,
                    onSimilar: siteApp ? null : () => _newInvoice(from: d),
                  ),
                ),
              ),
          ],
        ),
      );
    },
  );
}
