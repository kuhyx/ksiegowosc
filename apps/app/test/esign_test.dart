// esign.dart: the file to sign in mObywatel, and the channel (the PC's web
// page opens podpis zaufany instead).
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/esign.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final e = StepEsign.fromJson(const {
    'folder': 'firma',
    'file': 'spis z natury.pdf',
    'open': 'mobywatel://eqsig',
    'web': 'https://moj.gov.pl/podpis',
  });

  test('fromJson', () {
    expect(
      [e.folder, e.file, e.name, e.open, e.web],
      [
        'firma',
        '/api/files/firma/spis%20z%20natury.pdf',
        'spis z natury.pdf',
        'mobywatel://eqsig',
        'https://moj.gov.pl/podpis',
      ],
    );
  });

  test('openEsign: the phone saves it and opens mObywatel, or says it can '
      'not; the web page opens podpis zaufany', () async {
    final m = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    const open = MethodChannel('ksiegowosc/open');
    final calls = <MethodCall>[];
    Object? answer = true;
    m.setMockMethodCallHandler(open, (c) async {
      calls.add(c);
      if (answer case final PlatformException p) throw p;
      return answer;
    });
    final pdf = Uint8List.fromList([1, 2]);
    expect(await openEsign(e, pdf), isTrue);
    expect(calls.single.method, 'esign');
    expect(calls.single.arguments, {
      'name': 'spis z natury.pdf',
      'bytes': pdf,
      'open': 'mobywatel://eqsig',
    });
    answer = null;
    expect(await openEsign(e, pdf), isFalse);
    answer = PlatformException(code: 'x');
    expect(await openEsign(e, pdf), isFalse);

    m.setMockMethodCallHandler(open, null);
    final launched = <MethodCall>[];
    const ul = MethodChannel('plugins.flutter.io/url_launcher');
    m.setMockMethodCallHandler(ul, (c) async {
      launched.add(c);
      return true;
    });
    addTearDown(() => m.setMockMethodCallHandler(ul, null));
    expect(await openEsign(e, pdf), isTrue);
    expect((launched.single.arguments as Map)['url'], e.web);
  });
}
