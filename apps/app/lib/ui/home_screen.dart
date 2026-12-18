import 'dart:async';

import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/backup_copy.dart';
import 'package:ksiegowosc_app/offline.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/push.dart';
import 'package:ksiegowosc_app/ui/ask_screen.dart';
import 'package:ksiegowosc_app/ui/check_screen.dart';
import 'package:ksiegowosc_app/ui/due_screen.dart';
import 'package:ksiegowosc_app/ui/main_screen.dart';
import 'package:ksiegowosc_app/ui/offline_bar.dart';
import 'package:ksiegowosc_app/ui/pay_screen.dart';
import 'package:ksiegowosc_app/ui/savings_screen.dart';
import 'package:material_ui/material_ui.dart';

/// The tabs, as in the provider's app: Start (Wystaw fakturę, Dodaj koszt, the
/// firm account, last month's taxes and ZUS; the year's books behind
/// Statystyki), what is due, the transfers, the checks,
/// the tax agent; and Oszczędzanie, where your own money goes.
/// A tab loads its data the first time you open it; Kontrola loads again
/// each time you open it and when the app comes back on screen, so a change
/// on the server shows without a pull. On the phone it also keeps a copy
/// of the newest backup pack (backup_copy.dart), and a copy of every tab
/// (offline_sync.dart): while the PC does not answer, the bar above the tab
/// row says so, the PC is tried again each minute and when the app comes
/// back on screen, and once it answers the tabs load again and what waited
/// on the phone goes (docs/offline.md).
class HomeScreen extends StatefulWidget {
  const new({
    required this.api,
    required this.onSignedOut,
    this.packs,
    this.push,
    super.key,
  });

  final Api api;
  final VoidCallback onSignedOut;
  final PackStore? packs;

  /// Phone notes: what is due goes to Android's note with the PC off.
  final PhonePush? push;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  int _tab = 0;
  final _opened = <int>{0};

  /// Kontrola's reload count (CheckScreen.reload).
  int _checks = 0;

  /// Goes up when the PC answers again: the tabs load anew.
  int _back = 0;
  late Offline? _was = widget.api.offline.value;
  Timer? _retry;
  late final PackStore _packs = widget.packs ?? platformPackStore();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.api.offline.addListener(_onLine);
    _onLine();
    unawaited(_copyBackup());
    unawaited(_sync());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.api.offline.removeListener(_onLine);
    _retry?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) return;
    if (widget.api.offline.value != null) return _tryAgain();
    if (_opened.contains(3)) setState(() => _checks++);
    unawaited(_sync());
  }

  /// The PC went (a minute's retry starts) or came back (the tabs load
  /// again, what waited goes).
  void _onLine() {
    final now = widget.api.offline.value;
    final was = _was;
    _was = now;
    if (now == null) {
      _retry?.cancel();
      _retry = null;
    } else {
      _retry ??= Timer.periodic(const Duration(minutes: 1), (_) => _tryAgain());
    }
    if (was != null && now == null && mounted) {
      setState(() => _back++);
      unawaited(_sync());
    }
  }

  void _tryAgain() => unawaited(widget.api.retry());

  /// Sends what waited, then fetches the copy of every tab (at most once
  /// an hour; the firm's files on Wi-Fi only).
  Future<void> _sync() async {
    final said = await flush(widget.api);
    if (said.isNotEmpty && mounted) _say(said.join('\n'));
    await prefetch(
      widget.api,
      wifi: _packs.supported ? _packs.unmetered : null,
      onDue: widget.push?.keepDue,
    );
  }

  void _say(String line) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(line)));

  Future<void> _copyBackup() async {
    String? line;
    try {
      line = await syncBackup(widget.api, _packs);
    } on ApiException catch (e) {
      // No PC: the bar above the tab row says so already.
      if (!e.unreachable) line = 'Kopia zapasowa się nie udała: $e';
    } on Object catch (e) {
      line = 'Kopia zapasowa się nie udała: $e';
    }
    if (line == null || !mounted) return;
    _say(line);
  }

  Widget _page(int i) => switch (i) {
    0 => MainScreen(api: widget.api, onSignedOut: widget.onSignedOut),
    1 => DueScreen(api: widget.api, onSignedOut: widget.onSignedOut),
    2 => PayScreen(api: widget.api, onSignedOut: widget.onSignedOut),
    3 => CheckScreen(
      api: widget.api,
      onSignedOut: widget.onSignedOut,
      reload: _checks,
    ),
    4 => AskScreen(api: widget.api, onSignedOut: widget.onSignedOut),
    _ => SavingsScreen(api: widget.api, onSignedOut: widget.onSignedOut),
  };

  @override
  Widget build(BuildContext context) => Scaffold(
    body: IndexedStack(
      index: _tab,
      children: [
        for (var i = 0; i < 6; i++)
          if (_opened.contains(i))
            // Zapytaj keeps its talk when the PC comes back.
            KeyedSubtree(
              key: ValueKey('$i ${i == 4 ? 0 : _back}'),
              child: _page(i),
            )
          else
            const SizedBox.shrink(),
      ],
    ),
    bottomNavigationBar: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        OfflineBar(api: widget.api, onRetry: _tryAgain),
        HomeTabs(
          tab: _tab,
          onTab: (i) => setState(() {
            _tab = i;
            if (!_opened.add(i) && i == 3) _checks++;
          }),
        ),
      ],
    ),
  );
}

/// The tabs in one low row: each icon with its name beside it, not under it,
/// so the screens keep the height.
class HomeTabs extends StatelessWidget {
  const new({required this.tab, required this.onTab, super.key});

  final int tab;
  final ValueChanged<int> onTab;

  static const List<(IconData, String)> _tabs = [
    (Icons.home, 'Start'),
    (Icons.event, 'Terminy'),
    (Icons.payments, 'Przelewy'),
    (Icons.fact_check, 'Kontrola'),
    (Icons.gavel, 'Zapytaj'),
    (Icons.savings, 'Oszczędzanie'),
  ];

  @override
  Widget build(BuildContext context) {
    final c = Theme.of(context).colorScheme;
    return Material(
      color: c.surfaceContainer,
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 44,
          child: Row(
            children: [
              for (final (i, (icon, label)) in _tabs.indexed)
                Expanded(
                  child: Semantics(
                    selected: i == tab,
                    button: true,
                    child: InkWell(
                      onTap: () => onTab(i),
                      child: Center(
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: i == tab ? c.secondaryContainer : null,
                              borderRadius: BorderRadius.circular(16),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  icon,
                                  size: 18,
                                  color: i == tab
                                      ? c.onSecondaryContainer
                                      : c.onSurfaceVariant,
                                ),
                                const SizedBox(width: 3),
                                Text(
                                  label,
                                  style: Theme.of(context).textTheme.labelMedium
                                      ?.copyWith(
                                        color: i == tab
                                            ? c.onSecondaryContainer
                                            : c.onSurfaceVariant,
                                        fontWeight: i == tab
                                            ? FontWeight.bold
                                            : null,
                                      ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
