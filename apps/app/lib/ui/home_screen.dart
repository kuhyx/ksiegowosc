import 'dart:async';

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/backup_copy.dart';
import 'package:ksiegowosc_app/legal/base.dart';
import 'package:ksiegowosc_app/legal/store.dart';
import 'package:ksiegowosc_app/offline.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/phone/ask.dart';
import 'package:ksiegowosc_app/push.dart';
import 'package:ksiegowosc_app/site_app.dart';
import 'package:ksiegowosc_app/ui/ask_screen.dart';
import 'package:ksiegowosc_app/ui/check_screen.dart';
import 'package:ksiegowosc_app/ui/due_screen.dart';
import 'package:ksiegowosc_app/ui/main_screen.dart';
import 'package:ksiegowosc_app/ui/offline_bar.dart';
import 'package:ksiegowosc_app/ui/pay_screen.dart';
import 'package:material_ui/material_ui.dart';

/// The tabs: Start (Wystaw fakturę, Dodaj koszt, the
/// firm account, last month's taxes and ZUS; the year's books behind
/// Statystyki), what is due, the transfers, the checks,
/// and the tax agent. Only the firm's money is here.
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
    this.legal,
    this.todo,
    super.key,
  });

  final Api api;
  final VoidCallback onSignedOut;
  final PackStore? packs;

  /// Phone notes: what is due goes to Android's note with the PC off.
  final PhonePush? push;

  /// The phone's copy of the law; the platform's when not given.
  final LegalBase? legal;

  /// The key of what to open first (phone_calendar.dart: a tax day, a step of
  /// Kontrola), from an app that embeds this one. The tab that has it empties
  /// it once its list is here; a key that is gone leaves you on that list.
  final ValueNotifier<String?>? todo;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  late int _tab = switch (widget.todo?.value) {
    final key? when key.startsWith('due ') => 1,
    final key? when key.startsWith('step ') => 3,
    _ => 0,
  };
  late final _opened = <int>{_tab};

  /// Kontrola's reload count (CheckScreen.reload).
  int _checks = 0;

  /// Goes up when the PC answers again: the tabs load anew.
  int _back = 0;
  late Offline? _was = widget.api.offline.value;
  Timer? _retry;
  late final PackStore _packs = widget.packs ?? platformPackStore();
  late final LegalBase? _legal = widget.legal ?? platformLegal();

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
    final legal = _legal;
    try {
      if (legal == null || !await hasClaudePhone()) return;
      await legal.sync(
        widget.api,
        unmetered: () async => _packs.supported && await _packs.unmetered(),
      );
    } on Object catch (e) {
      // The old copy stays; without one a phone answer says so.
      debugPrint('legal copy: $e');
    }
  }

  void _say(String line) => showToast(context, line);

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
    1 => DueScreen(
      api: widget.api,
      onSignedOut: widget.onSignedOut,
      todo: widget.todo,
    ),
    2 => PayScreen(api: widget.api, onSignedOut: widget.onSignedOut),
    3 => CheckScreen(
      api: widget.api,
      onSignedOut: widget.onSignedOut,
      reload: _checks,
      todo: widget.todo,
    ),
    _ => AskScreen(
      api: widget.api,
      onSignedOut: widget.onSignedOut,
      legal: _legal,
    ),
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

/// The bottom bar with the app's tabs.
class HomeTabs extends StatelessWidget {
  const new({required this.tab, required this.onTab, super.key});

  final int tab;
  final ValueChanged<int> onTab;

  static const List<(IconData, String)> _tabs = [
    (Icons.home, 'Start'),
    (Icons.event, 'Terminy'),
    (Icons.payments, 'Przelewy'),
    (Icons.fact_check, 'Kontrola'),
    // The agent runs on the PC only.
    if (!siteApp) (Icons.gavel, 'Zapytaj'),
  ];

  @override
  Widget build(BuildContext context) => NavigationBar(
    selectedIndex: tab,
    onDestinationSelected: onTab,
    destinations: [
      for (final (icon, label) in _tabs)
        NavigationDestination(icon: Icon(icon), label: label),
    ],
  );
}
