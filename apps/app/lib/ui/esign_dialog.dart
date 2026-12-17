import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/esign.dart';
import 'package:material_ui/material_ui.dart';

const _free = 'podpis kwalifikowany, za darmo 5 w miesiącu';
const _p1 =
    '1. „Otwórz mObywatel”: aplikacja zapisze PLIK w Pobranych '
    'i otworzy mObywatel.';
const _p2 =
    '2. W mObywatelu: Usługi > Podpisz dokument > Wybierz plik > '
    'Pobrane > PLIK. Podpisz ($_free) i zapisz podpisany plik.';
const _p3 =
    '3. Wróć tutaj: „Wyślij podpisany PDF” i wybierz ten plik. Aplikacja '
    'od razu wyśle go księgowej z Twojego Gmaila i powie, czy poszedł.';
const _w1 =
    '1. „Otwórz podpis zaufany”: na moj.gov.pl dodaj PLIK '
    '(Dokumenty firmy) i podpisz profilem zaufanym.';
const _w2 =
    '2. Pobierz podpisany PDF do Pobranych i wróć tutaj: „Sprawdź” '
    'go znajdzie i od razu wyśle księgowej z Twojego Gmaila.';

/// What you chose in [showEsign].
enum EsignChoice { open, send, check }

/// The steps of a qualified signature in mObywatel (esign.dart): open it,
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
    final n = e.name;
    final lines = phone ? const [_p1, _p2, _p3] : const [_w1, _w2];
    return AlertDialog(
      title: Text(phone ? 'Podpisz w mObywatelu' : 'Podpisz profilem zaufanym'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final l in lines)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.xs),
                child: Text(l.replaceAll('PLIK', n)),
              ),
          ],
        ),
      ),
      actions: [
        OutlinedButton(
          onPressed: () => pick(EsignChoice.open),
          child: Text(phone ? 'Otwórz mObywatel' : 'Otwórz podpis zaufany'),
        ),
        FilledButton(
          onPressed: () => pick(phone ? EsignChoice.send : EsignChoice.check),
          child: Text(phone ? 'Wyślij podpisany PDF' : 'Sprawdź'),
        ),
      ],
    );
  },
);
