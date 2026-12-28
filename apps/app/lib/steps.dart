/// A list of steps from the server (GET /api/year-end, /api/bank-switch,
/// /api/leave-provider):
/// each done, still to do or just to know, with its day, what to open or
/// copy, and the one thing the app can do for you (a POST, maybe with one
/// line you type).
library;

import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/esign.dart';
import 'package:ksiegowosc_app/guide.dart';
import 'package:ksiegowosc_app/mail.dart';
import 'package:ksiegowosc_app/screens.dart';

enum StepMark { done, todo, info }

class StepAction {
  const new(
    this.label,
    this.path, {
    this.input,
    this.hint,
    this.mail,
    this.esign,
    this.browse,
  });

  final String label;

  /// POSTed; with [input] the app first asks for one line, sent as value.
  final String path;
  final String? input;
  final String? hint;

  /// An e-mail the phone opens ready to send; then [path] is POSTed.
  final StepMail? mail;

  /// A qualified signature in mObywatel; the signed PDF goes to [path].
  final StepEsign? esign;

  /// A site to open in the app: each file you download there goes to
  /// Dokumenty firmy (its name starting with prefix), then [path] is POSTed.
  final ({String url, String prefix})? browse;
}

class FirmStep {
  const new({
    required this.title,
    required this.state,
    required this.lines,
    this.due,
    this.from,
    this.when,
    this.minutes,
    this.links = const [],
    this.copies = const [],
    this.action,
    this.guide,
    this.open,
    this.transfer,
    this.file,
  });

  factory fromJson(Map<String, Object?> j) {
    final a = j['action'] as Map<String, Object?>?;
    final input = a?['input'] as Map<String, Object?>?;
    final mail = a?['mail'] as Map<String, Object?>?;
    final esign = a?['esign'] as Map<String, Object?>?;
    final browse = a?['browse'] as Map<String, Object?>?;
    final open = j['open'] as Map<String, Object?>?;
    final transfer = j['transfer'] as Map<String, Object?>?;
    final file = j['file'] as Map<String, Object?>?;
    List<({String label, String value})> pairs(String key, String v) => [
      for (final x in (j[key] as List<Object?>?) ?? <Object?>[])
        if (x case final Map<String, Object?> m)
          (label: '${m['label']}', value: '${m[v]}'),
    ];
    return FirmStep(
      title: '${j['title']}',
      state: StepMark.values.firstWhere(
        (s) => s.name == j['state'],
        orElse: () => StepMark.info,
      ),
      due: j['due'] as String?,
      from: j['from'] as String?,
      when: j['when'] as String?,
      minutes: j['minutes'] as int?,
      lines: [for (final l in (j['lines'] as List<Object?>?) ?? []) '$l'],
      links: [
        for (final l in pairs('links', 'url')) (label: l.label, url: l.value),
      ],
      copies: pairs('copies', 'value'),
      action: a == null
          ? null
          : StepAction(
              '${a['label']}',
              '${a['path']}',
              input: input?['label'] as String?,
              hint: input?['hint'] as String?,
              mail: mail == null ? null : StepMail.fromJson(mail),
              esign: esign == null ? null : StepEsign.fromJson(esign),
              browse: browse == null
                  ? null
                  : (url: '${browse['url']}', prefix: '${browse['prefix']}'),
            ),
      guide: Guide.fromJson(j['guide']),
      open: open == null
          ? null
          : (
              label: '${open['label']}',
              path: '${open['path']}',
              title: '${open['title']}',
            ),
      transfer: transfer == null ? null : Transfer.fromJson(transfer),
      file: file == null
          ? null
          : (
              label: '${file['label']}',
              folder: '${file['folder']}',
              file: '${file['file']}',
            ),
    );
  }

  final String title;
  final StepMark state;

  /// yyyy-mm-dd, the day it must be done by.
  final String? due;

  /// yyyy-mm-dd, the first day it can be done (none: now).
  final String? from;

  /// Kontrola's timeline (GET /api/plan): its days ("teraz", "do 5.01",
  /// "15.02–30.04"); none: a step of "Odejście od biura".
  final String? when;

  /// How long it takes, worst case; none: the server does not say.
  final int? minutes;
  final List<String> lines;
  final List<({String label, String url})> links;
  final List<({String label, String value})> copies;
  final StepAction? action;

  /// "Krok po kroku", page by page (lib/ui/guide_screen.dart).
  final Guide? guide;

  /// A key to another screen: the steps at path under title, or the PIT-36
  /// preview (path /api/pit36).
  final ({String label, String path, String title})? open;

  /// The transfer to make, with its copy keys and QR code (TransferCard).
  final Transfer? transfer;

  /// A key that saves this file of Dokumenty firmy where you can pick it.
  final ({String label, String folder, String file})? file;
}

class Steps {
  const new({
    required this.title,
    required this.intro,
    required this.steps,
    this.warnings = const [],
    this.source = '',
  });

  factory fromJson(Map<String, Object?> j) => Steps(
    title: '${j['title']}',
    intro: '${j['intro'] ?? ''}',
    steps: [
      for (final s in (j['steps'] as List<Object?>?) ?? [])
        FirmStep.fromJson(s! as Map<String, Object?>),
    ],
    warnings: [for (final w in (j['warnings'] as List<Object?>?) ?? []) '$w'],
    source: '${j['source'] ?? ''}',
  );

  final String title;
  final String intro;
  final List<FirmStep> steps;
  final List<String> warnings;
  final String source;

  /// The first step still to do (the screen opens it).
  int get next => steps.indexWhere((s) => s.state == StepMark.todo);
}

extension StepsApi on Api {
  Future<Steps> steps(String path) async => Steps.fromJson(await json(path));

  /// Does [a] (with the line you typed, or the signed PDF, as
  /// base64); gives what the server says.
  Future<String> stepAction(StepAction a, [String? value]) async {
    final j = await json(
      a.path,
      body: a.esign != null ? {'pdf': ?value} : {'value': ?value},
    );
    return '${j['said'] ?? 'Gotowe.'}';
  }
}
