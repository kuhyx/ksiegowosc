/// The amounts, rates and terms in a Polish text, in digits or in words.
library;

// Every stem is raw, so that adding a backslash cannot change one.
// ignore_for_file: unnecessary_raw_strings, use_raw_strings

/// Stems of number words, the longer first; a whole word must start so.
const _words = <String, String>{
  r'jedena[sś]\p{L}*': '11',
  r'dw[au]na[sś]\p{L}*': '12',
  r'trzyna[sś]\p{L}*': '13',
  r'czterna[sś]\p{L}*': '14',
  r'piętna[sś]\p{L}*': '15',
  r'szesna[sś]\p{L}*': '16',
  r'siedemna[sś]\p{L}*': '17',
  r'osiemna[sś]\p{L}*': '18',
  r'dziewiętna[sś]\p{L}*': '19',
  r'dwadzie[sś]\p{L}*|dwudziest\p{L}*': '20',
  r'trzydzie[sś]\p{L}*': '30',
  r'czterdzie[sś]\p{L}*': '40',
  r'pięćdziesi\p{L}*': '50',
  r'sześćdziesi\p{L}*': '60',
  r'siedemdziesi\p{L}*': '70',
  r'osiemdziesi\p{L}*': '80',
  r'dziewięćdziesi\p{L}*': '90',
  r'czterysta|czterystu': '400',
  r'sześćset|sześciuset': '600',
  r'siedemset|siedmiuset': '700',
  r'osiemset|ośmiuset': '800',
  r'dziewięćset|dziewięciuset': '900',
  r'dwieście|dwustu': '200',
  r'trzysta|trzystu': '300',
  r'pięćset|pięciuset': '500',
  r'jeden|jedn(?:a|o|ego|ej|ym|ą)|pierwsz\p{L}*': '1',
  r'dwa|dwie|dwóch|dwu|dwoma|dwom|drugi\p{L}*|drugiego': '2',
  r'trzy|trzech|trzem|trzema|trzeci\p{L}*': '3',
  r'cztery|czterech|czterema|czwart\p{L}*': '4',
  r'pięć|pięciu|piąt(?:y|ego|ej|ym|a)': '5',
  r'sześć|sześciu|szóst\p{L}*': '6',
  r'siedem|siedmiu|siódm\p{L}*': '7',
  r'osiem|ośmiu|ósm\p{L}*': '8',
  r'dziewięć|dziewięciu|dziewiąt\p{L}*': '9',
  r'dziesięć|dziesięciu|dziesiąt\p{L}*': '10',
  r'sto|stu': '100',
  r'tysiąc\p{L}*|tysięc\p{L}*|tys': '1000',
  r'milion\p{L}*|mln': '1000000',
  r'pół|połow\p{L}*': 'half',
  r'tydzień|tygodn\p{L}*': 'week',
  r'kwartał\p{L}*': 'quarter',
  r'stycz(?:eń|ni\p{L}*)': 'm1',
  r'lut(?:y|ego|ym)': 'm2',
  r'mar(?:zec|ca|cu)': 'm3',
  r'kwie(?:cień|tni\p{L}*)': 'm4',
  r'maj(?:a|u)?': 'm5',
  r'czerw(?:iec|ca|cu)': 'm6',
  r'lip(?:iec|ca|cu)': 'm7',
  r'sierp(?:ień|ni\p{L}*)': 'm8',
  r'wrze(?:sień|śni\p{L}*)': 'm9',
  r'październik\p{L}*': 'm10',
  r'listopad\p{L}*': 'm11',
  r'grud(?:zień|ni\p{L}*)': 'm12',
};

final _token = RegExp(
  '(?<![\\p{L}\\d])(?:(\\d{1,3}(?:[ \u00a0.]\\d{3})+(?!\\d)|\\d+)'
  '(,\\d+)?|(${_words.keys.map((k) => '(?:$k)').join('|')})'
  '(?![\\p{L}]))',
  unicode: true,
);

const _units = <String, String>{
  r'%|procent|proc\.': '%',
  r'zł|PLN|złot': 'zł',
  r'grosz': 'gr',
  r'euro|EUR|€': 'eur',
  r'dni|dzień|dnia|dniu': 'd',
  r'miesi': 'mc',
  r'lat|rok': 'y',
};

/// What may stand between a number and its unit or month: "25. dnia",
/// "7-go", "14-dniowy".
const _tail = '(?:-(?:go|ego|ej|ym|tym))?\\.?[ \u00a0-]*';

String _kind(String after) {
  for (final e in _units.entries) {
    if (RegExp('^$_tail(?:${e.key})', caseSensitive: false).hasMatch(after)) {
      return e.value;
    }
  }
  return '';
}

String _value(String word) => _words.entries
    .firstWhere((e) => RegExp('^(?:${e.key})\$', unicode: true).hasMatch(word))
    .value;

final _gap = RegExp('^$_tail\$');

String _of(RegExpMatch m) => m[1] != null
    ? '${int.parse(m[1]!.replaceAll(RegExp(r'\D'), ''))}${m[2] ?? ''}'
    : _value(m[3]!);

/// [value] thousand or million times over.
String _times(String value, String by) {
  final n = double.tryParse(value.replaceAll(',', '.'));
  if (n == null) return value;
  final all = (n * int.parse(by)).toStringAsFixed(2);
  return all.replaceAll(RegExp(r'\.00$'), '').replaceAll('.', ',');
}

/// Each number of [text] with what it counts ('' when nothing says). A day
/// with its month is one 'date'; "tys." and "mln" belong to their amount.
List<(String, String)> numbersIn(String text) {
  final t = text.toLowerCase();
  final all = _token.allMatches(t).toList();
  final found = <(String, String)>[];
  for (var i = 0; i < all.length; i++) {
    var value = _of(all[i]);
    var end = all[i].end;
    var date = false;
    while (i + 1 < all.length) {
      final next = _of(all[i + 1]);
      if (!_gap.hasMatch(t.substring(end, all[i + 1].start))) break;
      if (next == '1000' || next == '1000000') {
        value = _times(value, next);
      } else if (next.startsWith('m') && !value.startsWith('m')) {
        value = '$value $next';
        date = true;
      } else {
        break;
      }
      end = all[++i].end;
    }
    found.add((value, date ? 'date' : _kind(t.substring(end))));
  }
  return found;
}

/// The numbering of articles, their parts and points: no amount or term.
final _numbering = RegExp(
  r'(?:(?<!\p{L})(?:art|ust|pkt|poz|lit)\.?|§)\s*\d+[a-z]*'
  r'(?:\s*(?:,|[-–]|\bi\b|\boraz\b|\blub\b)\s*\d{1,3}[a-z]?'
  r'(?![\p{L}\d]|[ \u00a0]?\d|\.?\s*(?:%|zł|dni|lat|mies|tys|mln)))*'
  r'|(?<![\p{L}\d])\d{1,3}[a-z]?\)'
  r'|(?:^|(?<=[.:;]\s))[ \t]*\d{1,2}[a-z]?\.(?=\s+\p{Lu})',
  multiLine: true,
  unicode: true,
);

/// Whether [n] of an answer is what [known] of a source says.
bool _same((String, String) n, (String, String) known) {
  // A month alone also stands in a date of that month.
  if (n.$1.startsWith('m')) {
    return known.$1 == n.$1 || known.$1.endsWith(' ${n.$1}');
  }
  return known.$1 == n.$1 && (n.$2.isEmpty || known.$2 == n.$2);
}

/// Whether every number of [answer] stands in one of [sources], counting the
/// same thing. Numbers of a list's points ("1. ...") do not count.
bool numbersBacked(String answer, List<String> sources) {
  final known = [
    for (final s in sources) ...numbersIn(s.replaceAll(_numbering, ' ')),
  ];
  final body = answer.replaceAll(
    RegExp(r'^\s*\d{1,2}[.)](?=\s)', multiLine: true),
    '',
  );
  return numbersIn(body).every((n) => known.any((k) => _same(n, k)));
}
