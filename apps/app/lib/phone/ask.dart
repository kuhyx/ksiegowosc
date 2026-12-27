/// Zapytaj's order (docs/agent.md): the PC, then Claude on the phone, then
/// the small model there. One question is answered once.
library;

import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/legal/base.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/outbox.dart';
import 'package:ksiegowosc_app/phone/check.dart';
import 'package:ksiegowosc_app/phone/prompt.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:phone_claude/phone_claude.dart';

/// The PC never got the question.
class _NeverSent implements Exception {
  const new(this.error);

  final ApiException error;
}

/// What became of a question: the PC's `turn`; or, both null, it is on the
/// phone's list (a phone answer, or waiting for the PC); `problem` says why
/// the phone gave none.
typedef Asked = ({Turn? turn, String? problem});

const _untrusted =
    'Mały model w telefonie dał odpowiedź, której nie da się potwierdzić '
    'przepisami, więc jej nie pokazuję.';

/// False only when the phone says it has no claude-phone: then nothing of the
/// phone's copy of the law is fetched or searched.
Future<bool> hasClaudePhone() async {
  try {
    return (await PhoneClaude.instance.status()).claude != 'not_installed';
  } on PhoneClaudeException catch (e) {
    return e.code != 'not_installed';
  }
}

/// The units for [question]; none when the copy cannot be searched, which
/// never stops the question on its way to the PC.
Future<List<Unit>> _found(LegalBase? legal, String question) async {
  if (legal == null || !await hasClaudePhone()) return const [];
  try {
    return await legal.units(question);
  } on Object {
    return const [];
  }
}

/// Asks. Throws [ApiException] as [Api.ask] does when the question is
/// neither answered nor kept.
Future<Asked> askZapytaj(
  Api api,
  LegalBase? legal,
  String question,
  List<Turn> history, {
  void Function(PhoneState state)? onState,
}) async {
  final box = api.outbox;
  if (box == null) {
    return (turn: await api.ask(question, history), problem: null);
  }
  final id = phoneUlid();
  final units = cut(await _found(legal, question), 3000);
  final short = cut(units.take(3), 700);
  OutItem? item;
  ApiException? pc;
  try {
    final answered = await askInOrder<Turn?>(
      desktop: () async {
        try {
          await api.ping();
        } on ApiException catch (e) {
          if (e.unreachable) throw _NeverSent(e);
        }
        try {
          return await api.ask(question, history, id: id);
        } on ApiException catch (e) {
          pc = e;
          rethrow;
        }
      },
      phone: phoneAsk(
        id: id,
        question: question,
        history: history,
        units: units,
        short: short,
        today: DateTime.now(),
      ),
      read: (_) => null,
      // A 5xx is the PC's own word that it cannot answer. A request that
      // broke (status 0) may still run there: never the phone then.
      unreachable: (e) =>
          e is _NeverSent || (e is ApiException && e.status >= 500),
      withdraw: () async {
        item = await box.add(OutKind.ask, question, {
          'q': question,
          'id': id,
          'phone': true,
        }, hold: true);
        return true;
      },
      onState: onState,
    );
    final answer = answered.answer;
    if (answer == null) return (turn: answered.value, problem: null);
    final local = answered.by == AnsweredBy.phoneModel;
    final sent = local ? short : units;
    final text = answer.text.trim();
    if (text.isEmpty || (local && !trusted(text, sent))) {
      return await _failed(box, item!, pc, _untrusted);
    }
    final shown = checked(text, sent);
    await box.answered(item!, {
      'q': question,
      'a': shown.text,
      'by': answered.by.name,
      'note': shown.note,
    });
    return (turn: null, problem: null);
  } on PhoneClaudeException catch (e) {
    return await _failed(box, item!, pc, phoneProblem(e));
  } on _NeverSent {
    await keepQuestion(api, question, id: id);
    return (turn: null, problem: await _whyNot());
  } on ApiException catch (e) {
    if (!e.unreachable) rethrow;
    await keepQuestion(api, question, id: id);
    return (turn: null, problem: null);
  } finally {
    if (item != null) box.release(item!.id);
  }
}

/// The phone gave nothing: the question goes back to wait for the PC, unless
/// the PC itself said no to it ([pc]).
Future<Asked> _failed(
  Outbox box,
  OutItem item,
  ApiException? pc,
  String why,
) async {
  if (pc != null) {
    await box.remove(item);
    return (turn: null, problem: 'Komputer: $pc\n$why');
  }
  await box.update(item, {'q': item.data['q'], 'id': item.data['id']});
  return (turn: null, problem: '$why Pytanie czeka na komputer.');
}

/// Why the phone could not even try; null without the Claude app, where the
/// question just waits.
Future<String?> _whyNot() async {
  try {
    final s = await PhoneClaude.instance.status();
    final code = switch (s.claude) {
      'ready' when !s.online => 'offline',
      'ready' => null,
      final other => other,
    };
    return code == null
        ? null
        : '${phoneProblem(PhoneClaudeException(code))} '
              'Pytanie czeka na komputer.';
  } on PhoneClaudeException {
    return null;
  }
}

/// A failure of the phone in plain words.
String phoneProblem(PhoneClaudeException e) => switch (e.code) {
  'not_logged_in' =>
    'Claude na telefonie nie jest zalogowany: otwórz aplikację Claude '
        'i zaloguj się.',
  'not_set_up' =>
    'Claude na telefonie nie jest gotowy: otwórz aplikację Claude i dokończ '
        'instalację.',
  'limit' =>
    'Limit Claude jest wyczerpany'
        '${e.resetsAt == null ? '' : ' do ${_hour(e.resetsAt!)}'}.',
  'offline' => 'Telefon nie ma internetu.',
  'no_local_model' =>
    'Mały model nie jest jeszcze pobrany: pobiera się w aplikacji Claude '
        'przez Wi-Fi.',
  'not_allowed' => 'Aplikacja Claude nie przyjęła pytania od tej aplikacji.',
  'timeout' => 'Telefon nie zdążył odpowiedzieć.',
  'busy_update' => 'Aplikacja Claude właśnie się aktualizuje.',
  'cancelled' => 'Pytanie na telefonie przerwano.',
  _ => 'Telefon nie odpowiedział (${e.code}).',
};

String _hour(DateTime at) {
  final t = at.toLocal();
  return '${t.hour}:${t.minute.toString().padLeft(2, '0')}';
}
