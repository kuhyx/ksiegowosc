/// A file you sign with podpis osobisty in mObywatel (steps.dart,
/// StepAction.esign): the phone saves it to Downloads and opens mObywatel
/// (Opener.kt "esign"); its Podpis osobisty picks it there and saves
/// the signed copy, which the app sends back. On the PC's web page, podpis
/// zaufany on moj.gov.pl opens instead.
library;

import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

class StepEsign {
  const new({
    required this.folder,
    required this.file,
    required this.name,
    required this.open,
    required this.web,
  });

  /// The server's { folder, file, open, web }.
  factory fromJson(Map<String, Object?> j) => StepEsign(
    folder: '${j['folder']}',
    file:
        '/api/files/${Uri.encodeComponent('${j['folder']}')}'
        '/${Uri.encodeComponent('${j['file']}')}',
    name: '${j['file']}',
    open: '${j['open']}',
    web: '${j['web']}',
  );

  /// The PC's folder the file is in; `/api/files/<folder>/<file>`, and the
  /// file's own [name].
  final String folder;
  final String file;
  final String name;

  /// mObywatel's link (mobywatel://: its first screen).
  final String open;

  /// Podpis zaufany for the PC.
  final String web;
}

/// Saves [file] as [e]'s name in Downloads and opens mObywatel; false when it
/// could not.
typedef Esigner = Future<bool> Function(StepEsign e, Uint8List file);

const _channel = MethodChannel('ksiegowosc/open');

Future<bool> openEsign(StepEsign e, Uint8List file) async {
  try {
    return await _channel.invokeMethod<bool>('esign', {
          'name': e.name,
          'bytes': file,
          'open': e.open,
        }) ??
        false;
  } on MissingPluginException {
    return await launchUrl(Uri.parse(e.web)); // the PC's web page
  } on PlatformException {
    return false;
  }
}
