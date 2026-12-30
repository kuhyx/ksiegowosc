import 'package:material_ui/material_ui.dart';

/// The one question before an invoice goes to KSeF. [live] is the real one,
/// with no way back; else a try on the test host. [what] names the invoice.
Future<bool?> confirmKsef(
  BuildContext context, {
  required bool live,
  required String what,
}) => showDialog<bool>(
  context: context,
  builder: (c) => AlertDialog(
    icon: Icon(
      live ? Icons.warning : Icons.science,
      color: live ? Theme.of(c).colorScheme.error : null,
    ),
    title: Text(live ? 'Nieodwracalne' : 'Próba'),
    content: Text(what, textAlign: TextAlign.center),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(c, false),
        child: const Text('Anuluj'),
      ),
      FilledButton(
        onPressed: () => Navigator.pop(c, true),
        child: Text(live ? 'Wyślij' : 'Próbuj'),
      ),
    ],
  ),
);
