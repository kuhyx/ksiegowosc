// "Sprawdź u źródła": the official pages, the transfer's two checks and the
// KSeF button after a send. No test opens a page: a fake opener
// (web_screen_test.dart tests the real one).
import 'dart:async';

import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/official.dart';
import 'package:ksiegowosc_app/official_checks.dart';
import 'package:ksiegowosc_app/official_fill.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:ksiegowosc_app/ui/official_screen.dart';
import 'package:ksiegowosc_app/ui/pay_screen.dart';
import 'package:material_ui/material_ui.dart';

Future<OfficialIds> myIds() async => const OfficialIds(nip: '1234563218');

const zus = Transfer(
  due: '2026-12-20',
  to: 'ZUS',
  account: '11111111111111111111111111',
  amount: 100000,
  title: 'ZUS 2026-11',
  what: 'składki',
);

const tax = Transfer(
  due: '2026-12-20',
  to: 'mikrorachunek',
  account: '11111111111111111111111111',
  amount: 5000,
  title: '/TI/N1/OKR/26M11/SFP/PPL/TXT/PPL 26M11',
  what: 'PIT',
  symbol: 'PPL',
  period: '26M11',
);

Future<void> app(WidgetTester t, Widget home) async {
  t.view.physicalSize = const Size(500, 3000);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(MaterialApp(theme: buildDarkTheme(), home: home));
  await t.pumpAndSettle();
}

Future<void> clear(WidgetTester t) async {
  t
      .state<ScaffoldMessengerState>(find.byType(ScaffoldMessenger))
      .removeCurrentSnackBar();
  await t.pumpAndSettle();
}

void main() {
  checksMain();
  test('each page is an official one, over https', () {
    final all = [for (final g in officialGroups) ...g.links];
    expect(all, hasLength(12));
    for (final o in all) {
      final host = Uri.parse(o.url).host;
      expect(o.url, startsWith('https://'));
      expect(
        host.endsWith('.gov.pl') ||
            host == 'www.zus.pl' ||
            host == 'eskladka.pl',
        isTrue,
        reason: o.url,
      );
      expect(o.how, isNotEmpty);
    }
    expect(checksFor(zus), [nrs, eZus]);
    expect(checksFor(tax), [mikrorachunek, eUrzad]);
  });

  testWidgets('the screen: open, a failed open, copy', (t) async {
    final opened = <String>[];
    var answer = true;
    await app(
      t,
      OfficialScreen(
        ids: myIds,
        open: (_, o, {ids}) async {
          expect(ids, myIds); // the ids go to the page, to fill its form
          opened.add(o.url);
          if (o == ceidg) throw StateError('no browser');
          return answer;
        },
      ),
    );
    // The group's title and a chip of its card.
    expect(find.text('PIT/VAT'), findsNWidgets(2));
    expect(find.text(nrs.url), findsOneWidget);

    await t.tap(find.text('Otwórz').first);
    await t.pumpAndSettle();
    expect(opened, [mikrorachunek.url]);
    expect(find.textContaining('Przepisz: '), findsNothing);

    answer = false;
    await t.tap(find.text('Otwórz').at(2));
    await t.pumpAndSettle();
    expect(opened.last, nrs.url);
    expect(find.text('Przepisz: ${nrs.url}'), findsOne);
    await clear(t);

    final last = find.descendant(
      of: find.byWidgetPredicate((w) => w is OfficialTile && w.o == ceidg),
      matching: find.text('Otwórz'),
    );
    await t.scrollUntilVisible(
      last,
      300,
      scrollable: find.byType(Scrollable).first,
    );
    await t.ensureVisible(last);
    await t.pumpAndSettle();
    await t.tap(last);
    await t.pumpAndSettle();
    expect(opened.last, ceidg.url);
    expect(find.text('Przepisz: ${ceidg.url}'), findsOne);
    await clear(t);

    String? clip;
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (c) async {
        if (c.method == 'Clipboard.setData') {
          clip = (c.arguments as Map)['text'] as String;
        }
        return null;
      },
    );
    await t.tap(find.text('Kopiuj').last);
    await t.pumpAndSettle();
    expect(clip, ceidg.url);
    expect(find.text('Skopiowano: ${ceidg.url}'), findsOne);
    await expectWcagAaa(t);
  });

  testWidgets('a transfer: its account page and its payment page', (t) async {
    final opened = <String>[];
    Future<bool> open(
      BuildContext _,
      Official o, {
      Future<OfficialIds> Function()? ids,
    }) async {
      expect(ids, myIds);
      opened.add(o.url);
      return true;
    }

    await app(
      t,
      Scaffold(
        body: ListView(
          children: [
            TransferCard(t: zus, today: '2026-12-07', opener: open, ids: myIds),
            TransferCard(t: tax, today: '2026-12-07', opener: open, ids: myIds),
          ],
        ),
      ),
    );
    for (final (i, want) in [(0, nrs), (1, mikrorachunek)]) {
      await t.tap(
        find
            .ancestor(
              of: find.text('Konto'),
              matching: find.bySubtype<TextButton>(),
            )
            .at(i),
      );
      await t.pumpAndSettle();
      expect(
        find.byWidgetPredicate((w) => w is HowChips && w.how == want.how),
        findsOneWidget,
      );
      await t.tap(find.text('Otwórz'));
      await t.pumpAndSettle();
      expect(opened.last, want.url);
      await expectWcagAaa(t);
      await t.tap(find.text('Zamknij'));
      await t.pumpAndSettle();
    }
    await t.tap(find.text('Wpłata').first);
    await t.pumpAndSettle();
    expect(
      find.byWidgetPredicate((w) => w is HowChips && w.how == eZus.how),
      findsOneWidget,
    );
    await expectWcagAaa(t);
    await t.tap(find.text('Zamknij'));
    await t.pumpAndSettle();
    await t.tap(find.text('Wpłata').last);
    await t.pumpAndSettle();
    expect(
      find.byWidgetPredicate((w) => w is HowChips && w.how == eUrzad.how),
      findsOneWidget,
    );
    await expectWcagAaa(t);
  });

  testWidgets('after a send: Sprawdź w KSeF opens the invoice in KSeF', (
    t,
  ) async {
    final opened = <String>[];
    const link = 'https://qr-test.ksef.mf.gov.pl/invoice/1111111111/x/y';
    await app(
      t,
      Builder(
        builder: (c) => Scaffold(
          body: Column(
            children: [
              TextButton(
                onPressed: () => showSent(
                  c,
                  'wysłano',
                  link: link,
                  open: (_, o, {ids}) async {
                    opened.add(o.url);
                    return true;
                  },
                ),
                child: const Text('z linkiem'),
              ),
              TextButton(
                onPressed: () => showSent(c, 'błąd'),
                child: const Text('bez linku'),
              ),
            ],
          ),
        ),
      ),
    );
    await t.tap(find.text('z linkiem'));
    await t.pumpAndSettle();
    await t.tap(find.text('KSeF'));
    await t.pumpAndSettle();
    expect(opened, [link]);
    await expectWcagAaa(t);
    await t.tap(find.text('OK'));
    await t.pumpAndSettle();
    await t.tap(find.text('bez linku'));
    await t.pumpAndSettle();
    expect(find.text('KSeF'), findsNothing);
    expect(find.text('błąd'), findsOneWidget);
    await expectWcagAaa(t);
  });
}

void checksMain() {
  Map<String, Object?> wl(Map<String, Object?> w) => {'whiteList': w};

  test('the white list: not listed is normal; a listed firm has its account '
      'checked; a failure is said', () {
    final out = officialLines(
      wl({'listed': false, 'date': '2026-12-10', 'requestId': 'r'}),
    );
    expect(out.first.state, CheckState.info);
    expect(out.first.text, 'Wykaz: — 2026-12-10 · r');
    expect(out.last.text, 'JPK_V7 · UPO: 0');
    final on = whiteListLine({
      'listed': true,
      'statusVat': 'Czynny',
      'onList': true,
      'account': '…1111',
      'date': '2026-12-10',
    });
    expect(on.state, CheckState.ok);
    expect(on.text, 'Wykaz (Czynny) ✓ …1111 · 2026-12-10');
    expect(on.todo, isNull);
    final off = whiteListLine({'listed': true, 'onList': false});
    expect([off.state, off.text.contains('✗')], [CheckState.warn, true]);
    expect(off.todo?.$2, 'CEIDG');
    final err = whiteListLine({'error': 'Biała lista: HTTP 500'});
    expect(err.text, 'Wykaz ? Biała lista: HTTP 500');
    expect(officialLines(const {}).first.state, CheckState.warn);
  });

  test('each JPK_V7: its month and the gate answer; no period said so', () {
    final out = officialLines({
      'whiteList': {'listed': false},
      'jpk': [
        {'period': '2026-03', 'description': 'UPO', 'ok': true},
        {'period': null, 'description': 'Błąd', 'ok': false},
        'junk',
      ],
    });
    expect(
      [for (final l in out.skip(1)) (l.text, l.state)],
      [
        ('JPK_V7 03/2026: UPO', CheckState.ok),
        ('JPK_V7 ?: Błąd', CheckState.warn),
      ],
    );
  });

  test('KSeF: off says how to turn reading on; a miss warns; all there is '
      'fine; an error is said', () {
    expect(
      ksefLine(const {'on': false}).text,
      contains('ksiegowosc ksef read-key'),
    );
    final miss = ksefLine({
      'on': true,
      'from': '2026-03-01',
      'found': 1,
      'missing': ['2/12/2026'],
      'extra': ['A/1'],
    });
    expect(miss.state, CheckState.warn);
    expect(miss.text, contains('✗ 2/12/2026'));
    expect(miss.text, contains('+ A/1'));
    final ok = ksefLine({
      'on': true,
      'from': '2026-03-01',
      'found': 6,
      'missing': <Object?>[],
      'extra': <Object?>[],
    });
    expect([ok.state, ok.text.endsWith('✓ 6')], [CheckState.ok, true]);
    expect(ksefLine(const {'on': true, 'error': 'down'}).text, 'KSeF ✗ down');
  });

  test('KSeF: the day the token ends is said, warned 14 days before, '
      'and an ended one asks for a new one', () {
    const base = {
      'on': true,
      'from': '2026-03-01',
      'found': 6,
      'missing': <Object?>[],
      'extra': <Object?>[],
    };
    CheckLine at(String expires, String? today) =>
        ksefLine({...base, 'expires': expires}, today: today);
    final far = at('2027-12-10', '2026-12-10');
    expect(
      [far.state, far.text.endsWith('≤ 2027-12-10')],
      [CheckState.ok, true],
    );
    final soon = at('2026-12-24', '2026-12-10');
    expect(soon.state, CheckState.warn);
    expect(soon.text, contains('≤ 2026-12-24: ksiegowosc ksef read-key'));
    final gone = at('2026-12-09', '2026-12-10');
    expect(gone.state, CheckState.warn);
    expect(gone.text, startsWith('KSeF ✗ 2026-12-09'));
    expect(at('2026-12-09', null).text, endsWith('✓ 6'));
    final lines = officialLines({
      'today': '2026-12-10',
      'ksef': {...base, 'expires': '2026-12-20'},
    });
    expect(lines.last.state, CheckState.warn);
    expect(
      officialLines({
        'ksef': const {'on': false},
      }),
      hasLength(3),
    );
  });

  testWidgets('the card: a bar while asking, then the lines, or the error', (
    t,
  ) async {
    final c = Completer<List<CheckLine>>();
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: Scaffold(body: ChecksCard(c.future)),
      ),
    );
    expect(find.byType(LinearProgressIndicator), findsOneWidget);
    c.complete(const [CheckLine('źle', CheckState.warn)]);
    await t.pumpAndSettle();
    expect(find.text('źle'), findsOneWidget);
    expect(find.byIcon(Icons.warning_amber), findsOneWidget);
    final bad = Completer<List<CheckLine>>();
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        home: OfficialScreen(checks: bad.future),
      ),
    );
    bad.completeError('offline');
    await t.pumpAndSettle();
    expect(find.text('Błąd: offline'), findsOneWidget);
    await expectWcagAaa(t);
  });
}
