// Where the phone keeps its copy (offline_native.dart): a folder, files
// written whole, the oldest trimmed; the folder and the network from
// Android; and the PC page's stand-ins (offline_web.dart).
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/offline_native.dart';
import 'package:ksiegowosc_app/offline_web.dart' as web;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  late Directory tmp;

  setUp(() => tmp = Directory.systemTemp.createTempSync('offline'));
  tearDown(() => tmp.deleteSync(recursive: true));

  test('DirStore: write, read, names, delete, clear, trim', () async {
    final s = DirStore(() async => Directory('${tmp.path}/copy'));
    expect(await s.read('get/a'), isNull);
    expect(await s.names('get'), isEmpty);
    await s.write('get/a', [1, 2]);
    await s.write('get/b', [3, 4, 5]);
    File('${tmp.path}/copy/get/c.part').writeAsBytesSync([9]);
    expect(await s.read('get/a'), [1, 2]);
    expect((await s.names('get'))..sort(), ['get/a', 'get/b']);
    await s.delete('get/a');
    await s.delete('get/a');
    expect(await s.names('get'), ['get/b']);
    // The oldest go first, till the folder is under the bytes given.
    await s.write('bin/old', List.filled(10, 0));
    File('${tmp.path}/copy/bin/old').setLastModifiedSync(DateTime(2020));
    await s.write('bin/new', List.filled(10, 0));
    await s.trim('bin', 15);
    expect(await s.names('bin'), ['bin/new']);
    await s.trim('bin', 15);
    await s.trim('none', 1);
    await s.clear('bin');
    await s.clear('bin');
    expect(await s.names('bin'), isEmpty);
  });

  test(
    'two writes of one name at once: both end, the later one stays',
    () async {
      // Two stores on one folder, as when the app's side is opened twice.
      DirStore store() => DirStore(() async => Directory('${tmp.path}/copy'));
      final (a, b) = (store(), store());
      await a.write('bin/x', [0]);
      await b.write('bin/x', [0]);
      await Future.wait([
        for (var i = 1; i <= 20; i++)
          (i.isEven ? a : b).write('bin/x', List.filled(5000, i)),
      ]);
      expect(await a.read('bin/x'), List.filled(5000, 20));
      expect(Directory('${tmp.path}/copy/bin').listSync().map((f) => f.path), [
        '${tmp.path}/copy/bin/x',
      ]);
      // One that fails (a folder has the name) does not stop the next.
      final inWay = Directory('${tmp.path}/copy/bin/y')..createSync();
      final fails = a.write('bin/y', [1]);
      await expectLater(fails, throwsA(isA<FileSystemException>()));
      inWay.deleteSync();
      await b.write('bin/y', [2]);
      expect(await a.read('bin/y'), [2]);
    },
  );

  test('the folder from Session.kt; none off Android', () async {
    const session = MethodChannel('ksiegowosc/session');
    String? dir = '${tmp.path}/from-android';
    messenger.setMockMethodCallHandler(
      session,
      (c) async => c.method == 'dir' ? dir : null,
    );
    addTearDown(() => messenger.setMockMethodCallHandler(session, null));
    expect(platformCopy(android: false), isNull);
    expect(platformCopy(), isNull); // the tests run on the PC
    final s = platformCopy(android: true)!;
    await s.write('out/x.json', [1]);
    expect(File('$dir/out/x.json').existsSync(), isTrue);
    dir = null;
    await expectLater(
      platformCopy(android: true)!.read('x'),
      throwsA(isA<StateError>()),
    );
  });

  test("the client: its own on Android, else package:http's", () {
    final fake = MockClient((_) async => http.Response('', 200));
    http.runWithClient(() {
      expect(platformClient(android: true), isA<IOClient>());
      expect(platformClient(), same(fake));
    }, () => fake);
  });

  test('the network: as Android says, or null', () async {
    const backup = MethodChannel('ksiegowosc/backup');
    Object? answer = false;
    messenger.setMockMethodCallHandler(backup, (c) async {
      if (answer is Exception) throw answer;
      return answer;
    });
    addTearDown(() => messenger.setMockMethodCallHandler(backup, null));
    expect(await phoneNetwork(), isFalse);
    answer = PlatformException(code: 'x');
    expect(await phoneNetwork(), isNull);
    messenger.setMockMethodCallHandler(backup, null);
    expect(await phoneNetwork(), isNull);
  });

  test('the page on the PC: no copy, the usual client, no network', () async {
    expect(web.platformCopy(android: true), isNull);
    expect(web.platformClient(), isNotNull);
    expect(await web.phoneNetwork(), isNull);
  });
}
