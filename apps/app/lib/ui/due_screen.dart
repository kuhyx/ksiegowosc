import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/pl.dart';
import 'package:ksiegowosc_app/ui/firm_screen.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:kuhy_credit/kuhy_credit.dart';
import 'package:material_ui/material_ui.dart';

/// What to file and pay: our sums next to the provider's.
class DueScreen extends StatefulWidget {
  const new({required this.api, required this.onSignedOut, super.key});

  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<DueScreen> createState() => _DueScreenState();
}

class _DueScreenState extends State<DueScreen> {
  bool _all = false;
  late Future<DueList> _list = widget.api.due();

  void _reload() => setState(() {
    _list = widget.api.due(all: _all);
  });

  Future<void> _deviceCode() async {
    try {
      final c = await widget.api.deviceCode();
      if (!mounted) return;
      final until = TimeOfDay.fromDateTime(c.expires.toLocal()).format(context);
      await showDialog<void>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Kod dla nowego urządzenia'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SelectableText(
                c.code,
                style: const TextStyle(
                  fontSize: AppTextSize.display,
                  fontFamily: 'monospace',
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              Text('Wpisz go na nowym urządzeniu do $until. Działa raz.'),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('OK'),
            ),
          ],
        ),
      );
    } on ApiException catch (e) {
      if (e.signedOut) return widget.onSignedOut();
      if (mounted) showError(context, 'Błąd: $e');
    }
  }

  Future<void> _logout() async {
    try {
      await widget.api.logout();
    } finally {
      widget.onSignedOut();
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Do zrobienia'),
      actions: [
        IconButton(
          tooltip: 'PIT-36 (podgląd)',
          onPressed: () => openPit36(context, widget.api, widget.onSignedOut),
          icon: const Icon(Icons.request_quote),
        ),
        IconButton(
          tooltip: 'Koniec roku',
          onPressed: () => openSteps(
            context,
            widget.api,
            '/api/year-end',
            'Koniec roku',
            widget.onSignedOut,
          ),
          icon: const Icon(Icons.event_available),
        ),
        IconButton(
          tooltip: 'Dodaj urządzenie',
          onPressed: _deviceCode,
          icon: const Icon(Icons.add_to_home_screen),
        ),
        IconButton(
          tooltip: 'Wyloguj',
          onPressed: _logout,
          icon: const Icon(Icons.logout),
        ),
      ],
    ),
    body: FutureBuilder<DueList>(
      future: _list,
      builder: (context, snap) {
        final err = snap.error;
        if (err is ApiException && err.signedOut) {
          WidgetsBinding.instance.addPostFrameCallback(
            (_) => widget.onSignedOut(),
          );
          return const SizedBox.shrink();
        }
        if (err != null) {
          return EmptyState(
            icon: Icons.error_outline,
            title: 'Błąd',
            message: '$err',
          );
        }
        final list = snap.data;
        if (list == null) {
          return const Center(child: CircularProgressIndicator());
        }
        return Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 960),
            child: ListView(
              padding: const EdgeInsets.all(AppSpacing.sm),
              children: [
                SwitchListTile(
                  dense: true,
                  title: Text('Dziś ${list.today}. Pokaż też zrobione'),
                  value: _all,
                  onChanged: (v) {
                    _all = v;
                    _reload();
                  },
                ),
                if (list.rows.isEmpty)
                  const EmptyState(
                    icon: Icons.check_circle,
                    title: 'Nic do zrobienia',
                    message: 'Brak terminów w 90 dniach.',
                  ),
                for (final r in list.rows) DueTile(row: r, today: list.today),
                const SizedBox(height: AppSpacing.lg),
                const KuhyCredit(),
              ],
            ),
          ),
        );
      },
    ),
  );
}

/// One duty on two short lines: what and how much, then by when (and a
/// DIFF mark); a tap shows the provider's sum and what to do. The colour says
/// late (danger), soon (warning) or DIFF (info).
class DueTile extends StatelessWidget {
  const new({required this.row, required this.today, super.key});

  final DueRow row;
  final String today;

  @override
  Widget build(BuildContext context) {
    final s = context.statusColors;
    final u = urgency(row, today);
    final fill = switch (u) {
      Urgency.late => s.danger,
      Urgency.soon => s.warning,
      Urgency.diff => s.info,
      Urgency.none => null,
    };
    final inf = row.provider;
    final ink = fill == null ? null : s.onStatus;
    final title = dutyTitle(row.kind, row.period);
    return Card(
      color: fill,
      margin: const EdgeInsets.symmetric(vertical: AppSpacing.xs / 2),
      child: ListTile(
        dense: true,
        visualDensity: VisualDensity.compact,
        textColor: ink,
        iconColor: ink,
        title: Text(title),
        subtitle: Text(
          [
            '${row.date} (${daysLabel(daysTo(today, row.date))})',
            if (u == Urgency.diff) 'RÓŻNICA wobec biura',
          ].join(' · '),
        ),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (row.amount != null) Text(pln(row.amount)),
            if (row.done) const Icon(Icons.check),
          ],
        ),
        onTap: () => showModalBottomSheet<void>(
          context: context,
          builder: (context) => SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: Theme.of(context).textTheme.titleLarge),
                  Text(
                    'do ${row.date} (${daysLabel(daysTo(today, row.date))})',
                  ),
                  if (row.amount != null)
                    Text('nasza kwota ${pln(row.amount)}'),
                  if (inf != null)
                    Text('Biuro: ${pln(inf.amount)} ${inf.status}'),
                  if (u == Urgency.diff) const Text('RÓŻNICA wobec biura'),
                  const SizedBox(height: AppSpacing.sm),
                  Text(pl(row.what)),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
