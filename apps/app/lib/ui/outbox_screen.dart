import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/offline.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/outbox.dart';
import 'package:ksiegowosc_app/taxes.dart';
import 'package:ksiegowosc_app/ui/ksef_confirm.dart';
import 'package:material_ui/material_ui.dart';

/// "Czeka na komputer" (docs/offline.md): what waits on the phone for the
/// PC. Files and questions go by themselves once the PC answers ("Wyślij
/// teraz" tries at once); an invoice goes only when you send it here, after
/// one more question, so nothing reaches KSeF by itself. Each one can go.
class OutboxScreen extends StatefulWidget {
  const new({required this.api, super.key});

  final Api api;

  @override
  State<OutboxScreen> createState() => _OutboxScreenState();
}

class _OutboxScreenState extends State<OutboxScreen> {
  late final Outbox _box = widget.api.outbox!;
  late Future<List<OutItem>> _items = _load();
  bool _busy = false;

  Future<List<OutItem>> _load() async => [
    for (final i in await _box.items())
      if (i.kind != OutKind.answer) i,
  ];

  void _reload() => setState(() {
    _items = _load();
  });

  void _say(String line) => showToast(context, line);

  Future<void> _run(Future<String?> Function() job) async {
    setState(() => _busy = true);
    String? line;
    try {
      line = await job();
    } on Object catch (e) {
      line = 'Niewysłane: $e';
    }
    if (!mounted) return;
    setState(() => _busy = false);
    _reload();
    if (line != null) _say(line);
  }

  Future<String?> _flush() async {
    final said = await flush(widget.api);
    if (widget.api.offline.value != null) return noServer;
    return said.isEmpty ? 'Wysłano: 0' : said.join('\n');
  }

  Future<String?> _invoice(OutItem i) async {
    final api = widget.api;
    final k = await api.ksef();
    if (!mounted) return null;
    final draft = i.data['draft']! as Map<String, Object?>;
    final ok = await confirmKsef(
      context,
      live: k.live,
      what: '${i.title} · ${plDate('${draft['issued']}')}',
    );
    if (ok != true) return null;
    final r = await api.sendInvoice(draft);
    await _box.remove(i);
    return '${r.live ? 'Wysłano' : 'Próba'}: ${r.number} · KSeF ${r.ksef}';
  }

  static String _what(OutItem i) => switch (i.kind) {
    OutKind.file || OutKind.ask => 'Automatycznie',
    _ => 'Ręcznie',
  };

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Kolejka'),
      actions: [
        IconButton(
          tooltip: 'Wyślij',
          onPressed: _busy ? null : () => _run(_flush),
          icon: const Icon(Icons.send),
        ),
      ],
    ),
    body: FutureBuilder<List<OutItem>>(
      future: _items,
      builder: (context, snap) {
        final items = snap.data;
        if (items == null) {
          return const Center(child: AppProgress());
        }
        return ListView(
          children: [
            if (_busy) const LinearProgressIndicator(),
            if (items.isEmpty)
              const EmptyState(icon: Icons.outbox, title: 'Pusto', message: ''),
            for (final i in items)
              ListTile(
                leading: Icon(switch (i.kind) {
                  OutKind.file => Icons.upload_file,
                  OutKind.ask => Icons.gavel,
                  _ => Icons.receipt_long,
                }),
                title: Text(i.title),
                subtitle: Text('${_what(i)} · ${stamp(i.at)}'),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (i.kind == OutKind.invoice)
                      TextButton(
                        onPressed: _busy ? null : () => _run(() => _invoice(i)),
                        child: const Text('Wyślij'),
                      ),
                    IconButton(
                      tooltip: 'Usuń',
                      onPressed: _busy
                          ? null
                          : () => _run(() async {
                              await _box.remove(i);
                              return null;
                            }),
                      icon: const Icon(Icons.delete_outline),
                    ),
                  ],
                ),
              ),
          ],
        );
      },
    ),
  );
}
