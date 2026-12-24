import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/site_app.dart' show siteApp;
import 'package:ksiegowosc_app/ui/loader.dart';
import 'package:material_ui/material_ui.dart';

/// The server takes 20 MB at most.
const int maxUpload = 20 * 1024 * 1024;

/// Picks a file on the phone and sends it to the PC's "Z telefonu" folder;
/// the line to show, or null when you backed out.
Future<String?> sendFile(Api api, FilePicker picker) async {
  try {
    final p = await picker.pick();
    if (p == null) return null;
    if (p.bytes.length > maxUpload) {
      return 'Plik ma ponad 20 MB, więc go nie wysłano.';
    }
    final r = await sendOrKeep(api, p.name, p.bytes);
    return r.saved == null ? r.waits : 'Zapisano na komputerze jako ${r.saved}';
  } on Object catch (e) {
    return 'Nie wysłano: $e';
  }
}

/// "Dokumenty firmy": the firm's files on the PC by folder,
/// each one to read here (a PDF page by page). On the phone you can also
/// send a file in; it lands in the PC's "Z telefonu" folder and nowhere else.
class FilesScreen extends StatefulWidget {
  const new({
    required this.api,
    required this.onSignedOut,
    this.picker,
    this.saver,
    super.key,
  });

  final Api api;
  final VoidCallback onSignedOut;
  final FilePicker? picker;

  /// Saves a file on the phone, or downloads it on the PC (file_save.dart).
  final FileSaver? saver;

  @override
  State<FilesScreen> createState() => _FilesScreenState();
}

class _FilesScreenState extends State<FilesScreen> {
  late Future<List<FirmFile>> _files = widget.api.files();
  late final FilePicker _picker = widget.picker ?? FilePicker();

  Future<void> _send() async {
    final messenger = ScaffoldMessenger.of(context);
    final line = await sendFile(widget.api, _picker);
    if (line == null) return;
    setState(() {
      _files = widget.api.files();
    });
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(line)));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Dokumenty firmy')),
    floatingActionButton: _picker.supported
        ? FloatingActionButton.extended(
            onPressed: _send,
            icon: const Icon(Icons.upload_file),
            label: const Text('Wyślij plik'),
          )
        : null,
    body: Loader<List<FirmFile>>(
      future: _files,
      onSignedOut: widget.onSignedOut,
      builder: (context, files) => [
        if (files.isEmpty)
          const EmptyState(
            icon: Icons.folder_off,
            title: 'Brak dokumentów',
            message: siteApp
                ? 'Na tej stronie własna firma nie ma plików.'
                : 'Na komputerze nie ma jeszcze żadnego pliku firmy.',
          ),
        // One folded card a folder, so the screen fits the phone; a folder
        // opens to its files (on its own when it is the only one).
        for (final label in {for (final f in files) f.label})
          Card(
            child: ExpansionTile(
              initiallyExpanded: files.every((f) => f.label == label),
              // one-look: the card is the frame; an open folder needs no lines
              shape: const Border(),
              dense: true,
              visualDensity: VisualDensity.compact,
              // One line a folder: its name, and its count on the right.
              title: Row(
                children: [
                  Expanded(child: Text(label)),
                  Text(
                    filesCount(files.where((f) => f.label == label).length),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
              children: [
                for (final f in files)
                  if (f.label == label)
                    ListTile(
                      dense: true,
                      leading: Icon(
                        f.pages != null
                            ? Icons.picture_as_pdf
                            : f.image
                            ? Icons.image
                            : Icons.description,
                      ),
                      title: Text(f.base),
                      subtitle: Text(
                        [
                          if (f.dir.isNotEmpty) f.dir,
                          f.date,
                          sizeLabel(f.size),
                          if (f.pages != null) 'stron: ${f.pages}',
                        ].join(' · '),
                      ),
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => FileView(
                            api: widget.api,
                            file: f,
                            saver: widget.saver,
                          ),
                        ),
                      ),
                    ),
              ],
            ),
          ),
      ],
    ),
  );
}

/// One file: a PDF page by page (each drawn on the PC), a picture, or text;
/// the key on top saves it (on the phone) or downloads it (on the PC).
class FileView extends StatefulWidget {
  const new({required this.api, required this.file, this.saver, super.key});

  final Api api;
  final FirmFile file;
  final FileSaver? saver;

  @override
  State<FileView> createState() => _FileViewState();
}

class _FileViewState extends State<FileView> {
  int _page = 1;
  late final FileSaver _saver = widget.saver ?? platformFileSaver();

  Future<void> _save() async {
    final messenger = ScaffoldMessenger.of(context);
    String line;
    try {
      line = await _saver.save(widget.file, widget.api.bytes);
    } on Object catch (e) {
      line = 'Nie zapisano: $e';
    }
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(line)));
  }

  /// Each path fetched once while the file is open (a failed one is asked
  /// again); a PDF's next page is fetched before you turn to it.
  final Map<String, Future<Uint8List>> _got = {};
  Future<Uint8List> _get(String path) {
    final had = _got[path];
    if (had != null) return had;
    final got = _got[path] = widget.api.bytes(path);
    unawaited(
      got.then<void>(
        (_) {},
        onError: (Object _) {
          _got.remove(path)?.ignore();
        },
      ),
    );
    return got;
  }

  Widget _bytes(String path, Widget Function(Uint8List b) show) =>
      FutureBuilder<Uint8List>(
        key: ValueKey(path),
        future: _get(path),
        builder: (context, snap) {
          if (snap.hasError) return Center(child: Text('Błąd: ${snap.error}'));
          final b = snap.data;
          if (b == null) {
            return const Center(child: CircularProgressIndicator());
          }
          return show(b);
        },
      );

  Widget _picture(Uint8List b) =>
      InteractiveViewer(maxScale: 5, child: Center(child: Image.memory(b)));

  @override
  Widget build(BuildContext context) {
    final f = widget.file;
    final pages = f.pages;
    final Widget body;
    if (pages != null) {
      body = Column(
        children: [
          Expanded(child: _bytes(f.path(_page), _picture)),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              IconButton(
                tooltip: 'Poprzednia strona',
                onPressed: _page > 1 ? () => setState(() => _page--) : null,
                icon: const Icon(Icons.chevron_left),
              ),
              Text('Strona $_page z $pages'),
              IconButton(
                tooltip: 'Następna strona',
                onPressed: _page < pages ? () => setState(() => _page++) : null,
                icon: const Icon(Icons.chevron_right),
              ),
            ],
          ),
        ],
      );
      // The next page, fetched after this one, before you turn to it.
      if (_page < pages) {
        _get(f.path(_page + 1)).ignore();
      }
    } else if (f.image) {
      body = _bytes(f.path(), _picture);
    } else if (f.text) {
      body = _bytes(
        f.path(),
        (b) => SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: SelectableText(utf8.decode(b, allowMalformed: true)),
        ),
      );
    } else {
      body = Center(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Text(
            siteApp
                ? 'Tego pliku ta strona nie pokaże: zapisz go ikoną u góry.'
                : 'Tego rodzaju pliku aplikacja nie pokaże. Jest na '
                      'komputerze, w folderze „${f.label}”.',
            textAlign: TextAlign.center,
          ),
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(
        title: Text(f.base),
        actions: [
          if (_saver.supported)
            IconButton(
              tooltip: 'Zapisz plik',
              onPressed: _save,
              icon: const Icon(Icons.download),
            ),
        ],
      ),
      body: body,
    );
  }
}
