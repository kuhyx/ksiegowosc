import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/bank_link.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/ui/docs_screen.dart';
import 'package:ksiegowosc_app/ui/files_screen.dart';
import 'package:ksiegowosc_app/ui/forms_screen.dart';
import 'package:ksiegowosc_app/ui/loader.dart';
import 'package:ksiegowosc_app/ui/parts.dart';
import 'package:material_ui/material_ui.dart';

/// "Statystyki", behind the new Start: the year's income, costs and gain,
/// each month, and the ways in to the sales ("Przychody"), the costs
/// ("Koszty") and "Co się bardziej opłaca". Read-only: the lists shadow
/// The provider's books.
class StartScreen extends StatefulWidget {
  const new({required this.api, required this.onSignedOut, super.key});

  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<StartScreen> createState() => _StartScreenState();
}

class _StartScreenState extends State<StartScreen> {
  int? _year;
  late Future<BooksAnswer> _books = widget.api.books();

  void _load(int year) => setState(() {
    _year = year;
    _books = widget.api.books(year);
  });

  void _open(Widget page) =>
      Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page));

  /// "‹ 2026 ›" in the bar, once the year is known.
  Widget _years() => FutureBuilder<BooksAnswer>(
    future: _books,
    builder: (context, snap) {
      final b = snap.data;
      if (b == null) return const SizedBox.shrink();
      return Row(
        children: [
          IconButton(
            tooltip: 'Rok wcześniej',
            onPressed: () => _load((_year ?? b.year) - 1),
            icon: const Icon(Icons.chevron_left),
          ),
          Text('${b.year}', style: Theme.of(context).textTheme.titleLarge),
          IconButton(
            tooltip: 'Rok później',
            onPressed: () => _load((_year ?? b.year) + 1),
            icon: const Icon(Icons.chevron_right),
          ),
        ],
      );
    },
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Statystyki'), actions: [_years()]),
    body: Loader<BooksAnswer>(
      future: _books,
      onSignedOut: widget.onSignedOut,
      fit: true,
      builder: (context, b) => [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [for (final k in _keys(b)) Expanded(child: k)],
        ),
        _yearCard(b),
        Expanded(
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 160),
            child: Card(
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () =>
                    _open(MonthsScreen(year: b.year, months: b.months)),
                child: Padding(
                  padding: const EdgeInsets.all(AppSpacing.sm),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Przychody i koszty',
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                          ),
                          const Icon(Icons.chevron_right),
                        ],
                      ),
                      Expanded(child: MonthBars(months: b.months)),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    ),
  );

  List<Widget> _keys(BooksAnswer b) => [
    RoundAction(
      icon: Icons.receipt_long,
      label: 'Przychody (${b.sales.length})',
      onTap: () => _open(
        DocsScreen(
          title: 'Lista przychodów',
          docs: b.sales,
          sales: true,
          api: widget.api,
        ),
      ),
    ),
    RoundAction(
      icon: Icons.shopping_cart,
      label: 'Koszty (${b.costs.length})',
      onTap: () => _open(DocsScreen(title: 'Lista kosztów', docs: b.costs)),
    ),
    RoundAction(
      icon: Icons.pie_chart,
      label: 'Koszty wg kategorii',
      onTap: () => _open(KindsScreen(year: b.year, kinds: b.byCategory)),
    ),
    RoundAction(
      icon: Icons.calculate,
      label: 'Co się opłaca',
      onTap: () =>
          _open(FormsScreen(api: widget.api, onSignedOut: widget.onSignedOut)),
    ),
    RoundAction(
      icon: Icons.folder,
      label: 'Dokumenty firmy',
      onTap: () =>
          _open(FilesScreen(api: widget.api, onSignedOut: widget.onSignedOut)),
    ),
  ];

  /// The year's income, costs and gain side by side, and the bar to the
  /// next tax step of the year's real form.
  Widget _yearCard(BooksAnswer b) {
    final step = taxStep(b.form, b.total);
    final share = (step.value / step.limit).clamp(0.0, 1.0);
    final small = Theme.of(context).textTheme.bodySmall;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.sm),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: SmallSum(
                    label: 'Przychód netto',
                    grosze: b.total.income,
                  ),
                ),
                Expanded(
                  child: SmallSum(label: 'Koszty netto', grosze: b.total.costs),
                ),
                Expanded(
                  child: SmallSum(
                    label: 'Dochód',
                    grosze: b.total.gain,
                    sign: true,
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            Row(
              children: [
                Expanded(child: Text(step.label)),
                Text('${(share * 100).round()}%'),
              ],
            ),
            const SizedBox(height: AppSpacing.xs),
            LinearProgressIndicator(value: share, semanticsLabel: step.label),
            const SizedBox(height: AppSpacing.xs),
            Text(
              '${step.counts} ${pln(step.value)} z ${pln(step.limit)}',
              style: small,
            ),
          ],
        ),
      ),
    );
  }
}

/// Each month's income, costs and gain, behind the chart on Start.
class MonthsScreen extends StatelessWidget {
  const new({required this.year, required this.months, super.key});

  final int year;
  final List<BookMonth> months;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text('Miesiące $year')),
    body: ListView(
      children: [
        for (final m in months)
          if (m.income != 0 || m.costs != 0)
            ListTile(
              dense: true,
              title: Text(m.period),
              subtitle: Text(
                'przychód ${pln(m.income)} · koszty ${pln(m.costs)}',
              ),
              trailing: Text(pln(m.gain)),
            ),
      ],
    ),
  );
}

/// The year's costs by the provider's category, each with a bar of its share.
class KindsScreen extends StatelessWidget {
  const new({required this.year, required this.kinds, super.key});

  final int year;
  final List<CostKind> kinds;

  @override
  Widget build(BuildContext context) {
    var all = 0;
    for (final k in kinds) {
      all += k.net;
    }
    return Scaffold(
      appBar: AppBar(title: Text('Koszty $year wg kategorii')),
      body: kinds.isEmpty
          ? const Center(child: Text('Brak kosztów w tym roku.'))
          : ListView(
              children: [
                for (final k in kinds)
                  ListTile(
                    title: Text(
                      k.category.isEmpty ? 'bez kategorii' : k.category,
                    ),
                    subtitle: LinearProgressIndicator(
                      value: all > 0 ? k.net / all : 0,
                    ),
                    trailing: Text(pln(k.net)),
                  ),
              ],
            ),
    );
  }
}

/// The bank's login from the phone: the hint, the key, and the address
/// itself when no browser takes it.
class BankSheet extends StatefulWidget {
  const new({required this.api, required this.link, super.key});

  final Api api;
  final BankLink link;

  @override
  State<BankSheet> createState() => _BankSheetState();
}

class _BankSheetState extends State<BankSheet> {
  String? _said;

  Future<void> _go() async {
    try {
      final url = await widget.api.bankLinkUrl();
      final opened = await openInBrowser(url);
      if (!mounted) return;
      setState(
        () => _said = opened
            ? 'Strona banku otwarta. Po zalogowaniu wróć tutaj.'
            : 'Otwórz ten adres w przeglądarce: $url',
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _said = 'Nie udało się zacząć (błąd ${e.status}).');
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(AppSpacing.md),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(widget.link.line, style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: AppSpacing.sm),
        Text(widget.link.how),
        if (widget.link.ready) ...[
          const SizedBox(height: AppSpacing.sm),
          FilledButton(
            onPressed: _go,
            child: const Text('Otwórz stronę banku'),
          ),
        ],
        if (_said != null) ...[
          const SizedBox(height: AppSpacing.sm),
          SelectableText(_said!),
        ],
      ],
    ),
  );
}
