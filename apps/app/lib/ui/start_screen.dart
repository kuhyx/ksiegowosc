import 'package:design_system/design_system.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/bank_link.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/ui/docs_screen.dart';
import 'package:ksiegowosc_app/ui/files_screen.dart';
import 'package:ksiegowosc_app/ui/forms_screen.dart';
import 'package:ksiegowosc_app/ui/loader.dart';
import 'package:ksiegowosc_app/ui/official_screen.dart';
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
            tooltip: 'Poprzedni',
            onPressed: () => _load((_year ?? b.year) - 1),
            icon: const Icon(Icons.chevron_left),
          ),
          Text('${b.year}', style: Theme.of(context).textTheme.titleLarge),
          IconButton(
            tooltip: 'Następny',
            onPressed: () => _load((_year ?? b.year) + 1),
            icon: const Icon(Icons.chevron_right),
          ),
        ],
      );
    },
  );

  @override
  Widget build(BuildContext context) => AppPage(
    name: 'Statystyki',
    body: Loader<BooksAnswer>(
      future: _books,
      onSignedOut: widget.onSignedOut,
      fit: true,
      builder: (context, b) => [
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [for (final k in _keys(b)) Expanded(child: k)],
          ),
        ),
        _yearCard(b),
        Expanded(
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 160),
            child: AppCard(
              margin: const EdgeInsets.all(AppSpacing.xs),
              padding: const EdgeInsets.all(AppSpacing.sm),
              onTap: () => _open(MonthsScreen(year: b.year, months: b.months)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Miesiące',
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
        // The web has no back of its own: AppPage's button lies down here.
        SizedBox(height: kIsWeb ? AppPage.room.bottom : 0),
      ],
    ),
  );

  List<Widget> _keys(BooksAnswer b) => [
    RoundAction(
      icon: Icons.receipt_long,
      label: 'Przychody (${b.sales.length})',
      onTap: () => _open(
        DocsScreen(
          title: 'Przychody',
          docs: b.sales,
          sales: true,
          api: widget.api,
        ),
      ),
    ),
    RoundAction(
      icon: Icons.shopping_cart,
      label: 'Koszty (${b.costs.length})',
      onTap: () => _open(DocsScreen(title: 'Koszty', docs: b.costs)),
    ),
    RoundAction(
      icon: Icons.pie_chart,
      label: 'Kategorie',
      onTap: () => _open(KindsScreen(year: b.year, kinds: b.byCategory)),
    ),
    RoundAction(
      icon: Icons.calculate,
      label: 'Porównanie',
      onTap: () =>
          _open(FormsScreen(api: widget.api, onSignedOut: widget.onSignedOut)),
    ),
    RoundAction(
      icon: Icons.folder,
      label: 'Dokumenty',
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
    return AppCard(
      margin: const EdgeInsets.all(AppSpacing.xs),
      padding: const EdgeInsets.all(AppSpacing.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Center(child: _years()),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: SmallSum(label: 'Przychód', grosze: b.total.income),
              ),
              Expanded(
                child: SmallSum(label: 'Koszty', grosze: b.total.costs),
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
    );
  }
}

/// Each month's income, costs and gain, behind the chart on Start.
class MonthsScreen extends StatelessWidget {
  const new({required this.year, required this.months, super.key});

  final int year;
  final List<BookMonth> months;

  @override
  Widget build(BuildContext context) => AppPage(
    name: 'Miesiące $year',
    body: ListView(
      padding: AppPage.room,
      children: [
        ListTile(
          title: Text(
            'Miesiące $year',
            style: Theme.of(context).textTheme.titleLarge,
          ),
        ),
        for (final m in months)
          if (m.income != 0 || m.costs != 0)
            ListTile(
              title: Text(m.period),
              subtitle: HowChips([
                (Icons.receipt_long, pln(m.income)),
                (Icons.shopping_cart, pln(m.costs)),
              ]),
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
    return AppPage(
      name: 'Kategorie $year',
      body: ListView(
        padding: AppPage.room,
        children: [
          ListTile(
            title: Text(
              'Kategorie $year',
              style: Theme.of(context).textTheme.titleLarge,
            ),
          ),
          if (kinds.isEmpty) const Center(child: Text('0 kosztów')),
          for (final k in kinds)
            ListTile(
              title: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(k.category.isEmpty ? 'brak' : k.category),
                  LinearProgressIndicator(value: all > 0 ? k.net / all : 0),
                ],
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
      setState(() => _said = opened ? 'Wróć!' : 'Otwórz: $url');
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _said = 'Błąd ${e.status}');
    }
  }

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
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
          FilledButton.icon(
            onPressed: _go,
            icon: const Icon(Icons.open_in_new),
            label: const Text('Bank'),
          ),
        ],
        if (_said != null) ...[
          const SizedBox(height: AppSpacing.sm),
          SelectionArea(child: Text(_said!)),
        ],
      ],
    ),
  );
}
