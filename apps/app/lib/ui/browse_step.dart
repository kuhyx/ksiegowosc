import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/official.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/ui/web_screen.dart';
import 'package:ksiegowosc_app/web_download.dart';
import 'package:material_ui/material_ui.dart';

/// A step's site (StepAction.browse). On the phone: the site inside the app,
/// where each file you download goes to Dokumenty firmy (Z telefonu), named
/// with [b]'s prefix; true once you close it. On the PC ([web]): a new tab,
/// then a box asks if the file is in Downloads; true for Sprawdź.
Future<bool> browseStep(
  BuildContext context,
  Api api,
  ({String url, String prefix}) b, {
  required bool web,
  DateTime Function() now = DateTime.now,
}) async {
  if (!web) {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => WebScreen(
          url: b.url,
          onDownload: (name, bytes) async {
            final r = await sendOrKeep(
              api,
              keptName(b.prefix, name, bytes, now()),
              bytes,
            );
            return r.saved == null
                ? '${r.waits}.'
                : 'Wysłane do Dokumentów firmy: ${r.saved}.';
          },
        ),
      ),
    );
    return true;
  }
  await openLink(context, Official(b.prefix, b.url, ''), web: true);
  if (!context.mounted) return false;
  final check = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(b.prefix),
      content: const Text(
        'Zapisz plik (PDF albo XML) w Pobranych na tym komputerze, '
        'potem kliknij Sprawdź.',
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: const Text('Anuluj'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(true),
          child: const Text('Sprawdź'),
        ),
      ],
    ),
  );
  return check ?? false;
}
