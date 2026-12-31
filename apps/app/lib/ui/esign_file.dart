import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/esign.dart';
import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/ui/files_screen.dart';
import 'package:material_ui/material_ui.dart';

/// Shows the file to sign as Dokumenty firmy does (files_screen.dart), or
/// says ([say]) why it cannot.
Future<void> showEsignFile(
  BuildContext context,
  Api api,
  StepEsign e, {
  required FileSaver? saver,
  required void Function(String) say,
  required VoidCallback onSignedOut,
}) async {
  FirmFile? file;
  try {
    file = (await api.files())
        .where((f) => f.folder == e.folder && f.name == e.name)
        .firstOrNull;
  } on ApiException catch (x) {
    if (!context.mounted) return;
    return x.signedOut ? onSignedOut() : say(x.message);
  }
  if (!context.mounted) return;
  if (file == null) return say('✗ ${e.name}');
  await Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => FileView(api: api, file: file!, saver: saver),
    ),
  );
}
