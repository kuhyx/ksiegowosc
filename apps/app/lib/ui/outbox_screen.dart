import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/offline.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/outbox.dart';
import 'package:ksiegowosc_app/taxes.dart';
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

  void _say(String line) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(line)));

  Future<void> _run(Future<String?> Function() job) async {
    setState(() => _busy = true);
    String? line;
    try {
      line = await job();
    } on Object catch (e) {
      line = 'Nie wysłano: $e';
    }
    if (!mounted) return;
    setState(() => _busy = false);
    _reload();
    if (line != null) _say(line);
  }

  Future<String?> _flush() async {
    final said = await flush(widget.api);
    if (widget.api.offline.value != null) return noServer;
    return said.isEmpty ? 'Nic nie zostało wysłane.' : said.join('\n');
  }

  Future<String?> _invoice(OutItem i) async {
    final api = widget.api;
    final k = await api.ksef();
    if (!mounted) return null;
    final draft = i.data['draft']! as Map<String, Object?>;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(
          k.live ? 'Wysłać do prawdziwego KSeF?' : 'Wysłać na serwer testowy?',
        ),
        content: Text(
          '${i.title}, wystawiona ${plDate('${draft['issued']}')}. '
          '${k.live ? 'Faktura od razu staje się prawdziwą fakturą. Nie da '
                    'się jej cofnąć, tylko skorygować.' : 'To tylko próba: '
                    'nic nie trafia do klienta ani do urzędu.'}',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c, false),
            child: const Text('Anuluj'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(c, true),
            child: Text(k.live ? 'Tak, wyślij naprawdę' : 'Wyślij próbę'),
          ),
        ],
      ),
    );
    if (ok != true) return null;
    final r = await api.sendInvoice(draft);
    await _box.remove(i);
    return '${r.live ? 'Wysłano do KSeF' : 'Próba na serwerze testowym'}: '
        'faktura ${r.number}, numer KSeF ${r.ksef}.';
  }

  static String _what(OutItem i) => switch (i.kind) {
    OutKind.file => 'Plik do Dokumentów firmy (Z telefonu), pójdzie sam',
    OutKind.ask => 'Pytanie do agenta, pójdzie samo',
    _ => 'Faktura: wyślij ją sam, gdy komputer odpowiada',
  };

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Czeka na komputer'),
      actions: [
        IconButton(
          tooltip: 'Wyślij teraz',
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
          return const Center(child: CircularProgressIndicator());
        }
        return ListView(
          children: [
            if (_busy) const LinearProgressIndicator(),
            if (items.isEmpty)
              const EmptyState(
                icon: Icons.outbox,
                title: 'Nic nie czeka',
                message: 'Wszystko poszło na komputer.',
              ),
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
