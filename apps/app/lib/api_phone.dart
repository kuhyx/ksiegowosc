part of 'api.dart';

/// What the phone's Zapytaj needs of the server (docs/agent.md).
extension PhoneApi on Api {
  /// Whether the server answers now; else [ApiException.unreachable]. Short,
  /// so a question goes to the phone soon when the PC is off.
  Future<void> ping() async {
    final r = await _raw(
      () => _http
          .get(base.resolve('/api/health'), headers: _session())
          .timeout(const Duration(seconds: 5)),
    );
    if (Copy.gateway(r.statusCode, Copy.mapOf(r.body))) throw kept.none();
    await kept.reached(r.statusCode);
  }

  /// The copy of the legal library the server offers now; null when it has
  /// none.
  Future<({String sha256, int size})?> legalInfo() async {
    try {
      final j = await _send('/api/legal');
      return (sha256: '${j['sha256']}', size: (j['size']! as num).toInt());
    } on ApiException catch (e) {
      if (e.status == 404) return null;
      rethrow;
    }
  }

  /// That copy's bytes.
  Future<Stream<List<int>>> legalFile(String sha256) async {
    final req = http.Request('GET', base.resolve('/api/legal/$sha256'))
      ..headers.addAll(_session());
    final http.StreamedResponse r;
    try {
      r = await _http.send(req);
    } on Exception {
      throw kept.none();
    }
    if (r.statusCode >= 400) {
      throw ApiException(r.statusCode, 'HTTP ${r.statusCode}');
    }
    return r.stream;
  }
}
