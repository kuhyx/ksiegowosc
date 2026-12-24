/// The official pages where you check by hand that what the app does
/// reaches the right place: the account numbers, the payments, the returns
/// and the invoices. Each one was opened and checked (docs/official.md).
library;

import 'package:flutter/foundation.dart';
import 'package:ksiegowosc_app/official_fill.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:ksiegowosc_app/ui/web_screen.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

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

  /// What to type in and what to compare, in one or two sentences.
  final String how;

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
  'Generator mikrorachunku podatkowego (podatki.gov.pl)',
  'https://podatki.gov.pl/generator-mikrorachunku-podatkowego',
  'Wpisz swój NIP. Numer, który pokaże, musi być taki sam jak „Konto” '
      'przelewu podatkowego. PIT i VAT idą na ten sam mikrorachunek.',
  fill: fillMikrorachunek,
  fillHost: 'podatki-arch.mf.gov.pl', // podatki.gov.pl sends you there (301)
);

const eUrzad = Official(
  'e-Urząd Skarbowy: Rozliczenia',
  'https://urzadskarbowy.gov.pl',
  'Zaloguj się (profil zaufany, mObywatel albo bank). W zakładce '
      '„Rozliczenia” widać każdą wpłatę PIT i VAT, gdy urząd ją zaksięguje: '
      'po przelewie najwcześniej po 2 dniach roboczych.',
);

const nrs = Official(
  'Wyszukiwarka numeru rachunku składkowego (eskladka.pl, ZUS)',
  'https://eskladka.pl/Home',
  'Wybierz NIP i wpisz swój NIP, jako drugi wybierz PESEL albo imię i '
      'nazwisko, naciśnij SPRAWDŹ. Numer, który pokaże, musi być taki sam '
      'jak „Konto” przelewu do ZUS. Cyfry 3–13 to zawsze 60000002026.',
  fill: fillNrs,
);

const eZus = Official(
  'eZUS: Składki i salda',
  'https://www.zus.pl/ezus/logowanie',
  'Zaloguj się. W „Składki i salda” widać, ile ZUS zaksięgował za każdy '
      'miesiąc i czy jest zaległość; tam też jest Twój numer rachunku.',
);

const jpkStatus = Official(
  'Status JPK_V7 i UPO (Klient JPK_WEB, MF)',
  'https://e-mikrofirma.mf.gov.pl/jpk-client/status',
  'Wpisz numer referencyjny (32 znaki; w UPO to „Identyfikator '
      'dokumentu”). Status 200 znaczy: plik złożony. Inny niż 200: plik nie '
      'jest złożony. Próby z bramki testowej MF tu nie są.',
  desktop: true,
  fill: fillJpk,
);

const eDeklaracje = Official(
  'Status e-Deklaracji (PIT roczny)',
  'https://klient-eformularz.mf.gov.pl/declaration-client/status',
  'Wpisz numer referencyjny zeznania. Status 200 znaczy: złożone. Złożone '
      'zeznania widać też w e-Urzędzie Skarbowym.',
);

const ksefApp = Official(
  'KSeF: Aplikacja Podatnika',
  'https://ap.ksef.mf.gov.pl/',
  'Zaloguj się jako firma. Na liście faktur sprzedaży jest każda faktura '
      'wysłana do prawdziwego KSeF, z numerem KSeF jak w aplikacji.',
);

const ksefTestApp = Official(
  'KSeF testowy: Aplikacja Podatnika',
  'https://ap-test.ksef.mf.gov.pl/',
  'Tu są próby z serwera testowego (wymyślone dane), nie prawdziwe faktury.',
);

const whiteList = Official(
  'Wykaz podatników VAT (biała lista)',
  'https://wykazpodatnikowvat.mf.gov.pl/',
  'Wpisz swój NIP. Konto firmowe, na które klient płaci, musi tu być; '
      'jeśli go nie ma, zgłoś je w CEIDG.',
);

const ceidg = Official(
  'CEIDG: wyszukiwarka firm (biznes.gov.pl)',
  'https://www.biznes.gov.pl/pl/wyszukiwarka-firm/',
  'Wpisz swój NIP. Sprawdź nazwę, adres, PKD i to, że firma jest aktywna.',
  fill: fillCeidg,
);

const ksefInfo = Official(
  'KSeF: informacje MF',
  'https://ksef.podatki.gov.pl/',
  'Terminy, instrukcje i komunikaty o przerwach w KSeF.',
);

/// All the pages, by what you pay or send.
const officialGroups = [
  OfficialGroup('PIT i VAT: przelewy', [mikrorachunek, eUrzad]),
  OfficialGroup('ZUS: przelewy', [nrs, eZus]),
  OfficialGroup('Deklaracje: JPK_V7 i PIT', [jpkStatus, eDeklaracje, eUrzad]),
  OfficialGroup('Faktury: KSeF', [ksefApp, ksefTestApp, ksefInfo]),
  OfficialGroup('Firma: konto i wpis', [whiteList, ceidg]),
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
  bool web = kIsWeb,
}) {
  final uri = Uri.parse(o.url);
  if (!uri.isScheme('https') && !uri.isScheme('http')) {
    return launchUrl(uri, mode: LaunchMode.externalApplication);
  }
  if (web) return launchUrl(uri, webOnlyWindowName: '_blank');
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
