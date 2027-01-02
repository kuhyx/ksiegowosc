import 'dart:async';

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/phone_calendar.dart';
import 'package:ksiegowosc_app/pl.dart';
import 'package:ksiegowosc_app/site_app.dart';
import 'package:ksiegowosc_app/ui/firm_screen.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:kuhy_credit/kuhy_credit.dart';
import 'package:material_ui/material_ui.dart';

/// What to file and pay: our sums next to the provider's.
class DueScreen extends StatefulWidget {
  const new({
    required this.api,
    required this.onSignedOut,
    this.todo,
    super.key,
  });

  final Api api;
  final VoidCallback onSignedOut;

  /// The day whose steps open by themselves (HomeScreen.todo).
  final ValueNotifier<String?>? todo;

  @override
  State<DueScreen> createState() => _DueScreenState();
}

class _DueScreenState extends State<DueScreen> {
  bool _all = false;
  late Future<DueList> _list = widget.api.due();

  @override
  void initState() {
    super.initState();
    // With no list the screen says why, and the key waits for the next one.
    _list.then(_openAsked).ignore();
  }

  void _openAsked(DueList list) {
    final key = widget.todo?.value;
    if (!mounted || key == null || !key.startsWith('due ')) return;
    widget.todo!.value = null;
    for (final r in list.rows) {
      if (dueKey(r) == key) return unawaited(_open(r));
    }
  }

  void _reload() => setState(() {
    _list = widget.api.due(all: _all);
  });

  /// The row's steps; back here, the list loads again.
  Future<void> _open(DueRow r) async {
    await openSteps(
      context,
      widget.api,
      r.steps,
      dutyTitle(r.kind, r.period),
      widget.onSignedOut,
    );
    if (mounted) _reload();
  }

  Future<void> _deviceCode() async {
    try {
      final c = await widget.api.deviceCode();
      if (!mounted) return;
      final until = TimeOfDay.fromDateTime(c.expires.toLocal()).format(context);
      await showDialog<void>(
        context: context,
        builder: (context) => AlertDialog(
          icon: const Icon(Icons.add_to_home_screen),
          title: const Text('Kod'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SelectionArea(
                child: Text(
                  c.code,
                  style: const TextStyle(
                    fontSize: AppTextSize.display,
                    fontFamily: 'monospace',
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              Text('Jednorazowy: $until'),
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
  Widget build(BuildContext context) => AppPage(
    name: 'Terminy',
    actions: [
      if (!siteApp)
        IconButton(
          tooltip: 'PIT-36',
          onPressed: () => openPit36(context, widget.api, widget.onSignedOut),
          icon: const Icon(Icons.request_quote),
        ),
      IconButton(
        tooltip: 'Rozliczenie',
        onPressed: () => openSteps(
          context,
          widget.api,
          '/api/year-end',
          'Rozliczenie',
          widget.onSignedOut,
        ),
        icon: const Icon(Icons.event_available),
      ),
      if (!siteApp)
        AppTip(
          word: 'Urządzenie',
          demo: AppDemo.add,
          child: IconButton(
            onPressed: _deviceCode,
            icon: const Icon(Icons.add_to_home_screen),
          ),
        ),
      if (!siteApp)
        IconButton(
          tooltip: 'Wyloguj',
          onPressed: _logout,
          icon: const Icon(Icons.logout),
        ),
    ],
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
          return const Center(child: AppProgress());
        }
        return Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 960),
            child: ListView(
              padding: const EdgeInsets.all(AppSpacing.sm).add(AppPage.room),
              children: [
                CheckboxListTile(
                  title: const Text('Zrobione'),
                  subtitle: Text('Dziś ${list.today}'),
                  value: _all,
                  onChanged: (v) {
                    _all = v!;
                    _reload();
                  },
                ),
                if (list.rows.isEmpty)
                  const EmptyState(
                    icon: Icons.check_circle,
                    title: 'Gotowe',
                    message: '0 / 90 dni',
                  ),
                for (final r in list.rows)
                  DueTile(row: r, today: list.today, onTap: () => _open(r)),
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

/// One duty on two short lines: what and how much (nothing at 0), then by when
/// and what it asks (and a DIFF mark); a tap opens its steps, with the file,
/// the page and the transfer. The pill says late (danger), soon (warning)
/// or DIFF (info).
class DueTile extends StatelessWidget {
  const new({
    required this.row,
    required this.today,
    required this.onTap,
    super.key,
  });

  final DueRow row;
  final String today;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final u = urgency(row, today);
    final (IconData icon, String mark, AppTone tone) = switch (u) {
      Urgency.late => (Icons.error, 'zaległe', AppTone.danger),
      Urgency.soon => (Icons.schedule, 'wkrótce', AppTone.warning),
      Urgency.diff => (Icons.difference, 'różnica', AppTone.info),
      Urgency.none => (Icons.event, 'termin', AppTone.neutral),
    };
    return AppCard(
      margin: const EdgeInsets.symmetric(vertical: AppSpacing.xs / 2),
      padding: EdgeInsets.zero,
      child: ListTile(
        leading: Icon(
          icon,
          color: tone.iconColor(Theme.of(context).colorScheme),
          semanticLabel: mark,
        ),
        title: Text(dutyTitle(row.kind, row.period)),
        subtitle: Text(
          [
            '${row.date} (${daysLabel(daysTo(today, row.date))})',
            if (row.note.isNotEmpty) row.note,
            if (u == Urgency.diff) 'RÓŻNICA',
          ].join(' · '),
        ),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if ((row.pay ?? 0) > 0) Text(pln(row.pay)),
            if (row.done) const Icon(Icons.check),
          ],
        ),
        onTap: onTap,
      ),
    );
  }
}
