/// The words of a search, as the PC makes them (tools/legal-rag/src/db.ts):
/// test/legal_test.dart holds both to tools/legal-rag/search-cases.json.
library;

const _stop = {
  'a', 'albo', 'ale', 'and', 'are', 'as', 'at', 'be', 'by', 'czy', 'dla', 'do',
  'for', 'from', 'i', 'in', 'is', 'it', 'jak', 'jest', 'jaki', 'jaka', 'jakie',
  'kiedy', 'ktory', 'ktora', 'ktore', 'lub', 'mam', 'mi', 'mnie', 'moge',
  'moj', 'my', 'na', 'nie', 'o', 'od', 'of', 'on', 'or', 'po', 'przez', 'sie',
  'sa', 'ta', 'tak', 'te', 'the', 'to', 'w', 'we', 'what', 'when', 'z', 'za',
  'ze', //
};

const _marked = 'ąćęńóśźżäöüéèáàâçëêíîïôúùûýčšžřěůőűñãõ';
const _plain = 'acenoszzaoueeaaaceeiiiouuuycszreuounao';

/// Lower case without marks; ł stays, as SQLite's index keeps it.
String fold(String s) => s.toLowerCase().replaceAllMapped(RegExp('.'), (m) {
  final at = _marked.indexOf(m[0]!);
  return at < 0 ? m[0]! : _plain[at];
});

/// "Czy mogę odliczyć internet?" -> "mog"* OR "odlicz"* OR "intern"*.
String ftsQuery(String q, [String op = 'OR']) {
  final terms = <String>{
    for (final m in RegExp(r'[\p{L}\d]+', unicode: true).allMatches(fold(q)))
      if (!_stop.contains(m[0]) &&
          (m[0]!.length > 1 || RegExp(r'\d').hasMatch(m[0]!)))
        _stem(m[0]!),
  };
  return terms.map((t) => '"$t"*').join(' $op ');
}

String _stem(String w) => RegExp(r'\d').hasMatch(w) || w.length <= 4
    ? w
    : w.substring(0, (w.length - 2).clamp(4, 6));

/// A unit asked for by name: "art. 22p PIT", "§ 2 RMF-odsetki".
({String art, String? ust, String act})? citeQuery(String q) {
  final m = RegExp(
    r'^(?:art\.?\s*(\d+[a-z]*)|§\s*(\d+[a-z]*))'
    r'(?:\s+(?:ust\.?\s*(\d+[a-z]*)|§\s*(\d+[a-z]*)))?\s+([\p{L}-]+)$',
    unicode: true,
    caseSensitive: false,
  ).firstMatch(q.trim());
  if (m == null) return null;
  final par = m[4]?.toLowerCase();
  return (
    art: m[1]?.toLowerCase() ?? '§ ${m[2]}',
    ust: m[3]?.toLowerCase() ?? (par == null ? null : '§ $par'),
    act: m[5]!.toUpperCase(),
  );
}
