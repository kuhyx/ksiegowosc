// mail.dart: the e-mail a step opens, its mailto: link, and the channel.
import 'dart:typed_data';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/mail.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final m = StepMail.fromJson({
    'to': 'ksiegowa@example.com',
    'subject': 'Spis z natury 2026',
    'text': 'Dzień dobry,\nza 100%',
    'attach': {'folder': 'firma', 'file': 'spis z natury.pdf'},
  });

  test('fromJson and the mailto: link', () {
    expect(m.attach, '/api/files/firma/spis%20z%20natury.pdf');
    expect(m.name, 'spis z natury.pdf');
    expect(
      '${m.mailto}',
      'mailto:ksiegowa@example.com?subject=Spis%20z%20natury%202026'
          '&body=Dzie%C5%84%20dobry%2C%0Aza%20100%25',
    );
    final bare = StepMail.fromJson(const {'to': 'a@b.pl'});
    expect([bare.attach, bare.name, bare.subject], [null, null, 'null']);
  });

  test('openMail: the phone opens it, or says it can not; the web page '
      'opens the link', () async {
    final m2 =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    const open = MethodChannel('ksiegowosc/open');
    final calls = <MethodCall>[];
    Object? answer = true;
    m2.setMockMethodCallHandler(open, (c) async {
      calls.add(c);
      if (answer is PlatformException) throw answer!;
      return answer;
    });
    final pdf = Uint8List.fromList([1, 2]);
    expect(await openMail(m, pdf), isTrue);
    expect(calls.single.method, 'mail');
    expect(calls.single.arguments, {
      'to': 'ksiegowa@example.com',
      'subject': 'Spis z natury 2026',
      'text': 'Dzień dobry,\nza 100%',
      'name': 'spis z natury.pdf',
      'bytes': pdf,
    });
    answer = null;
    expect(await openMail(m, null), isFalse);
    answer = PlatformException(code: 'x');
    expect(await openMail(m, null), isFalse);

    m2.setMockMethodCallHandler(open, null);
    final launched = <MethodCall>[];
    const ul = MethodChannel('plugins.flutter.io/url_launcher');
    m2.setMockMethodCallHandler(ul, (c) async {
      launched.add(c);
      return true;
    });
    addTearDown(() => m2.setMockMethodCallHandler(ul, null));
    expect(await openMail(m, pdf), isTrue);
    expect((launched.single.arguments as Map)['url'], startsWith('mailto:'));
  });
}
