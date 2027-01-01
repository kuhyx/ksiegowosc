// Each tab fits a 411 x 914 dp phone (with its status and gesture bars) and
// a full set of rows: no tab scrolls, nothing overflows.
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:design_system/testing.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/ui/home_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';

const long =
    'pay ZUS (your accountant sends the DRA) for 2026-11 (social + health)';

/// The fake server, with a full month's worth of rows.
class FullServer extends FakeServer {
  @override
  MockClient get client => _full;

  late final MockClient _full = MockClient((req) async {
    http.Response ok(Object j) => http.Response.bytes(
      utf8.encode(jsonEncode(j)),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );
    Map<String, Object?> due(String date, String kind, String what) => {
      'date': date,
      'kind': kind,
      'period': '2026-11',
      'amount': 50000,
      'what': what,
      'check': 'same',
      'provider': {'amount': 50000, 'status': 'draft', 'done': false},
    };
    Map<String, Object?> pay(String to) => {
      'due': '2026-12-21',
      'to': to,
      'account': '00000000000000000000000000',
      'amount': 50000,
      'tax': {'idType': 'N', 'id': 'x', 'period': '26M11', 'symbol': 'PIT'},
      'title': '/TI/N0000000000/OKR/26M11/SFP/PIT/TXT/PIT 26M11',
      'what': long,
    };
    const folders = {
      'firma': ('Dokumenty', 2),
      'faktury': ('Faktury sprzedaży', 6),
      'koszty': ('Faktury kosztowe', 10),
      'ksef': ('E-faktury z KSeF (XML)', 8),
      'kpir': ('Księga (KPiR) z biura', 7),
      'zus': ('Kopie z biura i ZUS, UPO', 3),
      'bank': ('Bank: operacje i wyciągi', 1),
      'dra': ('DRA przygotowane tutaj (nie wysłane)', 1),
      'jpk': ('JPK przygotowane tutaj (nie wysłane)', 1),
      'telefon': ('Z telefonu', 1),
    };
    switch (req.url.path) {
      case '/api/files':
        return ok({
          'folders': [
            for (final MapEntry(:key, :value) in folders.entries)
              {'folder': key, 'label': value.$1},
          ],
          'files': [
            for (final MapEntry(:key, :value) in folders.entries)
              for (var i = 0; i < value.$2; i++)
                {
                  'folder': key,
                  'label': value.$1,
                  'name': '2026-11-01_x/plik-$i.pdf',
                  'size': 40960,
                  'date': '2026-12-08',
                  'pages': 1,
                },
          ],
        });
      case '/api/due':
        return ok({
          'today': '2026-12-10',
          'rows': [
            for (final k in ['PIT-5', 'ZUS', 'JPK_V7M', 'ZUS-forms', 'PIT-5'])
              due('2026-12-21', k, long),
            due('2027-01-20', 'ZUS', long),
            due('2027-01-28', 'JPK_V7M', long),
          ],
        });
      case '/api/pay':
        return ok({
          'today': '2026-12-10',
          'warnings': <String>[],
          'diff': false,
          'transfers': [pay('mikrorachunek'), pay('ZUS')],
        });
      case '/api/plan':
        Map<String, Object?> st(
          String w,
          String title, {
          String? from,
          String? due,
        }) => {
          'title': title,
          'state': w == 'done' ? 'done' : 'todo',
          if (w != 'done' && w != 'todo') 'when': w,
          'from': ?from,
          'due': ?due,
          'lines': ['Wiersz.'],
        };
        return ok({
          'title': 'Kontrola',
          'intro': '',
          'steps': [
            st('done', '3 czyste miesiące z rzędu obok biura'),
            st('todo', 'PIT-36 za 2026 wysłany'),
            st('done', 'Cały miesiąc na obu serwerach testowych'),
            st('done', 'Test odtworzenia kopii w ostatnich 40 dniach'),
            st('todo', 'Konto firmy zostaje po odejściu z biura'),
            st('todo', 'Wypowiedzenie umowy z biurem'),
            st('todo', 'Po odejściu: unieważnij certyfikat biura w KSeF'),
            st(
              '31.12–5.01',
              'Spis z natury na 31 grudnia 2026',
              from: '2026-12-31',
              due: '2027-01-05',
            ),
            st('od 1.01', 'Nowe konto firmowe', from: '2027-01-01'),
            st(
              '1.01–22.02',
              'Forma opodatkowania w 2027: ryczałt',
              from: '2027-01-01',
              due: '2027-02-22',
            ),
            st(
              '15.02–1.03',
              'PIT-11 za 2026',
              from: '2027-02-15',
              due: '2027-03-01',
            ),
            st(
              '15.02–30.04',
              'PIT-36 za 2026, część 2 z 3: zaliczki i odliczenia',
              from: '2027-02-15',
              due: '2027-04-30',
            ),
            st('od 1.03', 'Wypowiedzenie umowy z biurem', from: '2027-03-01'),
            st(
              'od 1.04',
              'Po odejściu: unieważnij certyfikat biura w KSeF',
              from: '2027-04-01',
            ),
          ],
          'warnings': <String>[],
          'source': '',
        });
    }
    final copy = http.Request(req.method, req.url)
      ..headers.addAll(req.headers)
      ..bodyBytes = req.bodyBytes;
    return await http.Response.fromStream(await super.client.send(copy));
  });
}

/// Flutter's own copy of Roboto (Android's font) and the icons, so text
/// wraps as on the phone; the test font's square letters wrap far sooner.
Future<bool> phoneFonts() async {
  final engine = File(Platform.resolvedExecutable).parent; // flutter_tester
  final dir = Directory('${engine.parent.parent.path}/material_fonts');
  if (!dir.existsSync()) return false;
  Future<ByteData> read(String f) async =>
      ByteData.sublistView(await File('${dir.path}/$f').readAsBytes());
  final roboto = FontLoader('Roboto');
  for (final w in ['Regular', 'Medium', 'Bold']) {
    roboto.addFont(read('Roboto-$w.ttf'));
  }
  await roboto.load();
  await (FontLoader(
    'MaterialIcons',
  )..addFont(read('MaterialIcons-Regular.otf'))).load();
  return true;
}

/// With FIT_SHOTS=dir set, each screen is saved there as a PNG to look at.
Future<void> shot(WidgetTester t, String name) async {
  final dir = Platform.environment['FIT_SHOTS'];
  if (dir == null) return;
  final box = t.renderObject<RenderRepaintBoundary>(
    find.byType(RepaintBoundary).first,
  );
  await t.runAsync(() async {
    final image = await box.toImage(pixelRatio: 1);
    final png = await image.toByteData(format: ui.ImageByteFormat.png);
    File('$dir/$name.png').writeAsBytesSync(png!.buffer.asUint8List());
  });
}

void main() {
  testWidgets('each tab fits the phone with no scrolling', (t) async {
    if (!(await t.runAsync(phoneFonts) ?? false)) return;
    t.view.physicalSize = const Size(1080, 2400);
    t.view.devicePixelRatio = 2.625;
    t.view.padding = const FakeViewPadding(
      top: 132,
      bottom: 63,
    ); // status and gesture bars
    addTearDown(t.view.reset);
    final s = FullServer()
      ..passkeys = 1
      ..signedIn = true
      ..bankMode =
          'ended' // the bank line on Start too
      ..keyMode = 'ends'; // and the KSeF key line
    await t.pumpWidget(app(s, FakePasskeys()));
    await t.pumpAndSettle();

    double tallest() {
      var most = 0.0;
      for (final st in t.stateList<ScrollableState>(find.byType(Scrollable))) {
        if (st.position.axis == Axis.vertical) {
          most = most > st.position.maxScrollExtent
              ? most
              : st.position.maxScrollExtent;
        }
      }
      return most;
    }

    for (final tab in ['Start', 'Terminy', 'Przelewy', 'Kontrola']) {
      await t.tap(
        find.descendant(of: find.byType(HomeTabs), matching: find.text(tab)),
      );
      await t.pumpAndSettle();
      await shot(t, tab);
      expect(tallest(), 0, reason: tab);
    }

    await t.tap(
      find.descendant(of: find.byType(HomeTabs), matching: find.text('Start')),
    );
    await t.pumpAndSettle();
    await t.tap(find.text('Statystyki'));
    await t.pumpAndSettle();
    await shot(t, 'Statystyki');
    expect(tallest(), 0, reason: 'Statystyki');
    for (final key in ['Porównanie', 'Przychody (4)', 'Dokumenty']) {
      await t.tap(find.text(key));
      await t.pumpAndSettle();
      await shot(t, key);
      expect(tallest(), 0, reason: key);
      await t.binding.handlePopRoute();
      await t.pumpAndSettle();
    }
    await expectWcagAaa(t);
  });
}
