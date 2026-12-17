import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/ui/files_screen.dart';
import 'package:material_ui/material_ui.dart';

/// "Formularz PDF" on the PIT-36 preview: the server fills the MF's own
/// print forms (PIT-36 and PIT/B) as the books stand and keeps the PDF in
/// Dokumenty firmy (POST /api/pit36/pdf). A dialog says what to know about
/// it, then the PDF opens page by page ([FileView]). Nothing is filed.
class Pit36PdfButton extends StatefulWidget {
  const new({
    required this.api,
    required this.onSignedOut,
    this.saver,
    super.key,
  });

  final Api api;
  final VoidCallback onSignedOut;
  final FileSaver? saver;

  @override
  State<Pit36PdfButton> createState() => _Pit36PdfButtonState();
}

class _Pit36PdfButtonState extends State<Pit36PdfButton> {
  bool _busy = false;

  Future<void> _make() async {
    setState(() => _busy = true);
    Map<String, Object?> j;
    try {
      j = await widget.api.json('/api/pit36/pdf', body: const {});
    } on ApiException catch (e) {
      if (e.signedOut) return widget.onSignedOut();
      if (mounted) showError(context, 'Błąd: $e');
      return;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (!mounted) return;
    final notes = [for (final n in (j['notes'] as List<Object?>?) ?? []) '$n'];
    await _show(FirmFile.fromJson(j['file']! as Map<String, Object?>), notes);
  }

  Future<void> _show(FirmFile file, List<String> notes) async {
    final open = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('PIT-36 na druku MF'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('W Dokumentach firmy: ${file.name}.'),
              for (final n in notes)
                Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.sm),
                  child: Text('• $n'),
                ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(c).pop(false),
            child: const Text('Zamknij'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(c).pop(true),
            child: const Text('Pokaż PDF'),
          ),
        ],
      ),
    );
    if (open != true || !mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) =>
            FileView(api: widget.api, file: file, saver: widget.saver),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => _busy
      ? const Padding(
          padding: EdgeInsets.all(AppSpacing.sm),
          child: SizedBox.square(
            dimension: 24,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
        )
      : IconButton(
          tooltip: 'Formularz PDF',
          icon: const Icon(Icons.picture_as_pdf),
          onPressed: _make,
        );
}
