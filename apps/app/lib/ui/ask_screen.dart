import 'dart:async';

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/legal/base.dart';
import 'package:ksiegowosc_app/outbox.dart';
import 'package:ksiegowosc_app/phone/ask.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:material_ui/material_ui.dart';
import 'package:phone_claude/phone_claude.dart';

/// Ask the tax agent: it answers from the law library and cites each rule
/// (docs/agent.md). The turns live in memory only. With no answer from the
/// PC, a question waits on the phone (outbox.dart) and its answer comes
/// here once the PC answers (docs/offline.md).
class AskScreen extends StatefulWidget {
  const new({
    required this.api,
    required this.onSignedOut,
    this.legal,
    super.key,
  });

  /// The phone's copy of the law library; null off Android.
  final LegalBase? legal;

  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<AskScreen> createState() => _AskScreenState();
}

class _AskScreenState extends State<AskScreen> {
  final _q = TextEditingController();
  final _turns = <Turn>[];
  bool _busy = false;
  String? _error;

  /// What the phone does now, while it answers.
  String? _state;

  /// The questions that wait for the PC.
  List<OutItem> _waiting = const [];
  Future<void> _reading = Future.value();

  @override
  void initState() {
    super.initState();
    widget.api.outbox?.count.addListener(_fromBox);
    _fromBox();
  }

  @override
  void dispose() {
    widget.api.outbox?.count.removeListener(_fromBox);
    _q.dispose();
    super.dispose();
  }

  /// The answers that came while you were away join the talk (and leave
  /// the phone's list); the questions still waiting show below. One read at
  /// a time, so no answer shows twice.
  void _fromBox() {
    if (widget.api.outbox != null) _reading = _reading.then((_) => _read());
  }

  Future<void> _read() async {
    final box = widget.api.outbox!;
    final items = await box.items();
    final came = [
      for (final i in items)
        if (i.kind == OutKind.answer) i,
    ];
    for (final i in came) {
      await box.remove(i);
    }
    if (!mounted) return;
    setState(() {
      _turns.addAll([
        for (final i in came)
          Turn(
            '${i.data['q']}',
            '${i.data['a']}',
            by:
                AnsweredBy.values.asNameMap()['${i.data['by']}'] ??
                AnsweredBy.desktop,
            note: '${i.data['note'] ?? ''}',
            tools: [
              for (final t in (i.data['tools'] as List<Object?>?) ?? []) '$t',
            ],
          ),
      ]);
      _waiting = [
        for (final i in items)
          if (i.kind == OutKind.ask && i.data['phone'] != true) i,
      ];
    });
  }

  Future<void> _send() async {
    final q = _q.text.trim();
    if (q.isEmpty || _busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final asked = await askZapytaj(
        widget.api,
        widget.legal,
        q,
        List.of(_turns),
        onState: _phone,
      );
      if (!mounted) return;
      _q.clear();
      final t = asked.turn;
      setState(() {
        if (t != null) _turns.add(t);
        _error = asked.problem;
      });
      _fromBox();
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.signedOut) return widget.onSignedOut();
      setState(
        () =>
            _error = e.status == 503 ? 'Agent jest wyłączony: $e' : 'Błąd: $e',
      );
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _state = null;
        });
      }
    }
  }

  void _phone(PhoneState s) {
    if (!mounted) return;
    setState(
      () => _state = switch (s.state) {
        'queued' => 'Telefon: czekam w kolejce…',
        'loading_model' => 'Telefon: wczytuję mały model…',
        _ when s.engine == 'local' => 'Odpowiada mały model na telefonie…',
        _ => 'Odpowiada Claude na telefonie…',
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Zapytaj'),
        actions: [
          IconButton(
            tooltip: 'Nowa rozmowa',
            onPressed: _busy ? null : () => setState(_turns.clear),
            icon: const Icon(Icons.delete_sweep),
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 960),
          child: Column(
            children: [
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  children: [
                    if (_turns.isEmpty)
                      const EmptyState(
                        icon: Icons.gavel,
                        title: 'Doradca podatkowy',
                        message:
                            'Zapytaj o podatki, ZUS, faktury lub terminy. '
                            'Każda odpowiedź podaje przepis: artykuł, ustawę '
                            'i Dz.U. Napisz „sprawdź mnie”, a agent sprawdzi '
                            'Twoje księgi.',
                      ),
                    for (final turn in _turns) ...[
                      Align(
                        alignment: Alignment.centerRight,
                        child: AppCard(
                          margin: const EdgeInsets.all(AppSpacing.xs),
                          padding: const EdgeInsets.all(AppSpacing.sm),
                          child: SelectableText(turn.q),
                        ),
                      ),
                      AppCard(
                        margin: const EdgeInsets.all(AppSpacing.xs),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            SelectableText(turn.a),
                            if (turn.by != AnsweredBy.desktop) ...[
                              AnsweredByLabel(turn.by, languageCode: 'pl'),
                              Text(turn.note, style: t.bodySmall),
                              Text(
                                'Księgi sprawdza tylko komputer.',
                                style: t.bodySmall,
                              ),
                            ],
                            if (turn.tools.isNotEmpty)
                              Text(
                                'Źródła sprawdzone: ${turn.tools.join('; ')}',
                                style: t.bodySmall,
                              ),
                          ],
                        ),
                      ),
                    ],
                    for (final w in _waiting)
                      Align(
                        alignment: Alignment.centerRight,
                        child: AppCard(
                          margin: const EdgeInsets.all(AppSpacing.xs),
                          padding: const EdgeInsets.all(AppSpacing.sm),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              SelectableText(w.title),
                              Text(
                                'Czeka na komputer: odpowiedź przyjdzie tu '
                                'sama.',
                                style: t.bodySmall,
                              ),
                            ],
                          ),
                        ),
                      ),
                    if (_busy) const LinearProgressIndicator(),
                    if (_state != null) Text(_state!, style: t.bodySmall),
                    if (_error != null)
                      Text(
                        _error!,
                        style: TextStyle(color: context.statusColors.danger),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(AppSpacing.sm),
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _q,
                        minLines: 1,
                        maxLines: 5,
                        maxLength: 4000,
                        decoration: const InputDecoration(
                          hintText: 'Np. czy muszę wysłać ZAW-NR?',
                          counterText: '',
                        ),
                        onSubmitted: (_) => _send(),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Wyślij',
                      onPressed: _busy ? null : _send,
                      icon: const Icon(Icons.send),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
