/// Your one-person firm as the books know it (GET /api/firm): ready-made
/// lines in sections, each with what to copy; the PESEL marked secret.
library;

/// One line: a label, its value, what the copy button copies (none: no
/// button) and whether it stays hidden till you tap it.
class FirmRow {
  const new(this.label, this.value, {this.copy, this.secret = false});

  factory fromJson(Map<String, Object?> j) => FirmRow(
    '${j['label']}',
    '${j['value']}',
    copy: j['copy'] as String?,
    secret: j['secret'] == true,
  );

  final String label;
  final String value;
  final String? copy;
  final bool secret;
}

class FirmSection {
  const new(this.title, this.rows);

  factory fromJson(Map<String, Object?> j) => FirmSection('${j['title']}', [
    for (final r in j['rows']! as List<Object?>)
      FirmRow.fromJson(r! as Map<String, Object?>),
  ]);

  final String title;
  final List<FirmRow> rows;
}

class Firm {
  const new({
    required this.sections,
    required this.warnings,
    required this.source,
  });

  factory fromJson(Map<String, Object?> j) => Firm(
    sections: [
      for (final s in j['sections']! as List<Object?>)
        FirmSection.fromJson(s! as Map<String, Object?>),
    ],
    warnings: [for (final w in (j['warnings'] as List<Object?>?) ?? []) '$w'],
    source: '${j['source'] ?? ''}',
  );

  final List<FirmSection> sections;
  final List<String> warnings;

  /// Where the lines come from (the provider's copy and tax.json).
  final String source;
}
