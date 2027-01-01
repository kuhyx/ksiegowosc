/// The official pages where you check by hand that what the app does
/// reaches the right place: the account numbers, the payments, the returns
/// and the invoices. Each one was opened and checked (docs/official.md).
library;

import 'package:ksiegowosc_app/official_fill.dart';
import 'package:ksiegowosc_app/on_pc.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:ksiegowosc_app/ui/web_screen.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

/// One thing to type or to see on a page: an icon and one word (or a number).
typedef How = (IconData icon, String text);

const IconData _type = Icons.edit; // what to type in
const IconData _same = Icons.drag_handle; // „=”: what the page shows must match
const IconData _see = Icons.visibility; // what to look at
const IconData _login = Icons.login;

/// One official page: its name, its address, and what to do there.
class Official {
  const new(
    this.name,
    this.url,
    this.how, {
    this.desktop = false,
    this.fill,
    this.fillHost,
  });

  final String name;
  final String url;

  /// What to type in and what to compare, in order.
  final List<How> how;

  /// The site sends a phone away: the phone asks for it as a PC would.
  final bool desktop;

  /// On the phone, fills the page's form with your ids (official_fill.dart).
  final Fill? fill;

  /// Where the form really is, when [url] sends you on; else [url]'s host.
  final String? fillHost;
}

/// A group of pages: one thing you pay or send.
class OfficialGroup {
  const new(this.title, this.links);

  final String title;
  final List<Official> links;
}

const mikrorachunek = Official(
  'Mikrorachunek',
  'https://podatki.gov.pl/generator-mikrorachunku-podatkowego',
  [(_type, 'NIP'), (_same, '= Konto'), (Icons.merge, 'PIT/VAT')],
  fill: fillMikrorachunek,
  fillHost: 'podatki-arch.mf.gov.pl', // podatki.gov.pl sends you there (301)
);

const eUrzad = Official('e-Urząd', 'https://urzadskarbowy.gov.pl', [
  (_login, 'Zaloguj'),
  (_see, 'Rozliczenia'),
  (Icons.schedule, '≥2 robocze'),
]);

const nrs = Official('eSkładka', 'https://eskladka.pl/Home', [
  (_type, 'NIP'),
  (_type, 'PESEL'),
  (Icons.touch_app, 'SPRAWDŹ'),
  (_same, '= Konto'),
  (Icons.pin, '3–13: 60000002026'),
], fill: fillNrs);

const eZus = Official('eZUS', 'https://www.zus.pl/ezus/logowanie', [
  (_login, 'Zaloguj'),
  (_see, 'Salda'),
  (Icons.account_balance, 'Numer'),
]);

const jpkStatus = Official(
  'JPK_V7',
  'https://e-mikrofirma.mf.gov.pl/jpk-client/status',
  [
    (_type, 'UPO'),
    (Icons.pin, '32 znaki'),
    (Icons.check_circle, '200 złożony'),
    (Icons.cancel, '≠200 niezłożony'),
    (Icons.block, 'Testowe'),
  ],
  desktop: true,
  fill: fillJpk,
);

const eDeklaracje = Official(
  'e-Deklaracje',
  'https://klient-eformularz.mf.gov.pl/declaration-client/status',
  [
    (_type, 'Referencyjny'),
    (Icons.check_circle, '200 złożone'),
    (Icons.account_balance, 'e-Urząd'),
  ],
);

const ksefApp = Official('KSeF', 'https://ap.ksef.mf.gov.pl/', [
  (_login, 'Firma'),
  (_see, 'Sprzedaż'),
  (_same, '= KSeF'),
]);

const ksefTestApp = Official('Testowy', 'https://ap-test.ksef.mf.gov.pl/', [
  (Icons.science, 'Wymyślone'),
]);

const whiteList = Official('Wykaz', 'https://wykazpodatnikowvat.mf.gov.pl/', [
  (_type, 'NIP'),
  (_same, '= Konto'),
  (Icons.add_circle_outline, 'CEIDG'),
]);

const ceidg = Official(
  'CEIDG',
  'https://www.biznes.gov.pl/pl/wyszukiwarka-firm/',
  [
    (_type, 'NIP'),
    (Icons.check_circle, 'Nazwa'),
    (Icons.check_circle, 'Adres'),
    (Icons.check_circle, 'PKD'),
    (Icons.check_circle, 'Aktywna'),
  ],
  fill: fillCeidg,
);

const ksefInfo = Official('Informacje', 'https://ksef.podatki.gov.pl/', [
  (Icons.event, 'Terminy'),
  (Icons.menu_book, 'Instrukcje'),
  (Icons.cloud_off, 'Przerwy'),
]);

/// All the pages, by what you pay or send.
const officialGroups = [
  OfficialGroup('PIT/VAT', [mikrorachunek, eUrzad]),
  OfficialGroup('ZUS', [nrs, eZus]),
  OfficialGroup('Deklaracje', [jpkStatus, eDeklaracje, eUrzad]),
  OfficialGroup('Faktury', [ksefApp, ksefTestApp, ksefInfo]),
  OfficialGroup('Firma', [whiteList, ceidg]),
];

/// Where to check [t]: the account number first, then the payment.
List<Official> checksFor(Transfer t) =>
    t.to == 'ZUS' ? const [nrs, eZus] : const [mikrorachunek, eUrzad];

/// Opens [o] from [context]; false when nothing could open it. [ids]: asked
/// for only when a page to fill opens.
typedef LinkOpener = Future<bool> Function(
  BuildContext context,
  Official o, {
  Future<OfficialIds> Function()? ids,
});

/// On the phone: our own page inside the app (WebScreen), whose bar shows
/// the site's real address; X brings you back. It works with no browser on the
/// phone, and the bare WebView a link would get has no address bar. On the PC
/// ([web]): a new browser tab, as the sites forbid being shown inside another
/// page (X-Frame-Options, frame-ancestors), so nothing is filled there. A link
/// to an app (mobywatel://…, no http) goes to that app on both.
Future<bool> openLink(
  BuildContext context,
  Official o, {
  Future<OfficialIds> Function()? ids,
  bool? web,
}) {
  final uri = Uri.parse(o.url);
  if (!uri.isScheme('https') && !uri.isScheme('http')) {
    return launchUrl(uri, mode: LaunchMode.externalApplication);
  }
  if (web ?? onPc) return launchUrl(uri, webOnlyWindowName: '_blank');
  final fill = o.fill;
  final get = ids;
  Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => WebScreen(
        url: o.url,
        desktop: o.desktop,
        fillHost: o.fillHost,
        fill: fill == null || get == null
            ? null
            : () async => fill(await get()),
      ),
    ),
  );
  return Future.syncValue(true);
}
