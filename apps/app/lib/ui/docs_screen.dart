import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/ui/invoice_draft_screen.dart';
import 'package:ksiegowosc_app/ui/parts.dart';
import 'package:material_ui/material_ui.dart';

/// One list of invoices, as the provider's "Lista przychodów": a search field,
/// chips that filter, a sort by day or by sum, the months as groups, and
/// each invoice's payment mark. Read-only; a tap shows an invoice's details
/// and, for a sale, "Wystaw podobną".
/// The header stays put and only the rows scroll, two short lines each.
class DocsScreen extends StatefulWidget {
  const new({
    required this.title,
    required this.docs,
    this.today,
    this.sales = false,
    this.api,
    super.key,
  });

  /// The server, for "Wyślij do KSeF" and "Podgląd PDF"; none: a draft only.
  final Api? api;

  final String title;
  final List<BookDoc> docs;

  /// YYYY-MM-DD for the "PO TERMINIE" mark; null takes the phone's day.
  final String? today;

  /// The sales list: it has the "Nowa faktura" key.
  final bool sales;

  @override
  State<DocsScreen> createState() => _DocsScreenState();
}

class _DocsScreenState extends State<DocsScreen> {
  DocFilter _filter = DocFilter.all;
  bool _bySum = false;
  String _query = '';

  static const Map<DocFilter, String> _labels = {
    DocFilter.all: 'Wszystkie',
    DocFilter.unpaid: 'Nieopłacone',
    DocFilter.ksef: 'KSeF',
    DocFilter.noKsef: 'Bez KSeF',
  };

  @override
  Widget build(BuildContext context) {
    final today = widget.today ?? isoDay(DateTime.now());
    final shown = pick(widget.docs, _filter, _query);
    final sales = widget.sales || widget.docs.any((d) => d.status != null);
    Widget rows(List<BookDoc> ds) => Card(
      margin: EdgeInsets.zero,
      child: Column(
        children: [
          for (var i = 0; i < ds.length; i++) ...[
            if (i > 0) const Divider(height: 1),
            DocRow(doc: ds[i], today: today, api: widget.api),
          ],
        ],
      ),
    );
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      floatingActionButton: widget.sales
          ? FloatingActionButton.extended(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) =>
                      InvoiceDraftScreen(past: widget.docs, api: widget.api),
                ),
              ),
              icon: const Icon(Icons.add),
              label: const Text('Nowa faktura'),
            )
          : null,
      body: widget.docs.isEmpty
          ? const Center(child: Text('Brak faktur w tym roku.'))
          : Padding(
              padding: const EdgeInsets.all(AppSpacing.sm),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          decoration: const InputDecoration(
                            isDense: true,
                            prefixIcon: Icon(Icons.search),
                            hintText: 'Szukaj…',
                          ),
                          onChanged: (v) => setState(() => _query = v),
                        ),
                      ),
                      TextButton.icon(
                        onPressed: () => setState(() => _bySum = !_bySum),
                        iconAlignment: IconAlignment.end,
                        icon: const Icon(Icons.swap_vert),
                        label: Text(
                          _bySum ? 'Wartość netto' : 'Data wystawienia',
                        ),
                      ),
                    ],
                  ),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        for (final f in DocFilter.values)
                          if (f != DocFilter.unpaid || sales)
                            Padding(
                              padding: const EdgeInsets.only(
                                right: AppSpacing.xs,
                              ),
                              child: ChoiceChip(
                                visualDensity: VisualDensity.compact,
                                label: Text(_labels[f]!),
                                selected: _filter == f,
                                onSelected: (_) => setState(() => _filter = f),
                              ),
                            ),
                      ],
                    ),
                  ),
                  Expanded(
                    child: shown.isEmpty
                        ? const Center(child: Text('Brak dokumentów'))
                        : ListView(
                            padding: const EdgeInsets.only(bottom: 80),
                            children: _bySum
                                ? [
                                    rows(
                                      [
                                        ...shown,
                                      ]..sort((a, b) => b.net.compareTo(a.net)),
                                    ),
                                  ]
                                : [
                                    for (final (m, ds) in byMonth(shown)) ...[
                                      MonthHeader(monthTitle(m)),
                                      rows(ds),
                                    ],
                                  ],
                          ),
                  ),
                ],
              ),
            ),
    );
  }
}

/// A sale's paid words, after its day and KSeF number.
String _paid(BookDoc d) => d.paid
    ? 'opłacona${d.paidOn == null ? '' : ' ${d.paidOn}'}'
    : 'nieopłacona${d.dueOn == null ? '' : ', termin ${d.dueOn}'}';

/// One invoice on two lines: the party (a check when KSeF has it) and the
/// net sum; the number, the day and the payment mark. A tap shows the rest.
class DocRow extends StatelessWidget {
  const new({required this.doc, required this.today, this.api, super.key});

  final BookDoc doc;
  final String today;

  /// The server, passed on to "Wystaw podobną".
  final Api? api;

  @override
  Widget build(BuildContext context) {
    final d = doc;
    final t = Theme.of(context).textTheme;
    return InkWell(
      onTap: () => showModalBottomSheet<void>(
        context: context,
        builder: (_) => DocDetails(doc: d, api: api),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                if (d.ksef != null) ...[
                  Icon(
                    Icons.verified_outlined,
                    size: AppTextSize.body,
                    color: context.statusColors.success,
                    semanticLabel: 'w KSeF',
                  ),
                  const SizedBox(width: AppSpacing.xs),
                ],
                Expanded(
                  child: Text(
                    d.party.toUpperCase(),
                    style: t.titleSmall,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                Text(
                  pln(d.net),
                  style: t.titleSmall?.copyWith(fontWeight: FontWeight.bold),
                ),
              ],
            ),
            Row(
              children: [
                Expanded(
                  child: Text(
                    [d.number, d.date, ?d.category].join(' · '),
                    style: t.bodySmall,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                PayPill(payState(d, today)),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// All of one invoice, in the sheet a tap on its row opens.
class DocDetails extends StatelessWidget {
  const new({required this.doc, this.api, super.key});

  final BookDoc doc;

  /// The server, passed on to "Wystaw podobną".
  final Api? api;

  @override
  Widget build(BuildContext context) {
    final d = doc;
    final t = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.all(AppSpacing.lg),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(d.party.toUpperCase(), style: t.titleMedium),
          Text(d.number),
          Text(
            [
              d.date,
              if (d.country != 'PL') d.country,
              if (d.ksef != null) 'KSeF ${d.ksef}' else 'bez KSeF',
              ?d.category,
              if (d.status != null) _paid(d),
            ].join(' · '),
            style: t.bodySmall,
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            'netto ${pln(d.net)}',
            style: t.titleMedium?.copyWith(fontWeight: FontWeight.bold),
          ),
          if (d.vat != null) Text('VAT ${pln(d.vat)}'),
          if (d.copy != null) ...[
            const SizedBox(height: AppSpacing.sm),
            FilledButton.icon(
              onPressed: () => Navigator.of(context)
                ..pop()
                ..push(
                  MaterialPageRoute<void>(
                    builder: (_) => InvoiceDraftScreen(from: d, api: api),
                  ),
                ),
              icon: const Icon(Icons.copy_all),
              label: const Text('Wystaw podobną'),
            ),
          ],
        ],
      ),
    );
  }
}
