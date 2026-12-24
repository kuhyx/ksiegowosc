@TestOn('browser')
library;

import 'dart:js_interop';
import 'dart:js_interop_unsafe';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/site/client_web.dart';

extension type _Answer._(JSObject _) implements JSObject {
  external factory _Answer({int status, String type, JSUint8Array body});
}

void main() {
  test('each request goes to the function of the page', () async {
    final asked = <String>[];
    final client = siteClient();
    // server.js loads after the app: the first request waits for it.
    Future<void>.delayed(const Duration(milliseconds: 80), () {
      globalContext['ksiegowoscFetch'] =
          ((String method, String path, JSUint8Array? body, String type) {
            asked.add('$method $path ${body?.toDart.length} $type');
            return Future.value(
              _Answer(
                status: 201,
                type: 'application/json',
                body: Uint8List.fromList('{}'.codeUnits).toJS,
              ),
            ).toJS;
          }).toJS;
    });
    final got = await client.get(Uri.parse('http://x/api/a?b=1'));
    expect((got.statusCode, got.body), (201, '{}'));
    await client.post(Uri.parse('http://x/api/c'), body: 'xy');
    expect(asked, [
      'GET /api/a?b=1 null ',
      'POST /api/c 2 text/plain; charset=utf-8',
    ]);
  });
}
