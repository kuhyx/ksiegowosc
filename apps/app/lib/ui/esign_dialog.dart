import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/esign.dart';
import 'package:ksiegowosc_app/official.dart';
import 'package:ksiegowosc_app/ui/official_screen.dart';
import 'package:material_ui/material_ui.dart';

/// The steps of a signature in mObywatel: the app saves the file to
/// Downloads; there pick Usługi, Podpis osobisty, that file, sign and save;
/// back here send the signed one (mObywatel adds _podpisany to its name), and
/// the app mails it to the office from your Gmail.
List<List<How>> _inApp(String file) => [
  [(Icons.download, file), (Icons.folder, 'Pobrane')],
  [(Icons.apps, 'Usługi'), (Icons.draw, 'Osobisty')],
  [
    (Icons.send, file.replaceFirst('.pdf', '_podpisany.pdf')),
    (Icons.mail, 'Biuro'),
  ],
];

/// The same with podpis zaufany, on the PC.
List<List<How>> _onWeb(String file) => [
  [(Icons.upload_file, file), (Icons.public, 'moj.gov.pl')],
  [(Icons.download, 'Pobrane'), (Icons.send, 'Biuro'), (Icons.mail, 'Gmail')],
];

/// What you chose in [showEsign].
enum EsignChoice { open, send, check }

/// The steps of podpis osobisty in mObywatel (esign.dart): open it,
/// sign, send the signed PDF back. The one way to sign the spis. With no file
/// chooser (the PC's web page), podpis zaufany instead,
/// and the list looks for the signed file in Downloads.
Future<EsignChoice?> showEsign(
  BuildContext context,
  StepEsign e, {
  required bool phone,
}) => showDialog<EsignChoice>(
  context: context,
  builder: (context) {
    void pick(EsignChoice c) => Navigator.of(context).pop(c);
    final lines = phone ? _inApp(e.name) : _onWeb(e.name);
    return AlertDialog(
      title: const Text('Podpisz'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final (i, line) in lines.indexed)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${i + 1}. '),
                    Expanded(child: HowChips(line)),
                  ],
                ),
              ),
          ],
        ),
      ),
      actions: [
        OutlinedButton.icon(
          icon: const Icon(Icons.open_in_new),
          onPressed: () => pick(EsignChoice.open),
          label: Text(phone ? 'mObywatel' : 'Zaufany'),
        ),
        FilledButton.icon(
          icon: const Icon(Icons.send),
          onPressed: () => pick(phone ? EsignChoice.send : EsignChoice.check),
          label: Text(phone ? 'Wyślij' : 'Sprawdź'),
        ),
      ],
    );
  },
);
