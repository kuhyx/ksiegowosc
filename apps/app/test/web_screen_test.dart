// The in-app browser of the phone (WebScreen), on a fake WebView platform:
// no page loads, the test plays the WebView's callbacks itself.
import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/official.dart';
import 'package:ksiegowosc_app/official_fill.dart';
import 'package:ksiegowosc_app/ui/web_screen.dart';
import 'package:material_ui/material_ui.dart';
import 'package:webview_flutter_platform_interface/webview_flutter_platform_interface.dart';

import 'fake_web.dart';

void main() {
  late FakeWeb web;
  setUp(() => WebViewPlatform.instance = web = FakeWeb());

  test('the browser ID: Chrome without the WebView marks', () {
    expect(
      browserUa(wv, desktop: false),
      'Mozilla/5.0 (Linux; Android 14; Phone) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/158.0.7400.1 Mobile Safari/537.36',
    );
    expect(
      browserUa(wv, desktop: true),
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/158.0.7400.1 Safari/537.36',
    );
    expect(browserUa(null, desktop: false), contains('Chrome/143.0.0.0 Mob'));
  });

  Future<void> open(
    WidgetTester t,
    Official o, {
    bool? web = false,
    Future<OfficialIds> Function()? ids,
  }) async {
    await t.pumpWidget(
      MaterialApp(
        theme: buildDarkTheme(),
        home: Builder(
          builder: (c) => TextButton(
            onPressed: () => openLink(c, o, web: web, ids: ids),
            child: const Text('go'),
          ),
        ),
      ),
    );
    await t.tap(find.text('go'));
    await t.pumpAndSettle();
  }

  testWidgets('the PC: a new browser tab', (t) async {
    final calls = launcher(() => true);
    await open(t, nrs, web: true);
    expect(calls.single.method, 'launch');
    expect((calls.single.arguments as Map)['url'], nrs.url);
    expect(find.byType(WebScreen), findsNothing);
    await expectWcagAaa(t);
  });

  testWidgets('the Linux app has no WebView: the browser too', (t) async {
    final calls = launcher(() => true);
    await open(t, nrs, web: null);
    expect((calls.single.arguments as Map)['url'], nrs.url);
    expect(find.byType(WebScreen), findsNothing);
    await expectWcagAaa(t);
  }, variant: TargetPlatformVariant.only(TargetPlatform.linux));

  testWidgets('a link to an app (mObywatel) goes to that app, not a page', (
    t,
  ) async {
    final calls = launcher(() => true);
    await open(
      t,
      const Official('Zaloguj w mObywatelu', 'mobywatel://app/q', []),
    );
    expect((calls.single.arguments as Map)['url'], 'mobywatel://app/q');
    expect(find.byType(WebScreen), findsNothing);
    await expectWcagAaa(t);
  });

  testWidgets('the phone: the page in the app, its real address on top', (
    t,
  ) async {
    await open(t, eUrzad);
    final page = web.page;
    final nav = web.nav;
    expect(page.loaded, Uri.parse(eUrzad.url));
    expect(page.js, JavaScriptMode.unrestricted);
    expect(page.ua, isNot(contains('wv')));
    expect(page.ua, contains('Mobile'));
    expect(host(t), 'urzadskarbowy.gov.pl');
    expect(find.byIcon(Icons.lock), findsOneWidget);

    nav.progress(40);
    await t.pump();
    expect(find.byType(LinearProgressIndicator), findsOneWidget);
    nav
      ..progress(100)
      ..url(const UrlChange(url: 'http://login.example.com/x'));
    await t.pump();
    expect(find.byType(LinearProgressIndicator), findsNothing);
    expect(host(t), 'login.example.com');
    expect(find.byIcon(Icons.lock_open), findsOneWidget);
    nav.url(const UrlChange(url: null));
    await t.pump();
    expect(host(t), 'login.example.com');

    nav.error(
      const WebResourceError(
        errorCode: -2,
        description: 'net::ERR_NAME',
        isForMainFrame: false,
      ),
    );
    await t.pump();
    expect(find.textContaining('Błąd'), findsNothing);
    nav.error(const WebResourceError(errorCode: -2, description: 'net::X'));
    await t.pump();
    expect(find.text('Błąd: net::X'), findsOneWidget);
    nav.started('https://eskladka.pl/');
    await t.pump();
    expect(find.textContaining('Błąd'), findsNothing);

    final bad = FakeSsl();
    nav.ssl(bad);
    await t.pump();
    expect(bad.cancelled, isTrue);
    expect(find.text('✗ certyfikat'), findsOneWidget);

    await t.tap(find.byTooltip('Odśwież'));
    expect(page.reloads, 1);

    page.back = true;
    await t.tap(find.byTooltip('Wstecz'));
    await t.pumpAndSettle();
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    expect(page.backs, 2);
    expect(find.byType(WebScreen), findsOneWidget);
    page.back = false;
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    expect(find.byType(WebScreen), findsNothing);
    await expectWcagAaa(t);
  });

  testWidgets('JPK_WEB asks as a PC; out of the app; X', (t) async {
    await open(t, jpkStatus);
    expect(web.page.ua, isNot(contains('Mobile')));
    expect(web.page.ua, contains('X11'));

    Object answer = true;
    final calls = launcher(() => answer);
    await t.tap(find.byTooltip('Przeglądarka'));
    await t.pumpAndSettle();
    expect((calls.single.arguments as Map)['url'], jpkStatus.url);
    expect(find.textContaining('✗ przeglądarka'), findsNothing);
    answer = StateError('no browser');
    await t.tap(find.byTooltip('Przeglądarka'));
    await t.pumpAndSettle();
    expect(find.text('✗ przeglądarka'), findsOne);

    await t.tap(find.byTooltip('Zamknij'));
    await t.pumpAndSettle();
    expect(find.byType(WebScreen), findsNothing);
    web.nav.progress(50); // a late callback after X: nothing breaks
    await expectWcagAaa(t);
  });

  testWidgets('a link to another site does not open', (t) async {
    await open(t, eUrzad);
    Future<NavigationDecision> go(String url, {bool main = true}) async =>
        await web.nav.request!(NavigationRequest(url: url, isMainFrame: main));

    expect(await go('https://login.gov.pl/x'), NavigationDecision.navigate);
    expect(await go('https://online.mbank.pl/'), NavigationDecision.navigate);
    expect(
      await go('https://www.example.com/embed/1', main: false),
      NavigationDecision.navigate,
    );
    expect(await go('https://www.example.com/'), NavigationDecision.prevent);
    await t.pump();
    expect(find.text('Obca: www.example.com'), findsOne);
    await t.pumpAndSettle();

    // A form that posts there is not asked about first: back it goes.
    web.page.back = true;
    web.nav.started('https://www.example.org/');
    await t.pumpAndSettle();
    expect(web.page.backs, 1);
    expect(find.byType(WebScreen), findsOneWidget);
    await expectWcagAaa(t);
  });

  fillTests(() => web);
}

void fillTests(FakeWeb Function() web) {
  final me = OfficialIds(nip: '1234563218', jpk: ['a1b2c3d4' * 4]);
  Future<void> go(
    WidgetTester t,
    Official o,
    Future<OfficialIds> Function()? ids,
  ) async {
    await t.pumpWidget(
      MaterialApp(
        theme: buildLightTheme(),
        darkTheme: buildDarkTheme(),
        key: UniqueKey(), // a new app each time: no page left open
        home: Builder(
          builder: (c) => TextButton(
            onPressed: () => openLink(c, o, web: false, ids: ids),
            child: const Text('go'),
          ),
        ),
      ),
    );
    await t.tap(find.text('go'));
    await t.pumpAndSettle();
  }

  testWidgets("the form filled once, on the page's own host only", (t) async {
    var asked = 0;
    await go(t, mikrorachunek, () async => (asked++, me).$2);
    final page = web().page;
    final nav = web().nav;
    nav.finished('https://podatki.gov.pl/generator-mikrorachunku-podatkowego');
    nav.finished('https://podatki-arch.mf.gov.pl.evil.example/x');
    nav.finished('not a url ::');
    await t.pumpAndSettle();
    expect(asked, 0); // not even asked off the page
    expect(page.ran, isEmpty);
    nav.finished(
      'https://podatki-arch.mf.gov.pl/generator-mikrorachunku-podatkowego',
    );
    await t.pumpAndSettle();
    expect(page.ran.single, contains("set(el, '1234563218')"));
    nav.finished(
      'https://podatki-arch.mf.gov.pl/generator-mikrorachunku-podatkowego',
    );
    await t.pumpAndSettle();
    expect((asked, page.ran.length), (1, 1));
    await expectWcagAaa(t);
  });

  testWidgets("on the page's own host by default; any failure leaves it be", (
    t,
  ) async {
    await go(t, jpkStatus, () async => me);
    web().page.jsFails = true;
    web().nav.finished('https://e-mikrofirma.mf.gov.pl/jpk-client/status');
    await t.pumpAndSettle();
    expect(find.byType(WebScreen), findsOneWidget);

    await go(t, ceidg, () async => throw StateError('signed out'));
    web().nav.finished('https://www.biznes.gov.pl/pl/wyszukiwarka-firm/');
    await t.pumpAndSettle();
    expect(web().page.ran, isEmpty);

    await go(t, ceidg, () async => const OfficialIds(nip: 'x'));
    web().nav.finished('https://www.biznes.gov.pl/pl/wyszukiwarka-firm/');
    await t.pumpAndSettle();
    expect(web().page.ran, isEmpty); // no good NIP: nothing to type

    await go(t, eUrzad, () async => me); // a page with no form of ours
    web().nav.finished('https://urzadskarbowy.gov.pl/');
    await go(t, ceidg, null); // no ids given
    web().nav.finished('https://www.biznes.gov.pl/pl/wyszukiwarka-firm/');
    await t.pumpAndSettle();
    expect(web().page.ran, isEmpty);
    await expectWcagAaa(t);
  });
}
