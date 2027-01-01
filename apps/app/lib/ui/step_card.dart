import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/esign.dart';
import 'package:ksiegowosc_app/guide.dart';
import 'package:ksiegowosc_app/mail.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:ksiegowosc_app/steps.dart';
import 'package:ksiegowosc_app/taxes.dart';
import 'package:material_ui/material_ui.dart';

/// One step of a list (steps_screen.dart): its mark (or, in Kontrola's
/// calendar, its days), its title and, on a tap, its lines and keys.
class StepCard extends StatelessWidget {
  const new({
    super.key,
    required this.n,
    required this.step,
    required this.open,
    required this.busy,
    required this.onLink,
    required this.onGuide,
    required this.onCopy,
    required this.onAction,
    required this.onOpen,
    required this.onFile,
    required this.onPdf,
    required this.onSigned,
    required this.phone,
    required this.pay,
    this.compact = false,
  });

  final int n;
  final FirmStep step;
  final bool open;
  final bool compact;
  final bool busy;
  final void Function(({String label, String url})) onLink;
  final void Function(Guide) onGuide;
  final void Function(String label, String value) onCopy;
  final void Function(StepAction) onAction;
  final void Function(({String label, String path, String title})) onOpen;
  final void Function(({String label, String folder, String file})) onFile;

  /// Shows the file to sign, page by page.
  final void Function(StepEsign) onPdf;

  /// Once you signed: sends the signed file ([phone]), or looks for it in the
  /// PC's Downloads.
  final void Function(StepAction) onSigned;
  final bool phone;

  /// Draws the step's transfer (pay_screen.dart TransferCard).
  final Widget Function(Transfer) pay;

  Widget _mark(BuildContext context) {
    final c = Theme.of(context).colorScheme;
    return switch (step.state) {
      StepMark.done => Icon(
        Icons.check_circle,
        color: context.statusColors.success,
      ),
      StepMark.info => Icon(Icons.info_outline, color: c.secondary),
      StepMark.todo => CircleAvatar(
        radius: 13,
        backgroundColor: c.primary,
        foregroundColor: c.onPrimary,
        child: Text('$n'),
      ),
    };
  }

  @override
  Widget build(BuildContext context) {
    final a = step.action;
    final due = step.due;
    final when = step.when;
    return AppCard(
      margin: compact
          ? const EdgeInsets.symmetric(vertical: 1)
          : const EdgeInsets.all(AppSpacing.xs),
      padding: EdgeInsets.zero,
      child: ExpansionTile(
        initiallyExpanded: open,
        leading: when == null
            ? _mark(context)
            : SizedBox(
                width: 84,
                child: Text(
                  when,
                  style: Theme.of(context).textTheme.labelLarge,
                ),
              ),
        title: compact
            ? Text(step.title, maxLines: 1, overflow: TextOverflow.ellipsis)
            : Text(step.title),
        subtitle: compact || due == null || step.state == StepMark.done
            ? null
            : Text('do ${plDate(due)}'),
        expandedCrossAxisAlignment: CrossAxisAlignment.start,
        childrenPadding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          0,
          AppSpacing.md,
          AppSpacing.sm,
        ),
        children: [
          for (final l in step.lines)
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.xs),
              child: SelectionArea(child: Text(l)),
            ),
          if (step.transfer case final t?) pay(t),
          if (a?.mail case final m?) MailPreview(m),
          Wrap(
            spacing: AppSpacing.xs,
            runSpacing: AppSpacing.xs,
            children: [
              if (step.file case final f?)
                FilledButton.icon(
                  onPressed: () => onFile(f),
                  icon: const Icon(Icons.download),
                  label: Text(f.label),
                ),
              if (a?.esign case final e?)
                OutlinedButton.icon(
                  onPressed: () => onPdf(e),
                  icon: const Icon(Icons.picture_as_pdf),
                  label: const Text('PDF'),
                ),
              if (step.guide case final g?)
                OutlinedButton.icon(
                  onPressed: () => onGuide(g),
                  icon: const Icon(Icons.menu_book),
                  label: Text(g.label),
                ),
              if (step.open case final o?)
                OutlinedButton.icon(
                  onPressed: () => onOpen(o),
                  icon: const Icon(Icons.arrow_forward),
                  label: Text(o.label),
                ),
              for (final l in step.links)
                OutlinedButton.icon(
                  onPressed: () => onLink(l),
                  icon: const Icon(Icons.open_in_new),
                  label: Text(l.label),
                ),
              for (final c in step.copies)
                OutlinedButton.icon(
                  onPressed: () => onCopy(c.label, c.value),
                  icon: const Icon(Icons.copy),
                  label: Text(c.label),
                ),
              if (a != null)
                FilledButton(
                  onPressed: busy ? null : () => onAction(a),
                  child: Text(a.label),
                ),
              if (a != null && a.esign != null)
                FilledButton.icon(
                  onPressed: busy ? null : () => onSigned(a),
                  icon: const Icon(Icons.send),
                  label: Text(phone ? 'Wyślij' : 'Sprawdź'),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// The e-mail a step's key opens, word for word: to whom, the subject, the
/// file it carries and the text, so you read what you send before you tap.
class MailPreview extends StatelessWidget {
  const new(this.mail, {super.key});

  final StepMail mail;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final head = t.textTheme.bodySmall;
    return AppCard(
      margin: const EdgeInsets.only(bottom: AppSpacing.sm),
      padding: const EdgeInsets.all(AppSpacing.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SelectionArea(child: Text('Do: ${mail.to}', style: head)),
          SelectionArea(child: Text('Temat: ${mail.subject}', style: head)),
          if (mail.name case final n?)
            SelectionArea(child: Text('Załącznik: $n', style: head)),
          const Divider(),
          SelectionArea(child: Text(mail.text)),
        ],
      ),
    );
  }
}
