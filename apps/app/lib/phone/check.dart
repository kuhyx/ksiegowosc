/// Checks a phone answer against the units that were sent with the question:
/// a cite of anything else is marked, and the small model's numbers must
/// stand in those units (docs/agent.md).
library;

// The pattern pieces stay raw, with a backslash in them or not.
// ignore_for_file: unnecessary_raw_strings

import 'package:ksiegowosc_app/legal/base.dart';
import 'package:ksiegowosc_app/phone/numbers.dart';

const unknownMark = '[niesprawdzone]';

const _acts =
    r'PIT|VAT|OP|KKS|SUS|UOZ|PP|RYCZ|RMF-mikrorachunek-2027|'
    r'RMF-mikrorachunek|RMF-odsetki|RMF-przelew|MP-odsetki';

/// One provision, whatever follows it.
final _provision = RegExp(
  r'(?:\bart(?:\.|ykuł\w*)|§)\s*(\d+[a-z]*)'
  r'(?:\s*(?:ust\.|§)\s*(\d+[a-z]*))?'
  r'(?:\s*pkt\.?\s*(\d+[a-z]*))?'
  r'(?:\s*lit\.\s*[a-z]\b)?',
  caseSensitive: false,
  unicode: true,
);
final _act = RegExp('^\\s+($_acts)(?![\\p{L}\\d-])', unicode: true);
final _range = RegExp(r'^\s*[-–—]\s*\d');
final _joint = RegExp(r'^\s*(?:,|;|\bi\b|\boraz\b)?\s*$');
final _journal = RegExp(
  r'Dz\.\s?U\.\s*(?:z\s*)?(\d{4})\s*(?:r\.\s*)?,?\s*poz\.\s*(\d+)',
);
final _signature = RegExp(r'\b\d{4}-[A-Z0-9-]+(?:\.\d+){3}(?:\.\d+)?\.[A-Z]+');
final _note = RegExp(r'docs/legal/[\w./-]+?\.md');
final _unit = RegExp(
  r'^(?:art\. |§ )(\d+[a-z]*)(?: (?:ust\.|§) (\d+[a-z]*))? '
  r'([\p{L}\d-]+)',
  unicode: true,
);

/// One cite found in an answer.
class Cite {
  const new(this.start, this.end, this.text, {required this.known});

  final int start;
  final int end;
  final String text;
  final bool known;
}

String _flat(String s) => s.replaceAll(RegExp(r'\s+'), ' ').toLowerCase();

/// Whether [at] stands inside a quotation copied from one of [units].
bool _quoted(String answer, int at, List<Unit> units) {
  for (final q in RegExp('[„"“]([^„"“”]{12,})[”"“]').allMatches(answer)) {
    if (at <= q.start || at >= q.end) continue;
    final words = _flat(q[1]!).trim();
    return units.any((u) => _flat(u.text).contains(words));
  }
  return false;
}

bool _holds(Unit u, String art, String? ust, String? pkt, String act) {
  final m = _unit.firstMatch(u.cite);
  if (u.kind != 'act' || m == null) return false;
  if (m[1]!.toLowerCase() != art || m[3] != act) return false;
  if (ust != null) {
    final own = m[2]?.toLowerCase();
    if (own != null && own != ust) return false;
    // A short article is kept whole: its text numbers its parts.
    if (own == null &&
        !RegExp('(^|\\s)(§\\s*|ust\\.\\s*)?$ust\\.\\s').hasMatch(u.text)) {
      return false;
    }
  }
  return pkt == null || RegExp('(^|\\s)$pkt\\)').hasMatch(u.text);
}

/// Every cite in [answer], each known or not among [units].
List<Cite> citesOf(String answer, List<Unit> units) {
  final found = <Cite>[];
  void add(int start, int end, bool known) => found.add(
    Cite(
      start,
      end,
      answer.substring(start, end),
      known: known || _quoted(answer, start, units),
    ),
  );

  final list = _provision.allMatches(answer).toList();
  String? act;
  var actEnd = 0;
  // From the last: "art. 86 § 1, art. 70 § 1 OP" gives both to OP.
  for (var i = list.length - 1; i >= 0; i--) {
    final m = list[i];
    final rest = answer.substring(m.end);
    final own = _act.firstMatch(rest);
    final next = i + 1 < list.length ? list[i + 1] : null;
    var end = m.end;
    if (own != null) {
      act = own[1];
      actEnd = end = m.end + own.end;
    } else if (next == null ||
        !_joint.hasMatch(answer.substring(m.end, next.start))) {
      act = null;
    }
    final art = m[1]!.toLowerCase();
    final section = m[0]!.startsWith('§');
    final of = act;
    final known =
        of != null &&
        actEnd > 0 &&
        !_range.hasMatch(rest) &&
        units.any(
          (u) =>
              (!section || u.cite.startsWith('§')) &&
              _holds(u, art, m[2]?.toLowerCase(), m[3]?.toLowerCase(), of),
        );
    add(m.start, end, known);
  }
  for (final m in _journal.allMatches(answer)) {
    final ref = 'Dz.U. ${m[1]} poz. ${m[2]}';
    add(m.start, m.end, units.any((u) => u.ref == ref || u.text.contains(ref)));
  }
  for (final m in _signature.allMatches(answer)) {
    add(m.start, m.end, units.any((u) => u.cite == m[0]));
  }
  for (final m in _note.allMatches(answer)) {
    add(m.start, m.end, units.any((u) => u.source == m[0]));
  }
  return found..sort((a, b) => a.start - b.start);
}

/// The answer to show, and the line under it.
({String text, String note}) checked(String answer, List<Unit> units) {
  if (units.isEmpty) {
    return (
      text: answer,
      note:
          'Telefon nie ma kopii przepisów albo nic w niej nie pasowało: '
          'odpowiedź nie została sprawdzona.',
    );
  }
  final cites = citesOf(answer, units);
  final unknown = [
    for (final c in cites)
      if (!c.known) c,
  ];
  var text = answer;
  for (final c in unknown.reversed) {
    text = text.replaceRange(c.end, c.end, ' $unknownMark');
  }
  final note = cites.isEmpty
      ? 'Odpowiedź nie powołuje żadnego przepisu: nie została sprawdzona.'
      : unknown.isEmpty
      ? 'Powołane przepisy są w bazie w telefonie. Czy odpowiedź dobrze je '
            'czyta, sprawdzi tylko Twoja lektura.'
      : 'Niesprawdzone (nie było tego wśród przepisów z telefonu): '
            '${{for (final c in unknown) c.text}.join('; ')}';
  return (text: text, note: note);
}

/// Whether the small model's [answer] may be shown: it cites, only what was
/// sent, and every amount, rate and term stands in [units].
bool trusted(String answer, List<Unit> units) {
  final cites = citesOf(answer, units);
  if (cites.isEmpty || cites.any((c) => !c.known)) return false;
  var rest = answer;
  for (final c in cites.reversed) {
    rest = rest.replaceRange(c.start, c.end, ' ');
  }
  for (final u in units) {
    rest = rest.replaceAll(u.citation, ' ').replaceAll(u.cite, ' ');
  }
  return numbersBacked(rest, [for (final u in units) u.text]);
}
