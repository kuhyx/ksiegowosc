// The entry point: which server each build calls. The phone build runs
// against a fake client (package:http's runWithClient), never the real name.
import 'dart:convert';

import 'package:design_system/testing.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/main.dart' as entry;

void main() {
  test('the PC page calls its own origin; the phone its public name', () {
    final pc = entry.platformApi(
      web: true,
      page: Uri.parse('http://localhost:8787/app/?tab=1#top'),
    );
    expect(pc.base.origin, 'http://localhost:8787');
    expect(pc.base.path, '/');
    expect(pc.native, isFalse);
    expect(entry.platformApi(web: true).native, isFalse);
    final phone = entry.platformApi(web: false);
    expect(phone.base.origin, 'https://books.example.com');
    expect(phone.native, isTrue);
    expect(entry.buildApp(web: true).api.native, isFalse);
  });

  testWidgets('main: the phone build asks its server who is signed in', (
    t,
  ) async {
    // Session.kt: no session kept from an earlier start.
    const session = MethodChannel('ksiegowosc/session');
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          ..setMockMethodCallHandler(session, (call) async => null);
    addTearDown(() => messenger.setMockMethodCallHandler(session, null));
    // Notes.kt: no key to keep, nothing scheduled.
    const notes = MethodChannel('ksiegowosc/notes');
    messenger.setMockMethodCallHandler(notes, (call) async => null);
    addTearDown(() => messenger.setMockMethodCallHandler(notes, null));
    final seen = <Uri>[];
    final fake = MockClient((req) async {
      seen.add(req.url);
      return http.Response(
        jsonEncode({
          'signedIn': false,
          'passkeys': 1,
          'canAddFirst': false,
          'host': 'books.example.test',
        }),
        200,
      );
    });
    http.runWithClient(entry.main, () => fake);
    // runApp's warm-up frame keeps the clock of the tests run before this one
    // in the same program.
    t.binding.resetEpoch();
    await t.pumpAndSettle();
    expect(seen.single.host, 'books.example.com');
    expect(seen.single.path, '/api/auth/status');
    expect(find.text('Nieobsługiwane'), findsOneWidget);
    await expectWcagAaa(t);
  });
}
