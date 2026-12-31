// The step lists of the fake server (fake_server.dart): GET /api/year-end
// /api/bank-switch, /api/leave-provider and /api/plan (Kontrola), and the two things the year-end list does.
import 'dart:convert';

import 'package:http/http.dart' as http;

/// The PDF the sign step shows; another name (no page) shows the error.
String signFile = 'spis.pdf';

/// How many times the app asked for Kontrola's list (GET /api/plan).
int planAsks = 0;

/// A PNG of one pixel.
final onePixel = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
);

/// A guide of four pages: a photo, a photo that fails, a schematic screen
/// with each kind of part, and one with only lines.
const guideJson = {
  'label': 'Krok po kroku',
  'pages': [
    {
      'title': 'Otwórz wniosek',
      'shot': 'ceidg-start',
      'lines': ['Kliknij ROZPOCZNIJ.'],
      'links': [
        {'label': 'Zmień dane w CEIDG', 'url': 'https://ceidg.test'},
      ],
    },
    {'title': 'Zaloguj się', 'shot': 'ceidg-login', 'lines': <String>[]},
    {
      'title': 'Ryczałt',
      'lines': ['Schemat.'],
      'copies': [
        {'label': 'Data', 'value': '01-01-2027'},
        'not a map',
      ],
      'mock': {
        'screen': '16. Oświadczenie',
        'parts': [
          {'kind': 'title', 'label': 'Podatki'},
          {'kind': 'text', 'label': 'Wybierz jedną'},
          {'kind': 'field', 'label': 'Data powstania zmiany', 'value': 'd'},
          {'kind': 'field', 'label': 'Pusty'},
          {'kind': 'choice', 'label': 'Skala'},
          {'kind': 'choice', 'label': 'Ryczałt', 'on': true, 'mark': true},
          {'kind': 'check', 'label': 'Adres'},
          {'kind': 'check', 'label': 'Forma', 'on': true},
          {'kind': 'button', 'label': 'Wyślij'},
          {'kind': 'odd', 'label': 'Nieznany'},
          'not a map',
        ],
      },
    },
    {'title': 'Potem'},
    'not a map',
  ],
};

/// GET /api/due/steps of a JPK with VAT: the file, the page, the transfer.
const dueStepsJson = {
  'title': 'JPK_V7M: listopad 2026',
  'intro': 'Termin: 28 grudnia 2026.',
  'steps': [
    {
      'title': 'Pobierz plik JPK za listopad 2026',
      'state': 'todo',
      'due': '2026-12-28',
      'lines': ['Biuro przysłało go 9 grudnia 2026.'],
      'file': {
        'label': 'Pobierz plik JPK',
        'folder': 'firma',
        'file': 'jpk.xml',
      },
    },
    {
      'title': 'Wyślij plik do urzędu',
      'state': 'todo',
      'lines': <String>[],
      'links': [
        {'label': 'Otwórz stronę MF', 'url': 'https://mf.test/send'},
      ],
    },
    {
      'title': 'Zapłać VAT: 123,00 zł',
      'state': 'todo',
      'lines': <String>[],
      'transfer': {
        'due': '2026-12-28',
        'to': 'mikrorachunek',
        'account': '00000000000000000000000000',
        'amount': 12300,
        'title': '/TI/N1/OKR/26M11/SFP/VAT7/',
        'what': 'send JPK_V7M for 2026-11, pay VAT',
      },
    },
  ],
};

/// The answer to [req] when it is a step-list route; null otherwise.
http.Response? stepsRoute(http.Request req, {required bool signedIn}) {
  final p = req.url.path;
  http.Response ok(Object j) => http.Response(
    jsonEncode(j),
    200,
    headers: {'content-type': 'application/json; charset=utf-8'},
  );
  switch (p) {
    case '/api/due/steps':
      return ok(dueStepsJson);
    case '/api/year-end':
    case '/api/bank-switch' when req.method == 'GET':
      return ok({
        'title': p == '/api/year-end' ? 'Koniec roku 2026' : 'Zmiana konta',
        'intro': 'Co zamyka rok 2026 w firmie.',
        'steps': [
          {
            'title': 'Kody PKD',
            'state': 'done',
            'lines': ['To już kody PKD 2025.'],
            'copies': [
              {'label': 'Kod PKD', 'value': '00.00.Z'},
            ],
          },
          {
            'title': 'Spis z natury na 31 grudnia 2026',
            'state': 'todo',
            'due': '2027-01-05',
            'lines': ['Wystarczy spis zerowy.'],
            'links': [
              {'label': 'Otwórz biuro', 'url': 'https://app.provider.example'},
            ],
            'action': {
              'label': 'Zrób spis z natury (PDF)',
              'path': '/api/year-end/remanent',
            },
          },
          {
            'title': 'Skrzynka e-Doręczeń',
            'state': 'info',
            'lines': ['Sprawdź na edoreczenia.gov.pl.'],
            'action': {
              'label': 'Wklej klucz API CEIDG',
              'path': '/api/year-end/ceidg-key',
              'input': {'label': 'Klucz API CEIDG', 'hint': 'eyJ…'},
            },
          },
          {
            'title': 'Dziwny',
            'state': 'other',
            'guide': guideJson,
            'action': {
              'label': 'Pobierz z e-Urzędu',
              'path': '/api/year-end/pit11',
              'browse': {'url': 'https://eus.test/', 'prefix': 'PIT-11'},
            },
          },
          {
            'title': 'Podpis spisu',
            'state': 'todo',
            'action': {
              'label': 'Podpisz w mObywatelu',
              'path': '/api/year-end/remanent/signed',
              'esign': {
                'folder': 'firma',
                'file': signFile,
                'open': 'mobywatel://',
                'web': 'https://moj.gov.pl/podpis',
              },
            },
          },
          {
            'title': 'E-mail do biura',
            'state': 'todo',
            'action': {
              'label': 'Otwórz gotowy e-mail',
              'path': '/api/year-end/accountant/mailed',
              'mail': {
                'to': 'ksiegowa@example.com',
                'subject': 'Spis z natury 2026',
                'text': 'Dzień dobry,\nw załączniku spis.',
                'attach': {'folder': 'firma', 'file': 'spis.pdf'},
              },
            },
          },
        ],
        'warnings': ['CEIDG: CEIDG 500'],
        'source': 'księgi z biura',
      });
    case '/api/leave-provider':
      return ok({
        'title': 'Odejście od biura',
        'intro': 'Pięć warunków, potem wypowiedzenie.',
        'steps': [
          {
            'title': 'PIT-36 za 2026 wysłany',
            'state': 'todo',
            'open': {
              'label': 'Zobacz PIT-36 (podgląd)',
              'path': '/api/pit36',
              'title': 'PIT-36 (podgląd)',
            },
            'guide': guideJson,
          },
          {
            'title': 'Konto firmy zostaje po odejściu z biura',
            'state': 'todo',
            'open': {
              'label': 'Przenosiny',
              'path': '/api/bank-switch',
              'title': 'Przenosiny',
            },
          },
        ],
      });
    case '/api/plan':
      planAsks++;
      return ok({
        'title': 'Kontrola',
        'intro': '',
        'steps': [
          {'title': '3 czyste miesiące z rzędu', 'state': 'done'},
          {
            'title': 'PIT-36 za 2026 wysłany',
            'state': 'todo',
            'open': {
              'label': 'Zobacz PIT-36 (podgląd)',
              'path': '/api/pit36',
              'title': 'PIT-36 (podgląd)',
            },
          },
          {
            'title': 'Konto firmy zostaje po odejściu z biura',
            'state': 'todo',
            'open': {
              'label': 'Przenosiny',
              'path': '/api/bank-switch',
              'title': 'Przenosiny',
            },
          },
          {
            'title': 'E-mail do biura',
            'state': 'todo',
            'due': '2027-01-05',
            'when': 'do 5.01',
            'lines': ['Wyślij dziś.'],
          },
          {
            'title': 'Ryczałt w CEIDG',
            'state': 'todo',
            'from': '2027-01-01',
            'due': '2027-02-22',
            'when': '1.01–22.02',
          },
          {
            'title': 'Wypowiedzenie umowy',
            'state': 'todo',
            'from': '2027-03-01',
            'when': 'od 1.03',
          },
        ],
        'warnings': [
          'ZUS 2026-11: 1000 zł → 1500 zł (+50%)',
          '2026-10: RÓŻNICA wobec biura (szczegóły: ksiegowosc check 2026-10).',
        ],
        'source': '',
      });
    case '/api/year-end/remanent':
      if (!signedIn) return http.Response('{"error":"sign in first"}', 401);
      return ok({'said': 'Gotowy: spis-z-natury-2026-12-31.pdf.'});
    case '/api/guides/ceidg-start':
      return http.Response.bytes(onePixel, 200);
    case '/api/files/firma/spis.pdf/page/1':
      return http.Response.bytes(onePixel, 200);
    case '/api/files/firma/spis.pdf':
      return http.Response.bytes([37, 80, 68, 70], 200);
    case '/api/year-end/pit11':
      return ok({'said': 'PIT-11 za 2026 wczytany.'});
    case '/api/year-end/accountant/mailed':
      return ok({'said': 'Zapisane: e-mail do biura otwarty.'});
    case '/api/year-end/remanent/signed':
      return ok({'said': 'Podpisany w mObywatelu: spis.pdf.'});
    case '/api/year-end/ceidg-key':
      final v = (jsonDecode(req.body) as Map<String, Object?>)['value'];
      return v == 'a.b.c'
          ? ok(const <String, Object?>{})
          : http.Response.bytes(
              utf8.encode(
                jsonEncode({'error': 'To nie wygląda na klucz API CEIDG.'}),
              ),
              400,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
  }
  return null;
}
