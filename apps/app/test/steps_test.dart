// The step lists (Koniec roku, Zmiana konta firmowego): the model, the
// screen against the fake server, and the buttons that open it.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/esign.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/mail.dart';
import 'package:ksiegowosc_app/steps.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';
import 'fake_steps.dart';

class _Picker implements FilePicker {
  Picked? next;

  @override
  bool supported = true;

  @override
  Future<Picked?> pick() async => next;
}

void main() {
  test('Steps.fromJson: marks, an unknown one as info, the first to do', () {
    final s = Steps.fromJson({
      'title': 'T',
      'steps': [
        {
          'title': 'a',
          'state': 'done',
          'links': [
            {'label': 'L', 'url': 'https://x.test'},
            'not a map',
          ],
        },
        {'title': 'b', 'state': 'odd'},
        {
          'title': 'c',
          'state': 'todo',
          'due': '2027-01-05',
          'action': {
            'label': 'Do',
            'path': '/p',
            'input': {'label': 'Key'},
          },
        },
      ],
    });
    expect(
      [for (final x in s.steps) x.state],
      [StepMark.done, StepMark.info, StepMark.todo],
    );
    expect(s.next, 2);
    expect(s.steps.first.links.single.url, 'https://x.test');
    expect([s.intro, s.source, s.warnings], ['', '', isEmpty]);
    final a = s.steps.last.action!;
    expect([a.label, a.path, a.input, a.hint], ['Do', '/p', 'Key', null]);
    expect(s.steps.first.action, isNull);
    final bare = Steps.fromJson(const {'title': 'x'});
    expect([bare.steps, bare.next], [isEmpty, -1]);
  });

  Future<(FakeServer, List<String>, List<MethodCall>)> screen(
    WidgetTester t, {
    bool signedIn = true,
    Mailer? mailer,
    Esigner? esigner,
    FilePicker? picker,
  }) async {
    t.view.physicalSize = const Size(1000, 3000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final s = FakeServer()..signedIn = signedIn;
    final copied = <String>[];
    final launched = <MethodCall>[];
    final m = t.binding.defaultBinaryMessenger
      ..setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') {
          copied.add(
            (call.arguments as Map<Object?, Object?>)['text']! as String,
          );
        }
        return null;
      })
      ..setMockMethodCallHandler(
        const MethodChannel('plugins.flutter.io/url_launcher'),
        (call) async {
          launched.add(call);
          return true;
        },
      );
    addTearDown(
      () => m.setMockMethodCallHandler(
        const MethodChannel('plugins.flutter.io/url_launcher'),
        null,
      ),
    );
    var out = 0;
    await t.pumpWidget(
      MaterialApp(
        home: StepsScreen(
          api: Api(Uri.parse('http://localhost:8787'), client: s.client),
          path: '/api/year-end',
          title: 'Koniec roku',
          web: true,
          onSignedOut: () => copied.add('signed out ${++out}'),
          mailer: mailer ?? openMail,
          esigner: esigner ?? openEsign,
          picker: picker,
        ),
      ),
    );
    await t.pumpAndSettle();
    return (s, copied, launched);
  }

  testWidgets('Koniec roku: the marks, the open step, its day, a link, '
      'a copy and the PDF the app makes', (t) async {
    final (s, copied, launched) = await screen(t);
    expect(find.text('Koniec roku'), findsOne);
    expect(find.text('Co zamyka rok 2026 w firmie.'), findsOne);
    expect(find.text('CEIDG: CEIDG 500'), findsOne);
    expect(find.byIcon(Icons.check_circle), findsOne);
    expect(find.byIcon(Icons.info_outline), findsNWidgets(2));
    expect(find.text('2'), findsOne); // the step to do shows its number
    expect(find.text('do 05.01.2027'), findsOne);
    expect(find.text('Wystarczy spis zerowy.'), findsOne); // open at start
    expect(find.text('To już kody PKD 2025.'), findsNothing); // done: shut
    expect(find.text('Źródło: księgi z biura.'), findsOne);

    await t.tap(find.text('Otwórz biuro'));
    await t.pump();
    expect(launched.single.method, 'launch');
    expect(
      (launched.single.arguments as Map)['url'],
      'https://app.provider.example',
    );

    await t.tap(find.text('Kody PKD'));
    await t.pumpAndSettle();
    await t.tap(find.text('Kod PKD'));
    await t.pump();
    expect(copied, ['00.00.Z']);
    expect(find.text('Skopiowano: Kod PKD'), findsOne);

    await t.tap(find.text('Zrób spis z natury (PDF)'));
    await t.pumpAndSettle();
    expect(s.posts['/api/year-end/remanent'], <String, Object?>{});
    expect(find.text('Gotowy: spis-z-natury-2026-12-31.pdf.'), findsOne);
  });

  testWidgets('Koniec roku: the line you type, cancelled, empty, refused, '
      'then taken', (t) async {
    final (s, _, _) = await screen(t);
    Future<void> type(String? v) async {
      await t.tap(find.text('Skrzynka e-Doręczeń'));
      await t.pumpAndSettle();
      await t.tap(find.text('Wklej klucz API CEIDG'));
      await t.pumpAndSettle();
      expect(find.text('Klucz API CEIDG'), findsOne);
      if (v == null) {
        await t.tap(find.text('Anuluj'));
      } else {
        await t.enterText(find.byType(TextField), v);
        await t.tap(find.text('Zapisz'));
      }
      await t.pumpAndSettle();
      // The list loads again only after a POST; shut the tile for the next.
      if (find.text('Sprawdź na edoreczenia.gov.pl.').evaluate().isNotEmpty) {
        await t.tap(find.text('Skrzynka e-Doręczeń'));
        await t.pumpAndSettle();
      }
    }

    await type(null);
    await type('   ');
    expect(s.posts['/api/year-end/ceidg-key'], isNull);
    await type('nope');
    expect(s.posts['/api/year-end/ceidg-key'], {'value': 'nope'});
    expect(find.text('To nie wygląda na klucz API CEIDG.'), findsOne);
    await type(' a.b.c ');
    expect(s.posts['/api/year-end/ceidg-key'], {'value': 'a.b.c'});
    expect(find.text('Gotowe.'), findsOne);

    // Enter in the box sends it too.
    await t.tap(find.text('Skrzynka e-Doręczeń'));
    await t.pumpAndSettle();
    await t.tap(find.text('Wklej klucz API CEIDG'));
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField), 'x.y.z');
    await t.testTextInput.receiveAction(TextInputAction.done);
    await t.pumpAndSettle();
    expect(s.posts['/api/year-end/ceidg-key'], {'value': 'x.y.z'});
  });

  testWidgets('Koniec roku: a session that ended signs you out', (t) async {
    final (s, said, _) = await screen(t, signedIn: false);
    await t.tap(find.text('Zrób spis z natury (PDF)'));
    await t.pumpAndSettle();
    expect(said, ['signed out 1']);
    expect(s.posts.keys, ['/api/year-end/remanent']);
  });

  testWidgets('Koniec roku: „PDF” shows the file to sign, or says why not', (
    t,
  ) async {
    final (s, _, _) = await screen(t);
    Future<void> tap(String text) async {
      await t.tap(find.text(text));
      await t.pumpAndSettle();
    }

    await tap('Podpis spisu');
    await tap('PDF');
    expect(find.text('✗ spis.pdf'), findsOne); // not among the PC's files
    s.files = null;
    await tap('PDF');
    expect(find.text('Brak plików.'), findsOne);
    s.files = [
      {
        'folder': 'firma',
        'label': 'Firma',
        'name': 'spis.pdf',
        'size': 4,
        'date': '2026-12-31',
        'pages': 1,
      },
    ];
    await tap('PDF');
    expect(find.text('Strona 1 z 1'), findsOne);
  });

  testWidgets('Koniec roku: signed in mObywatel; the signed PDF sent back', (
    t,
  ) async {
    final opened = <(String, List<int>)>[];
    List<Object> last() => [opened.last.$1, opened.last.$2.toList()];
    var can = false;
    final picker = _Picker();
    final (s, _, _) = await screen(
      t,
      picker: picker,
      esigner: (e, f) async {
        opened.add((e.name, f));
        return can;
      },
    );
    // [last]: the dialog's key, over the card's own.
    Future<void> tap(String text, {bool last = false}) async {
      await t.tap(last ? find.text(text).last : find.text(text));
      await t.pumpAndSettle();
    }

    await tap('Podpis spisu');
    await tap('Podpisz w mObywatelu');
    // The file to sign, and the folder mObywatel finds it in.
    for (final chip in [
      'spis.pdf',
      'Pobrane',
      'Osobisty',
      'spis_podpisany.pdf',
    ]) {
      expect(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text(chip),
        ),
        findsOne,
      );
    }
    await tap('mObywatel');
    expect(find.text('✗ mObywatel'), findsOne);
    expect(
      [opened.length, ...last()],
      [
        1,
        'spis.pdf',
        [37, 80, 68, 70],
      ],
    );
    can = true;
    await tap('mObywatel'); // the dialog stays till you send
    expect(opened, hasLength(2));
    await tap('Wyślij', last: true); // backed out of the chooser
    expect(s.posts['/api/year-end/remanent/signed'], isNull);
    picker.next = (name: 'podpisany.pdf', bytes: Uint8List.fromList([1, 2]));
    await tap('Wyślij', last: true);
    expect(s.posts['/api/year-end/remanent/signed'], {'pdf': 'AQI='});
    expect(find.text('Podpisany w mObywatelu: spis.pdf.'), findsOne);
  });

  testWidgets('Koniec roku: „Wyślij” on the card sends the signed PDF', (
    t,
  ) async {
    final picker = _Picker();
    final (s, _, _) = await screen(t, picker: picker);
    Future<void> tap(String text) async {
      await t.tap(find.text(text));
      await t.pumpAndSettle();
    }

    await tap('Podpis spisu');
    await tap('Wyślij'); // backed out of the chooser
    expect(find.byType(AlertDialog), findsNothing);
    expect(s.posts['/api/year-end/remanent/signed'], isNull);
    picker.next = (name: 'podpisany.pdf', bytes: Uint8List.fromList([1, 2]));
    await tap('Wyślij');
    expect(s.posts['/api/year-end/remanent/signed'], {'pdf': 'AQI='});
  });

  testWidgets('Koniec roku: a spis that will not load does not open '
      'mObywatel', (t) async {
    signFile = 'brak.pdf';
    addTearDown(() => signFile = 'spis.pdf');
    final opened = <String>[];
    await screen(
      t,
      picker: _Picker(),
      esigner: (e, f) async {
        opened.add(e.name);
        return true;
      },
    );
    Future<void> tap(String text) async {
      await t.tap(find.text(text));
      await t.pumpAndSettle();
    }

    await tap('Podpis spisu');
    await tap('Podpisz w mObywatelu');
    await tap('mObywatel');
    expect(opened, isEmpty);
    expect(find.text('✗ mObywatel'), findsOne);
    await t.tapAt(const Offset(5, 5)); // out of the dialog: nothing more
    await t.pumpAndSettle();
    expect(find.text('mObywatel'), findsNothing);
  });

  testWidgets('Koniec roku: on the PC, podpis zaufany, then the list looks '
      'again', (t) async {
    final picker = _Picker()..supported = false;
    final opened = <String>[];
    final (s, _, _) = await screen(
      t,
      picker: picker,
      esigner: (e, f) async {
        opened.add(e.web);
        return true;
      },
    );
    await t.tap(find.text('Podpis spisu'));
    await t.pumpAndSettle();
    await t.tap(find.text('Podpisz w mObywatelu'));
    await t.pumpAndSettle();
    expect(find.text('moj.gov.pl'), findsOne);
    await t.tap(find.text('Zaufany'));
    await t.pumpAndSettle();
    expect(opened, ['https://moj.gov.pl/podpis']);
    final lists = s.gotten.where((p) => p == '/api/year-end').length;
    await t.tap(find.text('Sprawdź').last); // the dialog's, over the card's
    await t.pumpAndSettle();
    expect(s.gotten.where((p) => p == '/api/year-end'), hasLength(lists + 1));
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('Koniec roku: the e-mail to the accountant, with the PDF; '
      'no mail app sends nothing', (t) async {
    final seen = <(StepMail, List<int>?)>[];
    var can = false;
    final (s, _, _) = await screen(
      t,
      mailer: (m, f) async {
        seen.add((m, f));
        return can;
      },
    );
    Future<void> open() async {
      if (find.text('Otwórz gotowy e-mail').evaluate().isEmpty) {
        await t.tap(find.text('E-mail do biura'));
        await t.pumpAndSettle();
      }
      await t.tap(find.text('Otwórz gotowy e-mail'));
      await t.pumpAndSettle();
    }

    await open();
    // The step shows the e-mail word for word, above its keys.
    for (final l in [
      'Do: ksiegowa@example.com',
      'Temat: Spis z natury 2026',
      'Załącznik: spis.pdf',
      'Dzień dobry,\nw załączniku spis.',
    ]) {
      expect(find.text(l), findsOne);
    }
    expect(find.text('✗ poczta'), findsOne);
    expect(s.posts['/api/year-end/accountant/mailed'], isNull);
    can = true;
    await open();
    expect(s.posts['/api/year-end/accountant/mailed'], <String, Object?>{});
    expect(find.text('Zapisane: e-mail do biura otwarty.'), findsOne);
    final (m, f) = seen.last;
    expect(
      [m.to, m.subject, m.name, f],
      [
        'ksiegowa@example.com',
        'Spis z natury 2026',
        'spis.pdf',
        [37, 80, 68, 70],
      ],
    );
  });

  testWidgets('Moja firma opens both lists, Terminy the year-end one', (
    t,
  ) async {
    t.view.physicalSize = const Size(1000, 3000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final s = FakeServer()
      ..passkeys = 1
      ..signedIn = true;
    await t.pumpWidget(app(s, FakePasskeys()));
    await t.pumpAndSettle();

    await t.tap(find.byTooltip('Firma'));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Przenosiny'));
    await t.pumpAndSettle();
    expect(find.text('Przenosiny'), findsOne);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Zamknięcie'));
    await t.pumpAndSettle();
    expect(find.text('Zamknięcie'), findsOne);
    expect(find.text('Spis z natury na 31 grudnia 2026'), findsOne);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.text('Terminy'));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Rozliczenie'));
    await t.pumpAndSettle();
    expect(find.text('Spis z natury na 31 grudnia 2026'), findsOne);
  });
}
