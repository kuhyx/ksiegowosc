/// The phone's copy of the legal library (docs/agent.md): the acts, the
/// rulings and our notes, searched when the PC cannot answer.
library;

import 'package:ksiegowosc_app/api.dart';

/// One cited unit.
class Unit {
  const new({
    required this.kind,
    required this.source,
    required this.cite,
    required this.text,
    this.ref = '',
    this.url = '',
    this.date = '',
  });

  factory fromRow(Map<String, Object?> r) => Unit(
    kind: '${r['kind']}',
    source: '${r['source']}',
    cite: '${r['cite']}',
    ref: '${r['ref'] ?? ''}',
    url: '${r['url'] ?? ''}',
    date: '${r['date'] ?? ''}',
    text: '${r['text']}',
  );

  /// act, note or ruling.
  final String kind;
  final String source;
  final String cite;

  /// The Dz.U. place, or a ruling's date.
  final String ref;
  final String url;
  final String date;
  final String text;

  /// How to cite it, as the PC's search prints it.
  String get citation => switch (kind) {
    'act' => '$cite ($ref, tekst jednolity z $date)',
    'ruling' => '$cite ($ref) $url',
    _ => '$cite (sprawdzone $date)',
  };
}

/// Where the phone keeps the copy.
abstract interface class LegalBase {
  /// Fetches the server's copy when it is newer: on Wi-Fi only, and at most
  /// once a day while one is kept.
  Future<void> sync(Api api, {Future<bool> Function()? unmetered});

  /// The units for [question], those it names first; empty with no copy.
  Future<List<Unit>> units(String question, {int k = 14});
}
