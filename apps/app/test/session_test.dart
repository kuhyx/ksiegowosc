// The session kept across starts of the app (Session.kt over a channel), and
// the demo build: its DEBUG band and its sign-in with no passkey.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/ui/home_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_server.dart';

class MemStore implements CookieStore {
  String? kept;
  final writes = <String?>[];

  @override
  Future<String?> read() async => kept;

  @override
  Future<void> write(String? cookie) async {
    writes.add(cookie);
    kept = cookie;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    "the channel store: Session.kt's answers; no channel keeps nothing",
    () async {
      const channel = MethodChannel('ksiegowosc/session');
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      final calls = <MethodCall>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call);
        return call.method == 'get' ? 'ks_sid=old' : null;
      });
      final store = ChannelCookieStore();
      expect(await store.read(), 'ks_sid=old');
      await store.write('ks_sid=new');
      expect(calls.last.arguments, {'cookie': 'ks_sid=new'});
      messenger.setMockMethodCallHandler(channel, null);
      expect(await store.read(), isNull);
      await store.write(null); // no throw
    },
  );

  test(
    'the phone keeps its cookie: a new start sends it, sign-out drops it',
    () async {
      final store = MemStore();
      final sent = <String?>[];
      final client = MockClient((req) async {
        sent.add(req.headers['cookie']);
        if (req.url.path == '/api/auth/logout') {
          return http.Response(
            '{}',
            200,
            headers: {'set-cookie': 'ks_sid=; Max-Age=0'},
          );
        }
        return http.Response(
          '{"ok":true}',
          200,
          headers: {'set-cookie': 'ks_sid=t1; HttpOnly'},
        );
      });
      final base = Uri.parse('https://books.example.test');
      final first = Api(base, client: client, native: true, store: store);
      await first.restore();
      await first.demoSignIn();
      expect(store.kept, 'ks_sid=t1');

      final again = Api(base, client: client, native: true, store: store);
      await again.restore();
      await again.logout();
      expect(sent.last, 'ks_sid=t1'); // the restart still had the session
      expect(store.writes.last, isNull);

      final web = Api(
        base,
        client: client,
        store: store,
      ); // the PC page: the browser keeps it
      store.kept = 'ks_sid=x';
      await web.restore();
      await web.logout();
      expect(sent.last, isNull);
    },
  );

  testWidgets(
    'the demo build: a DEBUG band and title, a sign-in with no passkey',
    (t) async {
      final s = FakeServer()..passkeys = 1;
      await t.pumpWidget(app(s, FakePasskeys(), demo: true));
      await t.pumpAndSettle();
      expect(
        find.byWidgetPredicate((w) => w is Banner && w.message == 'DEBUG'),
        findsOneWidget,
      );
      expect(
        t.widget<MaterialApp>(find.byType(MaterialApp)).title,
        'DEBUG ONLY',
      );
      expect(
        find.textContaining('DEBUG ONLY: tylko do testów'),
        findsOneWidget,
      );
      expect(find.text('Zaloguj passkeyem'), findsNothing);
      await t.tap(find.text('Zaloguj do wersji demo'));
      await t.pumpAndSettle();
      expect(s.signedIn, isTrue);
      expect(find.byType(HomeTabs), findsOneWidget);
    },
  );
}
