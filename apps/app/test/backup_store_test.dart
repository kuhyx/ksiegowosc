// Where the phone keeps its backup copy: the Android store against a fake
// channel and a temp folder, and the PC page's store, which keeps nothing.
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/backup_copy.dart';
import 'package:ksiegowosc_app/backup_copy_native.dart' as native;
import 'package:ksiegowosc_app/backup_copy_web.dart' as web;

const channel = MethodChannel('ksiegowosc/backup');
const pack = '20261207T013000Z.tar.zst.age';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  late Directory tmp;

  setUp(() => tmp = Directory.systemTemp.createTempSync('ks-packs-'));
  tearDown(() {
    messenger.setMockMethodCallHandler(channel, null);
    tmp.deleteSync(recursive: true);
  });

  test('Android: save, list, read, delete in the folder it names', () async {
    final dir = '${tmp.path}/Documents/ksiegowosc';
    messenger.setMockMethodCallHandler(channel, (call) async {
      return switch (call.method) {
        'dir' => dir,
        'unmetered' => true,
        _ => throw MissingPluginException(),
      };
    });
    final s = platformPackStore();
    expect(s.supported, isFalse); // this VM is not Android
    expect(await s.unmetered(), isTrue);
    expect(await s.where(), dir);
    expect(await s.names(), isEmpty);

    await s.save(
      pack,
      Stream.fromIterable([
        [1, 2],
        [3],
      ]),
    );
    File('$dir/half.age.partial').writeAsBytesSync([9]);
    expect(await s.names(), [pack]);
    expect(await s.read(pack), [1, 2, 3]);
    expect(await s.read('none.age'), isNull);
    await s.delete(pack);
    await s.delete(pack); // already gone: nothing to do
    expect(await s.names(), isEmpty);
  });

  test('Android: a broken download leaves only the .partial', () async {
    final dir = tmp.path;
    messenger.setMockMethodCallHandler(channel, (call) async => dir);
    final s = native.PlatformPackStore();
    await expectLater(
      s.save(pack, Stream.error(StateError('cut'))),
      throwsA(isA<StateError>().having((e) => e.message, 'message', 'cut')),
    );
    expect(File('$dir/$pack.partial').existsSync(), isTrue);
    expect(File('$dir/$pack').existsSync(), isFalse);
  });

  test('Android says nothing: metered, and no folder', () async {
    messenger.setMockMethodCallHandler(channel, (call) async => null);
    final s = native.PlatformPackStore();
    expect(await s.unmetered(), isFalse);
    await expectLater(s.names(), throwsStateError);
  });

  test('the PC page keeps no copy', () async {
    final s = web.PlatformPackStore();
    expect(s.supported, isFalse);
    expect(await s.unmetered(), isFalse);
    expect(await s.names(), isEmpty);
    await s.save(pack, Stream.value([1]));
    await s.delete(pack);
    expect(await s.read(pack), isNull);
    expect(await s.where(), '');
  });
}
