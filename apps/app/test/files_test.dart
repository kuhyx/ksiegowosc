// "Dokumenty firmy": the list by folder, each kind of file shown, a file
// sent from the phone.
import 'dart:convert';
import 'dart:io';

import 'package:design_system/design_system.dart';
import 'package:design_system/testing.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/file_save.dart';
import 'package:ksiegowosc_app/file_save_native.dart' as native;
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/ui/files_screen.dart';
import 'package:material_ui/material_ui.dart';

/// A 1x1 PNG.
final Uint8List png = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGA'
  'WjR9awAAAABJRU5ErkJggg==',
);

Map<String, Object?> file(String folder, String name, {int? pages}) => {
  'folder': folder,
  'label': folder == 'zus' ? 'ZUS' : 'Firma',
  'name': name,
  'size': 2048,
  'date': '2026-12-01',
  'pages': ?pages,
};

class FakePicker implements FilePicker {
  Picked? next;
  Exception? error;

  @override
  bool get supported => true;

  @override
  Future<Picked?> pick() async {
    if (error != null) throw error!;
    return next;
  }
}

/// The server's three file routes; [list] is what GET /api/files gives,
/// [folders] the order it names (none: an older server).
class FilesServer {
  List<Map<String, Object?>> list = [];
  List<String>? folders;
  int listStatus = 200;
  final uploads = <String>[];
  final pages = <String>[];

  late final api = Api(
    Uri.parse('http://localhost:8787'),
    client: MockClient((req) async {
      final p = req.url.path;
      if (req.method == 'POST') {
        uploads.add(
          '${req.url.queryParameters['name']}:${req.bodyBytes.length}',
        );
        if (req.url.queryParameters['name'] == 'zly.pdf') {
          return http.Response('no', 500);
        }
        return http.Response(jsonEncode({'name': 'telefon-1.pdf'}), 200);
      }
      if (p == '/api/files') {
        return http.Response(
          jsonEncode({
            'files': list,
            if (folders != null)
              'folders': [
                for (final f in folders!) {'folder': f, 'label': f},
              ],
          }),
          listStatus,
        );
      }
      if (p.contains('/page/')) pages.add(p);
      if (p.endsWith('zly.pdf/page/2')) return http.Response('no', 500);
      if (p.endsWith('stary.png')) {
        await Future<void>.delayed(const Duration(seconds: 1));
      }
      if (p.endsWith('.png') || p.contains('/page/')) {
        return http.Response.bytes(png, 200);
      }
      if (p.endsWith('.txt')) {
        return http.Response.bytes(utf8.encode('Zażółć'), 200);
      }
      return http.Response('gone', 404);
    }),
  );
}

Future<void> show(WidgetTester t, Widget w) async {
  await t.pumpWidget(const SizedBox());
  t.view.physicalSize = const Size(1000, 2000);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(MaterialApp(theme: buildDarkTheme(), home: w));
  await t.pumpAndSettle();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  saving();

  test('a file: its kind, its path, its size', () {
    final f = FirmFile.fromJson(file('zus', 'a b.PDF', pages: 2));
    expect(f.ext, 'pdf');
    expect(f.path(), '/api/files/zus/a%20b.PDF');
    expect(f.path(2), '/api/files/zus/a%20b.PDF/page/2');
    expect(FirmFile.fromJson(file('firma', 'x.jpg')).image, isTrue);
    expect(FirmFile.fromJson(file('firma', 'x.csv')).text, isTrue);
    expect(FirmFile.fromJson(file('firma', 'README')).ext, '');
    final deep = FirmFile.fromJson(file('koszty', '2026-11_x/f a.pdf'));
    expect(deep.base, 'f a.pdf');
    expect(deep.dir, '2026-11_x');
    expect(deep.path(), '/api/files/koszty/2026-11_x%2Ff%20a.pdf');
    expect(FirmFile.fromJson(file('firma', 'a.pdf')).dir, '');
    expect([1, 2, 4, 5, 12, 14, 22, 25, 112].map(filesCount), [
      '1 plik',
      '2 pliki',
      '4 pliki',
      '5 plików',
      '12 plików',
      '14 plików',
      '22 pliki',
      '25 plików',
      '112 plików',
    ]);
    expect(sizeLabel(10), '10 B');
    expect(sizeLabel(2048), '2 KB');
    expect(sizeLabel(3 * 1024 * 1024), '3.0 MB');
  });

  test("Android's chooser over the channel", () async {
    const channel = MethodChannel('ksiegowosc/files');
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    Map<String, Object?>? answer;
    messenger.setMockMethodCallHandler(channel, (call) async {
      expect(call.method, 'pick');
      return answer;
    });
    addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
    final p = FilePicker(android: true);
    expect(p.supported, isTrue);
    expect(FilePicker(android: false).supported, isFalse);
    expect(FilePicker().supported, isTrue); // tests run as Android
    expect(await p.pick(), isNull);
    answer = {
      'name': 'a.pdf',
      'bytes': Uint8List.fromList([1, 2]),
    };
    final got = await p.pick();
    expect(got!.name, 'a.pdf');
    expect(got.bytes, [1, 2]);
  });

  testWidgets('no files yet; a failed list', (t) async {
    final s = FilesServer();
    await show(t, FilesScreen(api: s.api, onSignedOut: () {}));
    expect(find.text('Pusto'), findsOneWidget);
    expect(find.text('Wyślij'), findsOneWidget);

    final bad = FilesServer()..listStatus = 500;
    await show(t, FilesScreen(api: bad.api, onSignedOut: () {}));
    expect(find.text('Błąd'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('the list by folder; a PDF page by page, a picture, text', (
    t,
  ) async {
    final s = FilesServer()
      ..list = [
        file('firma', 'umowa.pdf', pages: 2),
        file('firma', 'logo.png'),
        file('zus', 'notka.txt'),
        file('zus', 'dane.bin'),
        file('zus', 'stary.png'),
      ];
    await show(
      t,
      FilesScreen(api: s.api, onSignedOut: () {}, picker: FakePicker()),
    );
    expect(find.text('Firma'), findsOneWidget);
    expect(find.text('ZUS'), findsOneWidget);
    expect(find.text('3 pliki'), findsOneWidget);
    expect(find.text('umowa.pdf'), findsNothing); // folded
    await t.tap(find.text('Firma'));
    await t.tap(find.text('ZUS'));
    await t.pumpAndSettle();
    expect(find.text('2026-12-01 · 2 KB · stron: 2'), findsOneWidget);

    await t.tap(find.text('umowa.pdf'));
    await t.pumpAndSettle();
    expect(find.text('Strona 1 z 2'), findsOneWidget);
    await t.tap(find.byTooltip('Następna'));
    await t.pumpAndSettle();
    expect(find.text('Strona 2 z 2'), findsOneWidget);
    await t.tap(find.byTooltip('Poprzednia'));
    await t.pumpAndSettle();
    expect(s.pages, [
      '/api/files/firma/umowa.pdf/page/1',
      '/api/files/firma/umowa.pdf/page/2', // fetched ahead, then kept
    ]);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.text('logo.png'));
    await t.pumpAndSettle();
    expect(find.byType(Image), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.text('notka.txt'));
    await t.pumpAndSettle();
    expect(find.text('Zażółć'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.text('dane.bin'));
    await t.pumpAndSettle();
    expect(find.byIcon(Icons.visibility_off), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();

    await t.tap(find.text('stary.png'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 100));
    expect(find.byType(AppProgress), findsOneWidget);
    await t.pumpAndSettle();
    expect(
      find.textContaining('Błąd'),
      findsNothing,
    ); // a png: the server has it
    await expectWcagAaa(t);
  });

  testWidgets('a page that fails is asked again when you turn to it', (
    t,
  ) async {
    final s = FilesServer()..list = [file('firma', 'zly.pdf', pages: 2)];
    await show(t, FilesScreen(api: s.api, onSignedOut: () {}));
    await t.tap(find.text('zly.pdf'));
    await t.pumpAndSettle();
    expect(find.text('Strona 1 z 2'), findsOneWidget);
    expect(s.pages, [
      '/api/files/firma/zly.pdf/page/1',
      '/api/files/firma/zly.pdf/page/2', // ahead: failed, quietly
    ]);
    await t.tap(find.byTooltip('Następna'));
    await t.pumpAndSettle();
    expect(s.pages, hasLength(3));
    expect(find.textContaining('Błąd'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets("folders in the server's order; a subfolder under the name", (
    t,
  ) async {
    final s = FilesServer()
      ..folders = ['zus', 'firma']
      ..list = [
        file('firma', 'a.pdf'),
        file('inne', 'c.pdf'),
        file('zus', 'sub/b.pdf'),
        file('firma', 'd.pdf'),
      ];
    final got = await s.api.files();
    expect(got.map((f) => f.name), ['sub/b.pdf', 'a.pdf', 'd.pdf', 'c.pdf']);
    s.list = [file('zus', 'sub/b.pdf')];
    await show(t, FilesScreen(api: s.api, onSignedOut: () {}));
    expect(find.text('b.pdf'), findsOneWidget); // the only folder is open
    expect(find.text('sub · 2026-12-01 · 2 KB'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('a file that is gone says so', (t) async {
    final gone = FilesServer()..list = [file('firma', 'x.json')];
    await show(t, FilesScreen(api: gone.api, onSignedOut: () {}));
    await t.tap(find.text('x.json'));
    await t.pumpAndSettle();
    expect(find.textContaining('Błąd: HTTP 404'), findsOneWidget);
    await expectWcagAaa(t);
  });

  testWidgets('sending a file from the phone', (t) async {
    final s = FilesServer();
    final picker = FakePicker();
    await show(t, FilesScreen(api: s.api, onSignedOut: () {}, picker: picker));

    await expectWcagAaa(t);
    await t.tap(find.text('Wyślij')); // backed out
    await t.pumpAndSettle();
    expect(s.uploads, isEmpty);
    expect(find.byType(SnackBar), findsNothing);

    picker.next = (name: 'skan.pdf', bytes: Uint8List(3));
    await t.tap(find.text('Wyślij'));
    await t.pumpAndSettle();
    expect(s.uploads, ['skan.pdf:3']);
    expect(find.text('Zapisano: telefon-1.pdf'), findsOneWidget);

    picker.next = (name: 'zly.pdf', bytes: Uint8List(1));
    await t.tap(find.text('Wyślij'));
    await t.pumpAndSettle();
    expect(find.textContaining('Niewysłane'), findsOneWidget);

    picker.next = (name: 'duzy.pdf', bytes: Uint8List(maxUpload + 1));
    await t.tap(find.text('Wyślij'));
    await t.pumpAndSettle();
    expect(s.uploads, hasLength(2));
    expect(find.text('Odrzucono: >20 MB'), findsWidgets);

    picker.error = PlatformException(code: 'x', message: 'nie');
    await t.tap(find.text('Wyślij'));
    await t.pumpAndSettle();
    expect(find.textContaining('Niewysłane'), findsWidgets);
    await expectWcagAaa(t);
  });
}

class FakeSaver implements FileSaver {
  final saved = <String>[];
  bool fail = false;

  @override
  bool get supported => true;

  @override
  Future<String> save(FirmFile f, Fetch fetch) async {
    if (fail) throw StateError('pełny dysk');
    saved.add('${savedName(f)}:${(await fetch(f.path())).length}');
    return 'Zapisano ${savedName(f)}';
  }
}

void saving() {
  testWidgets('saving a file: where it went, or why not', (t) async {
    final s = FilesServer()..list = [file('firma', '2026-10/notka.txt')];
    final saver = FakeSaver();
    await show(t, FilesScreen(api: s.api, onSignedOut: () {}, saver: saver));
    await t.tap(find.text('notka.txt'));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Zapisz'));
    await t.pumpAndSettle();
    expect(saver.saved, ['2026-10_notka.txt:${utf8.encode('Zażółć').length}']);
    expect(find.text('Zapisano 2026-10_notka.txt'), findsOneWidget);
    saver.fail = true;
    await t.tap(find.byTooltip('Zapisz'));
    await t.pumpAndSettle();
    expect(find.textContaining('Niezapisane: Bad state: pełny'), findsOne);
    await expectWcagAaa(t);
  });

  testWidgets('no key where the app cannot save (the VM is no phone)', (
    t,
  ) async {
    final s = FilesServer()..list = [file('firma', 'notka.txt')];
    await show(t, FilesScreen(api: s.api, onSignedOut: () {}));
    await t.tap(find.text('notka.txt'));
    await t.pumpAndSettle();
    expect(find.byTooltip('Zapisz'), findsNothing);
    await expectWcagAaa(t);
  });

  test('the Linux app: into Downloads', () async {
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    final tmp = Directory.systemTemp.createTempSync('ks-save-');
    addTearDown(() {
      debugDefaultTargetPlatformOverride = null;
      tmp.deleteSync(recursive: true);
    });
    expect(platformFileSaver().supported, isTrue);
    final f = FirmFile.fromJson(file('firma', '2026-10/upo.xml'));
    final asked = <List<String>>[];
    final saver = native.PlatformFileSaver(
      run: (program, args) async {
        asked.add([program, ...args]);
        return ProcessResult(1, 0, '${tmp.path}\n', '');
      },
    );
    final line = await saver.save(f, (p) async => [1, 2, 3]);
    expect(asked, [
      ['xdg-user-dir', 'DOWNLOAD'],
    ]);
    expect(line, 'Zapisano: ${tmp.path}/2026-10_upo.xml');
    expect(File('${tmp.path}/2026-10_upo.xml').readAsBytesSync(), [1, 2, 3]);
  });

  test('Android: into Dokumenty in the folder it names', () async {
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    const channel = MethodChannel('ksiegowosc/backup');
    final tmp = Directory.systemTemp.createTempSync('ks-save-');
    addTearDown(() {
      messenger.setMockMethodCallHandler(channel, null);
      tmp.deleteSync(recursive: true);
    });
    final f = FirmFile.fromJson(file('firma', '2026-10/upo.xml'));
    messenger.setMockMethodCallHandler(channel, (call) async => null);
    await expectLater(
      platformFileSaver().save(f, (p) async => [1]),
      throwsStateError,
    );
    messenger.setMockMethodCallHandler(channel, (call) async => tmp.path);
    final paths = <String>[];
    final line = await native.PlatformFileSaver().save(f, (p) async {
      paths.add(p);
      return [1, 2, 3];
    });
    final out = '${tmp.path}/Dokumenty/2026-10_upo.xml';
    expect(line, 'Zapisano: $out');
    expect(paths, ['/api/files/firma/2026-10%2Fupo.xml']);
    expect(File(out).readAsBytesSync(), [1, 2, 3]);
  });
}
