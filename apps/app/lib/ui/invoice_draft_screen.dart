import 'dart:async';
import 'dart:typed_data';

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/taxes.dart';
import 'package:ksiegowosc_app/ui/ksef_confirm.dart';
import 'package:ksiegowosc_app/ui/official_screen.dart';
import 'package:material_ui/material_ui.dart';

/// "1 234,56" or "1234.5" -> grosze; null when it is no sum.
int? parseZl(String text) {
  final t = text.replaceAll(RegExp(r'[\s ]'), '').replaceAll(',', '.');
  if (!RegExp(r'^\d+(\.\d{1,2})?$').hasMatch(t)) return null;
  final parts = t.split('.');
  final gr = parts.length > 1 ? parts[1] : '0';
  return int.parse(parts[0]) * 100 + int.parse(gr.padRight(2, '0'));
}

/// "18.12.2026" -> "2026-12-18"; null when it is no date.
String? parseDay(String text) {
  final m = RegExp(r'^(\d{1,2})\.(\d{1,2})\.(\d{4})$').firstMatch(text.trim());
  if (m == null) return null;
  final d = DateTime.utc(int.parse(m[3]!), int.parse(m[2]!), int.parse(m[1]!));
  if (d.day != int.parse(m[1]!) || d.month != int.parse(m[2]!)) return null;
  return isoDay(d);
}

/// The VAT rates on the form (the provider's symbols); the ones with no number
/// add no VAT.
const vatRates = <String, int>{
  '23': 23,
  '8': 8,
  '5': 5,
  '0': 0,
  'zw': 0,
  'np': 0,
};

/// grosze -> "5 120,00" (no "zł").
String zl(int grosze) => pln(grosze).replaceAll(' zł', '');

/// The "Nowa faktura" form. With [from] ("Wystaw podobną") the client,
/// the kind of sale, the line, the VAT, the currency and the days to pay
/// come from that invoice; you set the two dates and the net sum.
/// "Podgląd PDF" shows the invoice as the client would get it; "Wyślij do
/// KSeF" sends it, after one more question: to the KSeF test host, made-up
/// data, until you turn the real KSeF on yourself on the PC.
class InvoiceDraftScreen extends StatefulWidget {
  const new({this.past = const [], this.from, this.today, this.api, super.key});

  /// The server; none: a draft only, both keys off.
  final Api? api;

  /// The sales so far: the newest one's client is offered with no [from].
  final List<BookDoc> past;
  final BookDoc? from;

  /// YYYY-MM-DD; the phone's day when null.
  final String? today;

  @override
  State<InvoiceDraftScreen> createState() => _InvoiceDraftScreenState();
}

class _InvoiceDraftScreenState extends State<InvoiceDraftScreen> {
  late final String _today = widget.today ?? isoDay(DateTime.now());
  late final InvoiceCopy? _copy = widget.from?.copy;
  late final InvoiceLine? _line = _copy?.lines.firstOrNull;
  late final _buyer = TextEditingController(
    text: _copy?.client ?? widget.from?.party ?? widget.past.firstOrNull?.party,
  );
  late final _issued = TextEditingController(text: plDate(_today));
  late final _sold = TextEditingController(text: plDate(_today));
  late final _name = TextEditingController(text: _line?.name ?? '');
  late final _qty = TextEditingController(text: '${_line?.quantity ?? 1}');
  late final _net = TextEditingController(
    text: _line == null ? '' : zl(_line.unitNet),
  );
  late String _rate = vatRates.containsKey(_line?.vat) ? _line!.vat : 'np';
  late bool _service = _copy?.service ?? true;
  ({bool live, String? since})? _ksef;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    // On no answer the card says "nie wiem" and the key warns as if real.
    unawaited(
      widget.api?.ksef().then(
        (k) => mounted ? setState(() => _ksef = k) : null,
        onError: (Object _) {},
      ),
    );
  }

  /// What the server takes; null while a field is not filled right.
  Map<String, Object?>? get _draft {
    final from = widget.from?.number ?? widget.past.firstOrNull?.number;
    final issued = parseDay(_issued.text);
    final sold = parseDay(_sold.text);
    final qty = num.tryParse(_qty.text.replaceAll(',', '.'));
    final unitNet = parseZl(_net.text);
    if (from == null || issued == null || sold == null) return null;
    if (qty == null || qty <= 0 || unitNet == null || unitNet <= 0) return null;
    if (_name.text.trim().isEmpty) return null;
    return {
      'from': from,
      'issued': issued,
      'sold': sold,
      'name': _name.text.trim(),
      'quantity': qty,
      'unitNet': unitNet,
      'vat': _rate,
    };
  }

  void _preview(Api api, Map<String, Object?> draft) {
    // The page below shows a failure; ignore() keeps it from being unheard.
    final png = api.invoicePreview(draft)..ignore();
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => AppPage(
          name: 'Podgląd',
          body: FutureBuilder<Uint8List>(
            future: png,
            builder: (_, s) => s.hasData
                ? InteractiveViewer(
                    maxScale: 5,
                    child: Center(child: Image.memory(s.data!)),
                  )
                : Center(
                    child: s.hasError
                        ? Padding(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            child: Text('${s.error}'),
                          )
                        : const AppProgress(),
                  ),
          ),
        ),
      ),
    );
  }

  Future<void> _send(Api api, Map<String, Object?> draft) async {
    final live = _ksef?.live ?? true; // unsure: warn as for the real one
    final net = ((draft['unitNet']! as int) * (draft['quantity']! as num))
        .round();
    final gross = net + (net * vatRates[draft['vat']]! / 100).round();
    final ok = await confirmKsef(
      context,
      live: live,
      what:
          '${_buyer.text} · ${pln(gross)}'
          ' ${_copy?.currency ?? 'PLN'}',
    );
    if (ok != true || !mounted) return;
    setState(() => _sending = true);
    String msg;
    String? link;
    try {
      final r = await api.sendInvoice(draft);
      link = r.link;
      msg =
          '${r.live ? 'Wysłano' : 'Próba'}: ${r.number} · KSeF ${r.ksef}'
          '${r.pdf ? '' : '\nBrak: PDF'}';
    } on Object catch (e) {
      msg = await keepInvoice(api, draft, e) ?? 'Niewysłane: $e';
    }
    if (!mounted) return;
    setState(() => _sending = false);
    await showSent(context, msg, link: link);
  }

  @override
  void dispose() {
    for (final c in [_buyer, _issued, _sold, _name, _qty, _net]) {
      c.dispose();
    }
    super.dispose();
  }

  Widget _field(
    TextEditingController c,
    String label, {
    bool main = false,
    bool focus = false,
    TextInputType? type,
  }) => TextField(
    controller: c,
    autofocus: focus,
    keyboardType: type,
    onChanged: (_) => setState(() {}),
    decoration: InputDecoration(labelText: label),
  );

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final qty = num.tryParse(_qty.text.replaceAll(',', '.')) ?? 0;
    final net = ((parseZl(_net.text) ?? 0) * qty).round();
    final vat = (net * vatRates[_rate]! / 100).round();
    final issued = parseDay(_issued.text);
    final days = _copy?.paymentDays ?? 14;
    final pay = issued == null
        ? '—'
        : plDate(
            isoDay(
              DateTime.parse('${issued}T00:00:00Z').add(Duration(days: days)),
            ),
          );
    const gap = SizedBox(height: AppSpacing.sm);
    final api = widget.api;
    final draft = _draft;
    return AppPage(
      name: 'Faktura',
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.md).add(AppPage.room),
        children: [
          TextField(
            controller: _buyer,
            readOnly: true,
            decoration: const InputDecoration(
              labelText: 'Klient',
              // Taken from the last invoice, so not to be typed.
              prefixIcon: Icon(Icons.history),
            ),
          ),
          if (_copy != null && _copy.address.isNotEmpty)
            Padding(
              padding: const EdgeInsets.all(AppSpacing.xs),
              child: Text(_copy.address, style: t.bodySmall),
            ),
          gap,
          SegmentedButton<bool>(
            segments: const [
              ButtonSegment(value: true, label: Text('Usługa')),
              ButtonSegment(value: false, label: Text('Towar')),
            ],
            selected: {_service},
            onSelectionChanged: (v) => setState(() => _service = v.first),
          ),
          gap,
          Row(
            children: [
              Expanded(
                child: _field(_issued, 'Wystawiona', main: true, focus: true),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(child: _field(_sold, 'Sprzedaż', main: true)),
            ],
          ),
          gap,
          Text(
            'Termin: $pay · ${_copy?.currency ?? 'PLN'}',
            style: t.bodySmall,
          ),
          gap,
          _field(_name, 'Nazwa'),
          gap,
          Row(
            children: [
              SizedBox(
                width: 72,
                child: _field(_qty, 'Ilość', type: TextInputType.number),
              ),
              const SizedBox(width: AppSpacing.sm),
              Text(_line?.unit.isNotEmpty ?? false ? _line!.unit : 'szt.'),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: _field(
                  _net,
                  'Netto',
                  main: true,
                  type: TextInputType.number,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              AppMenuField<String>(
                tooltip: 'VAT',
                initialValue: _rate,
                items: [
                  for (final r in vatRates.keys)
                    DropdownMenuItem(
                      value: r,
                      child: Text(vatRates[r]! > 0 || r == '0' ? '$r%' : '$r.'),
                    ),
                ],
                onChanged: (r) => setState(() => _rate = r!),
              ),
            ],
          ),
          gap,
          Text('Netto ${pln(net)}'),
          Text('VAT ${pln(vat)}'),
          Text('Brutto ${pln(net + vat)}', style: t.titleMedium),
          if (_rate == 'np') ...[
            gap,
            Row(
              children: [
                const Icon(Icons.swap_horiz),
                const SizedBox(width: AppSpacing.xs),
                Text('Samonaliczenie', style: t.bodySmall),
              ],
            ),
          ],
          gap,
          AppCard(
            margin: const EdgeInsets.all(AppSpacing.xs),
            padding: EdgeInsets.zero,
            child: ListTile(
              leading: Icon(
                Icons.info,
                color: (_ksef?.live ?? false ? AppTone.warning : AppTone.info)
                    .iconColor(Theme.of(context).colorScheme),
                semanticLabel: 'KSeF',
              ),
              title: Text(switch (_ksef?.live) {
                true => 'PRAWDZIWY · ${_ksef!.since ?? '?'}',
                false => 'Testowy',
                null => 'Nieznany',
              }),
              // The command on the PC that turns the real KSeF on or off.
              subtitle: switch (_ksef?.live) {
                true => const SelectionArea(
                  child: Text('ksiegowosc go-live off ksef'),
                ),
                false => const SelectionArea(
                  child: Text('ksiegowosc go-live ksef'),
                ),
                null => null,
              },
            ),
          ),
          gap,
          OutlinedButton.icon(
            onPressed: api == null || draft == null
                ? null
                : () => _preview(api, draft),
            icon: const Icon(Icons.picture_as_pdf),
            label: const Text('Podgląd'),
          ),
          gap,
          FilledButton(
            onPressed: api == null || draft == null || _sending
                ? null
                : () => _send(api, draft),
            child: Text(_sending ? 'Wysyłam…' : 'Wyślij'),
          ),
        ],
      ),
    );
  }
}

/// One sale: the client, the dates, the lines, the
/// sum, and "Wystaw podobną".
class InvoiceScreen extends StatelessWidget {
  const new({required this.doc, required this.onSimilar, super.key});

  final BookDoc doc;
  final VoidCallback? onSimilar;

  @override
  Widget build(BuildContext context) {
    final c = doc.copy;
    final t = Theme.of(context).textTheme;
    return AppPage(
      name: 'Faktura ${doc.number}',
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.md).add(AppPage.room),
        children: [
          Text('Faktura ${doc.number}', style: t.titleMedium),
          if (onSimilar != null)
            FilledButton.icon(
              onPressed: onSimilar,
              icon: const Icon(Icons.copy_all),
              label: const Text('Powiel'),
            ),
          AppCard(
            margin: const EdgeInsets.all(AppSpacing.xs),
            padding: EdgeInsets.zero,
            child: ListTile(
              title: Text(c?.client ?? doc.party),
              subtitle: Text(c?.address ?? doc.country),
            ),
          ),
          AppCard(
            margin: const EdgeInsets.all(AppSpacing.xs),
            padding: EdgeInsets.zero,
            child: ListTile(
              title: Text(
                'Termin: ${doc.dueOn == null ? '—' : plDate(doc.dueOn!)}',
              ),
              subtitle: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Wystawiona: ${plDate(c?.issued ?? doc.date)}'),
                  Text('Sprzedaż: ${plDate(c?.sold ?? doc.date)}'),
                ],
              ),
              trailing: doc.paid
                  ? Icon(
                      Icons.check,
                      color: context.statusColors.success,
                      semanticLabel: 'Zapłacono',
                    )
                  : null,
            ),
          ),
          for (final l in c?.lines ?? const <InvoiceLine>[])
            ListTile(
              title: Text(l.name),
              trailing: Text(pln((l.unitNet * l.quantity).round())),
            ),
          ListTile(
            title: Text('Netto', style: t.titleMedium),
            trailing: Text(pln(doc.net), style: t.titleMedium),
          ),
        ],
      ),
    );
  }
}
