/// What the phone is asked (docs/agent.md). The texts are made from SKILL.md
/// (prompt_gen.dart); the units found go with the question.
library;

import 'package:ksiegowosc_app/legal/base.dart';
import 'package:ksiegowosc_app/phone/prompt_gen.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:phone_claude/phone_claude.dart';

/// The question with the talk before it, as ask-cli.ts prompt() writes it.
String talk(String question, List<Turn> history) {
  final past = [
    for (final t in history.skip(history.length > 6 ? history.length - 6 : 0))
      'Użytkownik: ${t.q}\nTy: ${t.toJson()['a']}',
  ].join('\n\n');
  return past.isEmpty
      ? question
      : 'Wcześniejsza rozmowa:\n$past\n\nNowe pytanie:\n$question';
}

/// [units] with each text cut to [max] letters: what the model then has is
/// what its answer is checked against.
List<Unit> cut(Iterable<Unit> units, int max) => [
  for (final u in units)
    Unit(
      kind: u.kind,
      source: u.source,
      cite: u.cite,
      ref: u.ref,
      url: u.url,
      date: u.date,
      text: u.text.length > max ? '${u.text.substring(0, max)} […]' : u.text,
    ),
];

String _list(List<Unit> units) =>
    [for (final u in units) '■ ${u.citation}\n${u.text}'].join('\n\n');

/// The ask: [units] for Claude, [short] for the small model. With no units
/// only Claude may answer.
PhoneAsk phoneAsk({
  required String id,
  required String question,
  required List<Turn> history,
  required List<Unit> units,
  required List<Unit> short,
  required DateTime today,
}) => PhoneAsk(
  id: id,
  engine: units.isEmpty ? PhoneEngine.claude : PhoneEngine.auto,
  system:
      '${phoneSystem.trim()} Today is '
      '${today.toIso8601String().substring(0, 10)}.',
  prompt: units.isEmpty
      ? '${phoneNoUnits.trim()}\n\n${talk(question, history)}'
      : 'Przepisy z biblioteki:\n\n${_list(units)}\n\n'
            '${talk(question, history)}',
  local: units.isEmpty
      ? null
      : PhoneLocal(
          system: phoneLocalSystem.trim(),
          prompt: 'Przepisy:\n\n${_list(short)}\n\nPytanie:\n$question',
        ),
);
