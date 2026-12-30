import 'package:design_system/design_system.dart';
import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/official.dart';
import 'package:ksiegowosc_app/official_fill.dart';
import 'package:ksiegowosc_app/pl.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:ksiegowosc_app/site_app.dart';
import 'package:ksiegowosc_app/ui/loader.dart';
import 'package:ksiegowosc_app/ui/official_screen.dart';
import 'package:material_ui/material_ui.dart';

/// The transfers to type in at the bank: account, sum, title; for tax also
/// the form fields of the mikrorachunek transfer.
class PayScreen extends StatefulWidget {
  const new({required this.api, required this.onSignedOut, super.key});

  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<PayScreen> createState() => _PayScreenState();
}

class _PayScreenState extends State<PayScreen> {
  late Future<PayList> _list = widget.api.pay();

  /// The one transfer shown in full; the others are one line each.
  int _open = 0;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Przelewy'),
      actions: [
        if (!siteApp)
          IconButton(
            tooltip: 'Źródła',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => const OfficialScreen()),
            ),
            icon: const Icon(Icons.verified_user),
          ),
        IconButton(
          tooltip: 'Odśwież',
          onPressed: () => setState(() {
            _list = widget.api.pay();
          }),
          icon: const Icon(Icons.refresh),
        ),
      ],
    ),
    body: Loader<PayList>(
      future: _list,
      onSignedOut: widget.onSignedOut,
      builder: (context, l) => [
        if (l.diff) const _Note('≠ biuro'),
        for (final w in l.warnings) _Note(pl(w)),
        if (l.transfers.isEmpty)
          const EmptyState(
            icon: Icons.check_circle,
            title: '0 przelewów',
            message: '',
          ),
        for (final (i, t) in l.transfers.indexed)
          TransferCard(
            t: t,
            today: l.today,
            open: i == _open,
            onTap: () => setState(() => _open = i == _open ? -1 : i),
            ids: widget.api.officialIds,
          ),
      ],
    ),
  );
}

class _Note extends StatelessWidget {
  const new(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
    child: AppCard(
      padding: EdgeInsets.zero,
      child: ListTile(
        leading: Icon(Icons.warning_amber, color: AppPillTone.warning.color),
        title: Text(text),
      ),
    ),
  );
}

/// One transfer: a line with whom, how much and by when; open, each field
/// to type in at the bank with its copy button.
class TransferCard extends StatelessWidget {
  const new({
    required this.t,
    required this.today,
    this.open = true,
    this.onTap,
    this.opener = openLink,
    this.ids,
    super.key,
  });

  final Transfer t;
  final String today;
  final bool open;
  final VoidCallback? onTap;

  /// Opens an official page (official.dart); a fake in the tests.
  final LinkOpener opener;

  /// Your ids, to fill the official page's form (Api.officialIds).
  final Future<OfficialIds> Function()? ids;

  @override
  Widget build(BuildContext context) {
    final fields = <(String, String)>[
      ('Konto', t.account),
      ('Kwota', (t.amount / 100).toStringAsFixed(2).replaceAll('.', ',')),
      if (t.symbol != null) ('Symbol', t.symbol!),
      if (t.period != null) ('Okres', t.period!),
      ('Tytuł', t.title),
    ];
    final small = Theme.of(context).textTheme.bodySmall;
    Future<void> copy(String text, String what) async {
      await Clipboard.setData(ClipboardData(text: text));
      if (context.mounted) {
        showToast(context, 'Skopiowano: $what');
      }
    }

    return AppCard(
      margin: const EdgeInsets.all(AppSpacing.xs),
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ListTile(
            onTap: onTap,
            title: Text(
              '${t.to == 'ZUS' ? 'ZUS' : 'Mikrorachunek'}  ·  '
              '${pln(t.amount)}',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            subtitle: Text(
              'do ${t.due} (${daysLabel(daysTo(today, t.due))}) · '
              '${pl(t.what)}',
              maxLines: open ? null : 1,
              overflow: open ? null : TextOverflow.ellipsis,
            ),
            // Alone in a step it stays open: no key to shut it.
            trailing: onTap == null
                ? null
                : Icon(open ? Icons.expand_less : Icons.expand_more),
          ),
          if (open)
            for (final (label, value) in fields)
              Padding(
                padding: const EdgeInsets.only(left: AppSpacing.lg),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(label, style: small),
                          SelectableText(value),
                        ],
                      ),
                    ),
                    IconButton(
                      tooltip: 'Kopiuj: $label',
                      icon: const Icon(Icons.copy),
                      onPressed: () => copy(value, label),
                    ),
                  ],
                ),
              ),
          if (open) _Qr(t),
          if (open) _Checks(t, opener, ids),
          if (open)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                icon: const Icon(Icons.copy_all),
                label: const Text('Kopiuj'),
                onPressed: () => copy(
                  [for (final (l, v) in fields) '$l: $v'].join('\n'),
                  '${fields.length}',
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Where to see for yourself that the money goes to the right place: the
/// office's own page with the account number, and the one with the payment.
class _Checks extends StatelessWidget {
  const new(this.t, this.opener, this.ids);

  final Transfer t;
  final LinkOpener opener;
  final Future<OfficialIds> Function()? ids;

  @override
  Widget build(BuildContext context) {
    final [account, paid] = checksFor(t);
    Widget link(String label, Official o) => TextButton.icon(
      icon: const Icon(Icons.open_in_new),
      label: Text(label),
      onPressed: () => showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          content: SingleChildScrollView(
            child: OfficialTile(o, open: opener, ids: ids),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(c),
              child: const Text('Zamknij'),
            ),
          ],
        ),
      ),
    );
    return Wrap(
      alignment: WrapAlignment.end,
      children: [link('Konto', account), link('Wpłata', paid)],
    );
  }
}

/// The screen is wide enough to be the PC's, not the phone's.
const double wide = 700;

/// On the PC: the ZUS transfer's QR code, for the phone's bank app to scan.
/// A tax transfer has none, as the bank's code
/// has no field for the form symbol and the period (the office could book the
/// money on another tax): pick "Przelew podatkowy" and retype the fields. The
/// phone can't scan its own screen, so it shows neither.
class _Qr extends StatelessWidget {
  const new(this.t);

  final Transfer t;

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.sizeOf(context).width < wide) return const SizedBox();
    final rows = t.qr;
    if (rows == null) {
      if (t.to == 'ZUS') return const SizedBox();
      return const Padding(
        padding: EdgeInsets.fromLTRB(
          AppSpacing.lg,
          AppSpacing.sm,
          AppSpacing.lg,
          0,
        ),
        child: HowChips([
          (Icons.account_balance, 'Podatkowy'),
          (Icons.edit, 'Przepisz'),
        ]),
      );
    }
    return Padding(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        children: [
          // A white square with a quiet zone, as a scanner wants it.
          ColoredBox(
            color: Colors.white,
            child: Padding(
              padding: const EdgeInsets.all(24), // 4 modules or more
              child: SizedBox.square(
                dimension: 200,
                child: CustomPaint(
                  key: const ValueKey('qr'),
                  painter: QrPainter(rows),
                ),
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          HowChips([
            (Icons.qr_code_scanner, 'Zeskanuj'),
            (Icons.fact_check, 'Sprawdź ${pln(t.amount)}'),
          ]),
        ],
      ),
    );
  }
}

/// Draws the rows of '1' and '0' as black squares.
class QrPainter extends CustomPainter {
  const new(this.rows);

  final List<String> rows;

  @override
  void paint(Canvas canvas, Size size) {
    final cell = size.width / rows.length;
    final ink = Paint()..color = Colors.black;
    for (final (y, row) in rows.indexed) {
      for (var x = 0; x < row.length; x++) {
        if (row[x] == '1') {
          canvas.drawRect(
            Rect.fromLTWH(x * cell, y * cell, cell + 0.5, cell + 0.5),
            ink,
          );
        }
      }
    }
  }

  @override
  bool shouldRepaint(QrPainter old) => old.rows != rows;
}
