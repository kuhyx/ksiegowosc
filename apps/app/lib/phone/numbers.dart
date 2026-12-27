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
  r'tysiąc\p{L}*|tys': '1000',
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

String _kind(String after) {
  for (final e in _units.entries) {
    if (RegExp(
      '^[ \u00a0]*(?:${e.key})',
      caseSensitive: false,
    ).hasMatch(after)) {
      return e.value;
    }
  }
  return '';
}

String _value(String word) => _words.entries
    .firstWhere((e) => RegExp('^(?:${e.key})\$', unicode: true).hasMatch(word))
    .value;

/// Each number of [text] with what it counts ('' when nothing says).
List<(String, String)> numbersIn(String text) {
  final t = text.toLowerCase();
  return [
    for (final m in _token.allMatches(t))
      (
        m[1] != null
            ? '${int.parse(m[1]!.replaceAll(RegExp(r'\D'), ''))}${m[2] ?? ''}'
            : _value(m[3]!),
        _kind(t.substring(m.end)),
      ),
  ];
}

/// Whether every number of [answer] stands in one of [sources], counting the
/// same thing. Numbers of a list's points ("1. ...") do not count.
bool numbersBacked(String answer, List<String> sources) {
  final known = [for (final s in sources) ...numbersIn(s)];
  final body = answer.replaceAll(
    RegExp(r'^\s*\d{1,2}[.)](?=\s)', multiLine: true),
    '',
  );
  return numbersIn(body).every(
    (n) => known.any((k) => k.$1 == n.$1 && (n.$2.isEmpty || k.$2 == n.$2)),
  );
}
