/// A step-by-step guide on a step (steps.dart, the server's steps.ts Guide):
/// pages, each with a photo of a public page (`GET /api/guides/<shot>`) or a
/// schematic picture of a screen behind a login, what to read, copy and open.
library;

enum MockKind {
  title,
  text,
  field,
  choice,
  check,
  button,
  section,
  toggle,
  add,
  card,
  avatar,
  tile,
  row,
  tab,
}

/// One part of a schematic screen; [mark] is the one you tap.
class MockPart {
  const new(
    this.kind,
    this.label, {
    this.value,
    this.on = false,
    this.mark = false,
    this.help = false,
    this.focus = false,
    this.max,
  });

  factory fromJson(Map<String, Object?> j) => MockPart(
    MockKind.values.firstWhere(
      (k) => k.name == j['kind'],
      orElse: () => MockKind.text,
    ),
    '${j['label']}',
    value: j['value'] as String?,
    on: j['on'] == true,
    mark: j['mark'] == true,
    help: j['help'] == true,
    focus: j['focus'] == true,
    max: (j['max'] as num?)?.toInt(),
  );

  final MockKind kind;
  final String label;
  final String? value;
  final bool on;
  final bool mark;

  /// A round "?" beside it (mBank's help on the field).
  final bool help;

  /// The field you are typing in: a blue frame and a blue label.
  final bool focus;

  /// The most letters the field takes; the count shows under it.
  final int? max;
}

class GuidePage {
  const new({
    required this.title,
    required this.lines,
    this.shot,
    this.screen,
    this.parts = const [],
    this.look,
    this.progress,
    this.copies = const [],
    this.links = const [],
  });

  factory fromJson(Map<String, Object?> j) {
    final mock = j['mock'] as Map<String, Object?>?;
    List<({String label, String value})> pairs(String key, String v) => [
      for (final x in (j[key] as List<Object?>?) ?? <Object?>[])
        if (x case final Map<String, Object?> m)
          (label: '${m['label']}', value: '${m[v]}'),
    ];
    return GuidePage(
      title: '${j['title']}',
      lines: [for (final l in (j['lines'] as List<Object?>?) ?? []) '$l'],
      shot: j['shot'] as String?,
      screen: mock?['screen'] as String?,
      parts: [
        for (final p in (mock?['parts'] as List<Object?>?) ?? [])
          if (p case final Map<String, Object?> m) MockPart.fromJson(m),
      ],
      look: mock?['look'] as String?,
      progress: (mock?['progress'] as num?)?.toInt(),
      copies: pairs('copies', 'value'),
      links: [
        for (final l in pairs('links', 'url')) (label: l.label, url: l.value),
      ],
    );
  }

  final String title;
  final List<String> lines;

  /// The photo's name: `GET /api/guides/<shot>`.
  final String? shot;

  /// The schematic screen's title and parts, when there is no photo.
  final String? screen;
  final List<MockPart> parts;

  /// Whose look the drawn screen copies: "mbank" (the account form) or
  /// "provider" (the provider's phone app); none: a plain card.
  final String? look;

  /// How far the mBank form is, in per cent, as its bar shows.
  final int? progress;
  final List<({String label, String value})> copies;
  final List<({String label, String url})> links;
}

class Guide {
  const new(this.label, this.pages);

  static Guide? fromJson(Object? j) => j is Map<String, Object?>
      ? Guide('${j['label']}', [
          for (final p in (j['pages'] as List<Object?>?) ?? [])
            if (p case final Map<String, Object?> m) GuidePage.fromJson(m),
        ])
      : null;

  final String label;
  final List<GuidePage> pages;
}
