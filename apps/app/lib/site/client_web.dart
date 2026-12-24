import 'dart:js_interop';

import 'package:http/http.dart' as http;

@JS('ksiegowoscFetch')
external JSFunction? get _ready;

@JS('ksiegowoscFetch')
external JSPromise<_Answer> _fetch(
  String method,
  String path,
  JSUint8Array? body,
  String type,
);

extension type _Answer(JSObject _) implements JSObject {
  external int get status;
  external String get type;
  external JSUint8Array get body;
}

/// Sends each request to the server in the page (apps/server/site/server.ts).
http.Client siteClient() => _SiteClient();

class _SiteClient extends http.BaseClient {
  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final body = await request.finalize().toBytes();
    // server.js is a module of its own: it may still be loading.
    while (_ready == null) {
      await Future<void>.delayed(const Duration(milliseconds: 30));
    }
    final url = request.url;
    final answer = await _fetch(
      request.method,
      url.hasQuery ? '${url.path}?${url.query}' : url.path,
      body.isEmpty ? null : body.toJS,
      request.headers['content-type'] ?? '',
    ).toDart;
    return http.StreamedResponse(
      Stream.value(answer.body.toDart),
      answer.status,
      headers: {'content-type': answer.type},
      request: request,
    );
  }
}
