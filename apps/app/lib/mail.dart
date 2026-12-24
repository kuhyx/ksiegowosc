/// The e-mail a step opens ready to send (steps.dart, StepAction.mail): on
/// the phone, its own mail app with the PDF attached (Opener.kt "mail"); you
/// only tap Send. On the PC's web page, a mailto: link, with no file.
library;

import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

class StepMail {
  const new({
    required this.to,
    required this.subject,
    required this.text,
    this.attach,
    this.name,
  });

  /// The server's { to, subject, text, attach: { folder, file } }.
  factory fromJson(Map<String, Object?> j) {
    final a = j['attach'] as Map<String, Object?>?;
    return StepMail(
      to: '${j['to']}',
      subject: '${j['subject']}',
      text: '${j['text']}',
      attach: a == null
          ? null
          : '/api/files/${Uri.encodeComponent('${a['folder']}')}'
                '/${Uri.encodeComponent('${a['file']}')}',
      name: a?['file'] as String?,
    );
  }

  final String to;
  final String subject;
  final String text;

  /// `/api/files/<folder>/<file>`: the file to attach, and its [name].
  final String? attach;
  final String? name;

  /// The same e-mail as a link (spaces as %20, not +).
  Uri get mailto => Uri.parse(
    'mailto:${Uri.encodeComponent(to).replaceAll('%40', '@')}'
    '?subject=${Uri.encodeComponent(subject)}'
    '&body=${Uri.encodeComponent(text)}',
  );
}

/// Opens [m] with [file] attached; false when nothing could open it.
typedef Mailer = Future<bool> Function(StepMail m, Uint8List? file);

const _channel = MethodChannel('ksiegowosc/open');

Future<bool> openMail(StepMail m, Uint8List? file) async {
  try {
    return await _channel.invokeMethod<bool>('mail', {
          'to': m.to,
          'subject': m.subject,
          'text': m.text,
          'name': m.name,
          'bytes': file,
        }) ??
        false;
  } on MissingPluginException {
    return await launchUrl(m.mailto); // the PC's web page: no channel
  } on PlatformException {
    return false;
  }
}
