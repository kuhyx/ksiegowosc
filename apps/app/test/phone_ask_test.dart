import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/legal/base.dart';
import 'package:ksiegowosc_app/offline_sync.dart';
import 'package:ksiegowosc_app/outbox.dart';
import 'package:ksiegowosc_app/phone/ask.dart';
import 'package:ksiegowosc_app/phone/check.dart';
import 'package:ksiegowosc_app/phone/prompt.dart';
import 'package:ksiegowosc_app/phone/prompt_gen.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:ksiegowosc_app/ui/ask_screen.dart';
import 'package:ksiegowosc_app/ui/home_screen.dart';
import 'package:material_ui/material_ui.dart';
import 'package:phone_claude/phone_claude.dart';
import 'package:phone_claude/src/client.dart' show ChannelPhoneClaude;
import 'package:phone_claude/testing.dart';

import 'fake_store.dart';

const unit = Unit(
  kind: 'act',
  source: 'PIT',
  cite: 'art. 22p ust. 1 PIT',
  ref: 'Dz.U. 2020 poz. 1',
  date: '2020-01-02',
  text: 'Płatność ponad 15 000 zł na rachunek spoza wykazu w terminie 7 dni.',
);

class Base implements LegalBase {
  new([this.found = const [unit]]);

  final List<Unit> found;

  int synced = 0;
  int searched = 0;

  @override
  Future<void> sync(Api api, {Future<bool> Function()? unmetered}) async =>
      synced++;

  @override
  Future<List<Unit>> units(String question, {int k = 14}) async {
    searched++;
    return found;
  }
}

/// A copy whose search breaks as sqlite can: with an Error.
class Broken extends Base {
  @override
  Future<List<Unit>> units(String question, {int k = 14}) async =>
      throw StateError('broken copy');
}

/// A copy that asks about the network, then cannot be fetched.
class NoFetch extends Base {
  bool? unmetered;

  @override
  Future<void> sync(Api api, {Future<bool> Function()? unmetered}) async {
    this.unmetered = await unmetered!();
    throw StateError('no copy');
  }
}

/// The PC: off, broken in the middle of an ask, failing, or answering.
class Pc {
  String mode = 'on';
  final asked = <Map<String, Object?>>[];

  late final api = Api(
    Uri.parse('http://pc'),
    copy: MemStore(),
    client: MockClient((r) async {
      if (mode == 'off') throw http.ClientException('off');
      if (r.url.path != '/api/ask') return http.Response('{}', 200);
      asked.add(jsonDecode(r.body) as Map<String, Object?>);
      if (mode == 'breaks') throw http.ClientException('broke');
      if (mode == 'fails') return http.Response('{"error":"no"}', 503);
      if (mode == 'bad') return http.Response('{"error":"bad"}', 400);
      return http.Response('{"answer":"od komputera"}', 200);
    }),
  );

  Future<List<OutItem>> waiting() => api.outbox!.items();
}

void main() {
  late Pc pc;
  late FakePhoneClaude phone;

  setUp(() {
    pc = Pc();
    phone = FakePhoneClaude(
      answer: const PhoneAnswer(text: 'Zob. art. 22p ust. 1 PIT.'),
    );
    PhoneClaude.instance = phone;
  });

  Future<Asked> ask([LegalBase? legal]) =>
      askZapytaj(pc.api, legal ?? Base(), 'kiedy?', const []);

  test('the PC answers: the phone is never asked', () async {
    final a = await ask();
    expect(a.turn!.a, 'od komputera');
    expect(phone.asks, isEmpty);
    expect(await pc.waiting(), isEmpty);
  });

  test('PC off: the phone answers once, and the PC never does', () async {
    pc.mode = 'off';
    final a = await ask();
    expect(a, (turn: null, problem: null));
    final i = (await pc.waiting()).single;
    expect(i.kind, OutKind.answer);
    expect(i.data['by'], 'phoneClaude');
    expect(phone.asks.single.engine, PhoneEngine.auto);
    pc.mode = 'on';
    expect(await flush(pc.api), isEmpty);
    expect(pc.asked, isEmpty);
  });

  test('a request that broke may run on the PC: not the phone', () async {
    pc.mode = 'breaks';
    await ask();
    expect(phone.asks, isEmpty);
    final id = (await pc.waiting()).single.data['id'];
    pc.mode = 'on';
    await flush(pc.api);
    expect([for (final b in pc.asked) b['id']], [id, id]);
    await flush(pc.api);
    expect(pc.asked, hasLength(2));
  });

  test('a question someone holds is not taken again', () async {
    final box = pc.api.outbox!;
    await box.add(OutKind.ask, 'q', {'q': 'q'}, hold: true);
    final held = (await box.items()).single;
    expect(box.take(held.id), isFalse);
    await flush(pc.api);
    expect(pc.asked, isEmpty);
  });

  test('left with the phone by a stopped app: cancelled, then sent', () async {
    await pc.api.outbox!.add(OutKind.ask, 'q', {
      'q': 'q',
      'id': 'X',
      'phone': true,
    });
    await flush(pc.api);
    expect(phone.cancelled, ['X']);
    expect(pc.asked.single['id'], 'X');
  });

  test('the PC says it cannot: the phone answers', () async {
    pc.mode = 'fails';
    await ask();
    expect((await pc.waiting()).single.kind, OutKind.answer);
  });

  test('a PC failure the phone cannot make up for is shown', () async {
    pc.mode = 'fails';
    phone.onAsk = (_) => throw const PhoneClaudeException('timeout');
    final a = await ask();
    expect(a.problem, startsWith('Komputer: no'));
    expect(await pc.waiting(), isEmpty);
  });

  test('a refusal of the PC never goes to the phone', () async {
    pc.mode = 'bad';
    await expectLater(ask(), throwsA(isA<ApiException>()));
    expect(phone.asks, isEmpty);
  });

  test('Claude at its limit: the small model, checked', () async {
    pc.mode = 'off';
    phone.answer = const PhoneAnswer(
      text: 'W terminie 7 dni (art. 22p ust. 1 PIT).',
      engine: 'local',
    );
    await ask();
    final i = (await pc.waiting()).single;
    expect(i.data['by'], 'phoneModel');
    expect(phone.asks.single.local!.prompt, contains('art. 22p ust. 1 PIT'));
  });

  test('the small model with a number of its own: the PC answers', () async {
    pc.mode = 'off';
    phone.answer = const PhoneAnswer(
      text: 'W terminie 14 dni (art. 22p ust. 1 PIT).',
      engine: 'local',
    );
    final a = await ask();
    expect(a.problem, contains('czeka na komputer'));
    expect((await pc.waiting()).single.data, isNot(contains('phone')));
    pc.mode = 'on';
    await flush(pc.api);
    expect(pc.asked, hasLength(1));
  });

  test('everything fails: it waits, and syncs without doubles', () async {
    pc.mode = 'off';
    phone.onAsk = (_) => throw const PhoneClaudeException('limit');
    final a = await ask();
    expect(a.problem, contains('Limit'));
    pc.mode = 'on';
    await flush(pc.api);
    await flush(pc.api);
    expect(pc.asked, hasLength(1));
    expect((await pc.waiting()).single.kind, OutKind.answer);
  });

  test('no Claude app: it waits, as before', () async {
    pc.mode = 'off';
    phone.error = const PhoneClaudeException('not_installed');
    expect(await ask(), (turn: null, problem: null));
    expect((await pc.waiting()).single.kind, OutKind.ask);
  });

  test('a phone that cannot answer says why', () async {
    pc.mode = 'off';
    phone.statusValue = const PhoneStatus(claude: 'not_logged_in');
    expect((await ask()).problem, contains('zaloguj'));
    phone.statusValue = const PhoneStatus(online: false);
    expect((await ask()).problem, contains('internetu'));
  });

  test('every failure of the phone is said in plain words', () {
    String said(String code, [DateTime? resetsAt]) =>
        phoneProblem(PhoneClaudeException(code, '', resetsAt));
    expect(said('limit'), 'Limit Claude jest wyczerpany.');
    expect(
      said('limit', DateTime(2026, 12, 28, 9, 5)),
      'Limit Claude jest wyczerpany do 9:05.',
    );
    expect(said('not_set_up'), contains('dokończ instalację'));
    expect(said('no_local_model'), contains('przez Wi-Fi'));
    expect(said('not_allowed'), contains('nie przyjęła'));
    expect(said('timeout'), contains('nie zdążył'));
    expect(said('busy_update'), contains('aktualizuje'));
    expect(said('cancelled'), contains('przerwano'));
    expect(said('odd'), 'Telefon nie odpowiedział (odd).');
  });

  test('the PC is told which old answers came from the phone', () async {
    const old = [
      Turn('a?', 'z telefonu', by: AnsweredBy.phoneClaude),
      Turn('b?', 'z komputera'),
    ];
    await askZapytaj(pc.api, Base(), 'kiedy?', old);
    final told = [
      for (final t in pc.asked.single['history']! as List<Object?>)
        (t! as Map<String, Object?>)['a']! as String,
    ];
    expect(told.first, startsWith('[Odpowiedź z telefonu, niesprawdzona'));
    expect(told.first, endsWith('z telefonu'));
    expect(told.last, 'z komputera');
  });

  test('the copy of the law: no PC and a refusal are told apart', () async {
    pc.mode = 'off';
    await expectLater(
      pc.api.legalFile('ab'),
      throwsA(isA<ApiException>().having((e) => e.unreachable, 'off', isTrue)),
    );
    final gone = Api(
      Uri.parse('http://pc'),
      copy: MemStore(),
      client: MockClient((_) async => http.Response('', 404)),
    );
    await expectLater(
      gone.legalFile('ab'),
      throwsA(isA<ApiException>().having((e) => e.status, 'status', 404)),
    );
  });

  test('no copy of the law: only Claude, and said so', () async {
    pc.mode = 'off';
    await ask(Base(const []));
    expect(phone.asks.single.engine, PhoneEngine.claude);
    expect(phone.asks.single.local, isNull);
    expect((await pc.waiting()).single.data['note'], contains('nie została'));
  });

  test('a cite of what was not sent is marked', () {
    for (final cite in [
      'art. 23 ust. 1 PIT',
      'art. 22p ust. 9 PIT',
      'art. 22p ust. 1 VAT',
      'art. 22p–22r PIT',
      'art. 22p ustawy o PIT',
      'Dz.U. 2026 poz. 9',
      'docs/legal/x.md',
      '0114-KDIP1-1.4012.1.2026.1.AB',
    ]) {
      expect(checked('Tak: $cite.', [unit]).text, contains(unknownMark));
    }
    expect(
      checked('art. 22p ust. 1 PIT, Dz.U. 2020 poz. 1', [unit]).text,
      isNot(contains(unknownMark)),
    );
    expect(checked('Tak.', [unit]).note, contains('nie powołuje'));
  });

  test('a short article, a section, a list and a quotation are checked', () {
    const whole = Unit(
      kind: 'act',
      source: 'OP',
      cite: 'art. 70 OP',
      ref: 'Dz.U. 2020 poz. 2',
      date: '2020-01-02',
      text:
          '§ 1. Zobowiązanie przedawnia się z upływem 5 lat. '
          '§ 6. Bieg terminu zawiesza: 1) wniosek podatnika.',
    );
    const section = Unit(
      kind: 'act',
      source: 'RMF-odsetki',
      cite: '§ 12 RMF-odsetki',
      ref: 'Dz.U. 2020 poz. 3',
      date: '2020-01-02',
      text: '1. Odsetki zaokrągla się do pełnych złotych.',
    );
    bool marked(String answer) =>
        checked(answer, const [whole, section]).text.contains(unknownMark);
    expect(marked('Zob. art. 70 § 1 OP.'), isFalse);
    expect(marked('Zob. art. 70 § 3 OP.'), isTrue);
    expect(marked('Zob. art. 70 § 6 pkt 1 OP.'), isFalse);
    expect(marked('Zob. art. 70 § 6 pkt 2 OP.'), isTrue);
    // The act after the last one counts for the whole list.
    expect(marked('Zob. art. 70 § 1, art. 70 § 6 OP.'), isFalse);
    expect(marked('Zob. art. 70 § 1 albo inaczej art. 70 § 6 OP.'), isTrue);
    expect(marked('Zob. § 12 RMF-odsetki.'), isFalse);
    expect(marked('Zob. § 70 OP.'), isTrue);
  });

  test('a cite inside words copied from the law is the law’s own', () {
    const law = Unit(
      kind: 'act',
      source: 'PIT',
      cite: 'art. 22p ust. 1 PIT',
      ref: 'Dz.U. 2020 poz. 1',
      date: '2020-01-02',
      text: 'Podatnicy, o których mowa w art. 99, nie zaliczają kosztu.',
    );
    bool marked(String answer) =>
        checked(answer, const [law]).text.contains(unknownMark);
    expect(
      marked('Ustawa: „o których mowa w art. 99, nie zaliczają”.'),
      isFalse,
    );
    expect(
      marked('Ustawa: „o których mowa w art. 98, nie zaliczają”.'),
      isTrue,
    );
    expect(marked('„Podatnicy, o których mowa” to art. 99.'), isTrue);
  });

  test('the small model needs a cite and only the units’ numbers', () {
    const c = ' (art. 22p ust. 1 PIT)';
    expect(trusted('Ponad 15 000 złotych, siedem dni$c', [unit]), isTrue);
    for (final bad in [
      'Ponad 15 000 zł',
      'Stawka 19%$c',
      'Czternaście dni$c',
      'Dwanaście miesięcy$c',
      'Siedemset złotych$c',
      'Opłatę tygodniową$c',
      '7 miesięcy$c',
      'Do końca kwietnia$c',
    ]) {
      expect(trusted(bad, [unit]), isFalse, reason: bad);
    }
  });

  test('the talk is written as the PC writes it', () {
    const history = [
      Turn('{pytanie 1}', '{odpowiedź 1}'),
      Turn('{pytanie 2}', '{odpowiedź 2}'),
    ];
    expect(talk('{pytanie 3}', history), phonePromptExample.trimRight());
  });

  Future<void> leftWithPhone() => pc.api.outbox!.add(OutKind.ask, 'q', {
    'q': 'q',
    'id': 'X',
    'phone': true,
  });

  test('after a restart the real plugin client withdraws first', () async {
    PhoneClaude.instance = ChannelPhoneClaude();
    final sent = <Object?>[];
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(ChannelPhoneClaude.channel, (call) {
      sent.add((call.arguments as Map<Object?, Object?>)['id']);
      expect(pc.asked, isEmpty);
      return Future.value();
    });
    addTearDown(
      () =>
          messenger.setMockMethodCallHandler(ChannelPhoneClaude.channel, null),
    );
    await leftWithPhone();
    await flush(pc.api);
    expect(sent, ['X']);
    expect(pc.asked.single['id'], 'X');
  });

  test('the phone may still run it: not to the PC yet', () async {
    phone.cancelConfirmed = false;
    await leftWithPhone();
    await flush(pc.api);
    expect(pc.asked, isEmpty);
    expect((await pc.waiting()).single.data['phone'], isTrue);
    phone.cancelConfirmed = true;
    await flush(pc.api);
    expect(pc.asked, hasLength(1));
  });

  test('a date, a day of the month and tys. are checked whole', () {
    const c = ' (art. 22p ust. 1 PIT)';
    const law = Unit(
      kind: 'act',
      source: 'PIT',
      cite: 'art. 22p ust. 1 PIT',
      text:
          '1. Termin: 20 lutego, w lutym, art. 7, 7) i pkt 9. Zapłata do 25. '
          'dnia, limit 200 tys. zł albo 1,2 mln zł, siedem dni od 7-go marca.\n'
          '2. Stawka wg ust. 3 i 4.',
    );
    for (final good in [
      'Do 20 lutego$c',
      'W lutym$c',
      'Do 25 dnia$c',
      'Do 25-go dnia$c',
      'Limit 200 000 zł$c',
      'Limit dwieście tysięcy złotych$c',
      'Limit 1 200 000 zł$c',
      'Od 7 marca$c',
    ]) {
      expect(trusted(good, [law]), isTrue, reason: good);
    }
    for (final bad in [
      'Do 7 lutego$c',
      'Do 25 lutego$c',
      'Do 25. marca$c',
      'Limit 200 zł$c',
      'Limit 1000 zł$c',
      'Do 25 zł$c',
      'Liczba 9$c',
      'Liczba 2$c',
      'Liczba 4$c',
      'Liczba 1$c',
    ]) {
      expect(trusted(bad, [law]), isFalse, reason: bad);
    }
  });

  test('without claude-phone the copy is not searched', () async {
    phone.statusValue = const PhoneStatus(claude: 'not_installed');
    final base = Base();
    await ask(base);
    expect(base.searched, 0);
  });

  test('a copy that breaks never stops the PC question', () async {
    expect((await ask(Broken())).turn!.a, 'od komputera');
  });

  for (final claude in ['not_installed', 'ready']) {
    testWidgets('the law is fetched only with claude-phone: $claude', (
      tester,
    ) async {
      pc.mode = 'off';
      phone.statusValue = PhoneStatus(claude: claude);
      final base = Base();
      await tester.pumpWidget(
        MaterialApp(
          home: HomeScreen(api: pc.api, onSignedOut: () {}, legal: base),
        ),
      );
      await tester.pumpAndSettle();
      expect(base.synced, claude == 'ready' ? 1 : 0);
      await tester.pumpWidget(const SizedBox());
    });
  }

  testWidgets('a copy that cannot be fetched leaves the start screen', (
    tester,
  ) async {
    pc.mode = 'off';
    final base = NoFetch();
    await tester.pumpWidget(
      MaterialApp(
        home: HomeScreen(api: pc.api, onSignedOut: () {}, legal: base),
      ),
    );
    await tester.pumpAndSettle();
    expect(base.unmetered, isFalse);
    expect(tester.takeException(), isNull);
    expect(find.byType(HomeScreen), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('Zapytaj shows who answered', (tester) async {
    pc.mode = 'off';
    await tester.pumpWidget(
      MaterialApp(
        home: AskScreen(api: pc.api, onSignedOut: () {}, legal: Base()),
      ),
    );
    await tester.enterText(find.byType(TextField), 'kiedy?');
    await tester.tap(find.byTooltip('Wyślij'));
    await tester.pumpAndSettle();
    expect(find.text('Odpowiedział Claude na telefonie'), findsOneWidget);
    expect(find.text('Księgi sprawdza tylko komputer.'), findsOneWidget);
  });
}
