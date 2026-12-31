import 'dart:convert';

import 'package:design_system/design_system.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/esign.dart';
import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/guide.dart';
import 'package:ksiegowosc_app/mail.dart';
import 'package:ksiegowosc_app/official.dart';
import 'package:ksiegowosc_app/phone_calendar.dart';
import 'package:ksiegowosc_app/pl.dart';
import 'package:ksiegowosc_app/steps.dart';
import 'package:ksiegowosc_app/ui/browse_step.dart';
import 'package:ksiegowosc_app/ui/esign_dialog.dart';
import 'package:ksiegowosc_app/ui/esign_file.dart';
import 'package:ksiegowosc_app/ui/firm_screen.dart';
import 'package:ksiegowosc_app/ui/guide_screen.dart';
import 'package:ksiegowosc_app/ui/loader.dart';
import 'package:ksiegowosc_app/ui/pay_screen.dart';
import 'package:ksiegowosc_app/ui/plan_timeline.dart';
import 'package:ksiegowosc_app/ui/step_card.dart';
import 'package:material_ui/material_ui.dart';

/// A list of steps from [path] (steps.dart): "Koniec roku", "Zmiana konta
/// firmowego", "Odejście od biura". Each step shows a green tick when
/// done, its number while to do, an "i" when it is only to know; the first
/// one to do stands open. Its buttons open a page or another screen, copy a
/// value or ask the server to do the step, and the list then loads again.
class StepsScreen extends StatefulWidget {
  const new({
    required this.api,
    required this.path,
    required this.title,
    required this.onSignedOut,
    this.web,
    this.mailer = openMail,
    this.esigner = openEsign,
    this.picker,
    this.saver,
    this.bar = true,
    this.compact = false,
    this.today = DateTime.now,
    this.reload = 0,
    this.todo,
    super.key,
  });

  final Api api;
  final String path;
  final String title;
  final VoidCallback onSignedOut;

  /// Pages open in a new tab (the PC) instead of inside the app; null: as
  /// the platform does.
  final bool? web;

  /// Opens a step's e-mail (mail.dart); tests pass their own.
  final Mailer mailer;

  /// Opens mObywatel with the file to sign (esign.dart), and the chooser
  /// for the signed one; tests pass their own.
  final Esigner esigner;
  final FilePicker? picker;

  /// Saves a step's file (file_save.dart); tests pass their own.
  final FileSaver? saver;

  /// False: just the list, inside another page (the Kontrola tab).
  final bool bar;

  /// Kontrola's list (GET /api/plan), made to fit one screen: no intro or
  /// source, one line a step with nothing open, the done ones hidden, then
  /// the steps with days on a timeline (plan_timeline.dart); pull it to
  /// load again.
  final bool compact;

  /// Today, for Kontrola's timeline.
  final DateTime Function() today;

  /// A new number loads the list again, the old one showing till the new
  /// one comes (the Kontrola tab opened again, the app back on screen).
  final int reload;

  /// Kontrola: the step whose card opens by itself (HomeScreen.todo).
  final ValueNotifier<String?>? todo;

  @override
  State<StepsScreen> createState() => _StepsScreenState();
}

/// Opens [path]'s steps under [title] (Moja firma, Do zrobienia).
Future<void> openSteps(
  BuildContext context,
  Api api,
  String path,
  String title,
  VoidCallback onSignedOut,
) => Navigator.of(context).push(
  MaterialPageRoute<void>(
    builder: (_) => StepsScreen(
      api: api,
      path: path,
      title: title,
      onSignedOut: onSignedOut,
    ),
  ),
);

class _StepsScreenState extends State<StepsScreen> with WidgetsBindingObserver {
  late Future<Steps> _steps = _fetch();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // With no list the screen says why, and the key waits for the next one.
    if (widget.compact) _steps.then(_openAsked).ignore();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Back from another app (you sent the e-mail, saved the UPO): what you did
  /// there may have ticked a step off. Kontrola asks for a new load itself.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed || !widget.bar) return;
    setState(() {
      _steps = _fetch();
    });
  }

  @override
  void didUpdateWidget(StepsScreen old) {
    super.didUpdateWidget(old);
    if (widget.reload != old.reload) _steps = _fetch();
  }

  /// The steps; each guide's photos are asked for at once, so a guide opens
  /// with its pictures already here.
  Future<Steps> _fetch() => widget.api.steps(widget.path).then((s) {
    for (final st in s.steps) {
      if (st.guide case final g?) preloadShots(widget.api, g);
    }
    return s;
  });
  bool _busy = false;

  /// Kontrola: the done steps of "Odejście od biura" show too.
  bool _showDone = false;

  /// Kontrola: the step asked for ([StepsScreen.todo]).
  FirmStep? _asked;

  void _openAsked(Steps s) {
    final key = widget.todo?.value;
    if (!mounted || key == null || !key.startsWith('step ')) return;
    widget.todo!.value = null;
    setState(() {
      _asked = s.steps
          .where((st) => st.when != null && stepKey(st) == key)
          .firstOrNull;
    });
  }

  /// The newest word replaces the one shown (a copy, then a step done).
  void _say(String s) => showToast(context, s);

  Future<void> _copy(String label, String value) async {
    await Clipboard.setData(ClipboardData(text: value));
    if (mounted) _say('Skopiowano: $label');
  }

  Future<String?> _askLine(StepAction a) {
    final c = TextEditingController();
    return showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(a.label),
        content: TextField(
          controller: c,
          autofocus: true,
          decoration: InputDecoration(labelText: a.input, hintText: a.hint),
          onSubmitted: (v) => Navigator.of(context).pop(v),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Anuluj'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(c.text),
            child: const Text('Zapisz'),
          ),
        ],
      ),
    );
  }

  FilePicker get _picker => widget.picker ?? FilePicker();

  /// mObywatel's way (esign_dialog.dart) till you send the signed PDF (its
  /// base64), check the PC's Downloads or back out; [now]: that one alone.
  Future<String?> _esign(StepEsign e, EsignChoice? now) async {
    final phone = _picker.supported;
    while (true) {
      if (!mounted) return null;
      switch (now ?? await showEsign(context, e, phone: phone)) {
        case EsignChoice.open:
          final ok = await widget.api
              .bytes(e.file)
              .then((f) => widget.esigner(e, f), onError: (_) => false);
          if (!ok && mounted) {
            _say('✗ mObywatel');
          }
        case EsignChoice.send:
          final p = await _picker.pick();
          if (p != null) return base64Encode(p.bytes);
          if (now != null) return null;
        case EsignChoice.check:
          if (mounted) {
            setState(() {
              _steps = _fetch();
            });
          }
          return null;
        case null:
          return null;
      }
    }
  }

  Future<void> _do(StepAction a, [EsignChoice? now]) async {
    String? value;
    if (a.esign case final e?) {
      value = await _esign(e, now);
      if (value == null) return;
    } else if (a.browse case final b?) {
      final web = widget.web ?? kIsWeb;
      if (!await browseStep(context, widget.api, b, web: web)) return;
      if (!mounted) return;
    } else if (a.input != null) {
      value = await _askLine(a);
      if (value == null || value.trim().isEmpty) return;
    }
    setState(() => _busy = true);
    try {
      if (a.mail case final m?) {
        final file = m.attach == null
            ? null
            : await widget.api.bytes(m.attach!);
        if (!await widget.mailer(m, file)) {
          if (mounted) _say('✗ poczta');
          return;
        }
      }
      final said = await widget.api.stepAction(a, value?.trim());
      if (!mounted) return;
      _say(said);
      setState(() {
        _steps = _fetch();
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.signedOut) return widget.onSignedOut();
      _say(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pdf(StepEsign e) => showEsignFile(
    context,
    widget.api,
    e,
    saver: widget.saver,
    say: _say,
    onSignedOut: widget.onSignedOut,
  );

  /// Saves the step's file and says where it went.
  Future<void> _file(({String label, String folder, String file}) f) async {
    final file = FirmFile(
      folder: f.folder,
      label: f.label,
      name: f.file,
      size: 0,
      date: '',
    );
    String said;
    try {
      said = await (widget.saver ?? platformFileSaver()).save(
        file,
        widget.api.bytes,
      );
    } on Object catch (e) {
      said = 'Nie udało się zapisać: $e';
    }
    if (mounted) _say(said);
  }

  void _link(({String label, String url}) l) => openLink(
    context,
    Official(l.label, l.url, const []),
    web: widget.web ?? kIsWeb,
  );

  void _guide(String title, Guide g) => Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) =>
          GuideScreen(api: widget.api, title: title, guide: g, onLink: _link),
    ),
  );

  /// A step's key to another screen; back here, the list loads again (the
  /// other screen may have done this step).
  Future<void> _open(({String label, String path, String title}) o) async {
    await (o.path == '/api/pit36'
        ? openPit36(context, widget.api, widget.onSignedOut)
        : openSteps(context, widget.api, o.path, o.title, widget.onSignedOut));
    if (mounted) {
      setState(() {
        _steps = _fetch();
      });
    }
  }

  @override
  Widget build(BuildContext context) =>
      widget.bar ? AppPage(name: widget.title, body: _list()) : _list();

  /// Step [i] of [s] as a card.
  Widget _card(Steps s, int i, {required bool open}) => StepCard(
    n: i + 1,
    step: s.steps[i],
    open: open,
    compact: widget.compact,
    busy: _busy,
    onLink: _link,
    onGuide: (g) => _guide(s.steps[i].title, g),
    onCopy: _copy,
    onAction: _do,
    onOpen: _open,
    onFile: _file,
    onPdf: _pdf,
    onSigned: (a) =>
        _do(a, _picker.supported ? EsignChoice.send : EsignChoice.check),
    phone: _picker.supported,
    pay: (t) => TransferCard(
      t: t,
      today: widget.today().toIso8601String().substring(0, 10),
      ids: widget.api.officialIds,
    ),
  );

  /// Kontrola: "Odejście od biura" (what is done hidden till you ask),
  /// then the timeline of the steps with days.
  List<Widget> _plan(Steps s) {
    final leave = [
      for (final (i, st) in s.steps.indexed)
        if (st.when == null) (i, st),
    ];
    final done = leave.where((e) => e.$2.state == StepMark.done).length;
    final timed = [
      for (final (i, st) in s.steps.indexed)
        if (st.when != null) (i, st),
    ];
    return [
      for (final (i, st) in leave)
        if (_showDone || st.state != StepMark.done) _card(s, i, open: false),
      if (done > 0)
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () => setState(() => _showDone = !_showDone),
            icon: Icon(
              _showDone ? Icons.visibility_off : Icons.visibility,
              size: 18,
            ),
            label: Text(_showDone ? 'Ukryj' : 'Zrobione ($done)'),
          ),
        ),
      if (timed.isNotEmpty)
        PlanTimeline(
          steps: timed,
          today: widget.today(),
          asked: _asked,
          card: (i) => _card(s, i, open: true),
        ),
    ];
  }

  Widget _list() => widget.compact
      ? Loader<Steps>(
          future: _steps,
          onSignedOut: widget.onSignedOut,
          whole: (context, s) => RefreshIndicator(
            // The spinner stops when the answer comes; the Loader shows it,
            // or the error, or sends you to sign in.
            onRefresh: () {
              final f = _fetch();
              setState(() {
                _steps = f;
              });
              return f.then((_) {}, onError: (_) {});
            },
            // Not a lazy list: the timeline scrolls to the step asked for.
            child: SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              // Pushed on its own, AppPage's back button may lie over the end.
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm)
                  .add(
                    ModalRoute.canPopOf(context) ?? false
                        ? AppPage.room
                        : EdgeInsets.zero,
                  ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final w in s.warnings)
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        vertical: AppSpacing.xs,
                      ),
                      child: AppCard(
                        padding: EdgeInsets.zero,
                        child: ListTile(
                          leading: Icon(
                            Icons.warning_amber,
                            color: AppPillTone.warning.color,
                          ),
                          title: Text(pl(w)),
                        ),
                      ),
                    ),
                  ..._plan(s),
                ],
              ),
            ),
          ),
        )
      : _full();

  Widget _full() => Loader<Steps>(
    future: _steps,
    onSignedOut: widget.onSignedOut,
    builder: (context, s) => [
      // Which steps these are (a tax day's own name).
      if (widget.bar)
        Padding(
          padding: const EdgeInsets.all(AppSpacing.sm),
          child: Text(
            widget.title,
            style: Theme.of(context).textTheme.titleLarge,
          ),
        ),
      Padding(
        padding: const EdgeInsets.all(AppSpacing.sm),
        child: Text(s.intro, style: Theme.of(context).textTheme.bodyLarge),
      ),
      for (final w in s.warnings)
        AppCard(
          margin: const EdgeInsets.all(AppSpacing.xs),
          padding: EdgeInsets.zero,
          child: ListTile(
            leading: const Icon(Icons.warning_amber),
            title: Text(w),
          ),
        ),
      for (var i = 0; i < s.steps.length; i++) _card(s, i, open: i == s.next),
      if (s.source.isNotEmpty)
        Padding(
          padding: const EdgeInsets.all(AppSpacing.sm),
          child: Text(
            'Źródło: ${s.source}.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ),
    ],
  );
}
