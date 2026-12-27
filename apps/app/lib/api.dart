/// The client for apps/server. On the PC the page comes from the server
/// itself, so calls go to the same origin and the browser keeps the session
/// cookie. The Android app calls the PC's public name and keeps the
/// cookie itself.
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:ksiegowosc_app/bank_link.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/due.dart';
import 'package:ksiegowosc_app/files.dart';
import 'package:ksiegowosc_app/firm.dart';
import 'package:ksiegowosc_app/forms.dart';
import 'package:ksiegowosc_app/ksef_key.dart';
import 'package:ksiegowosc_app/official_checks.dart';
import 'package:ksiegowosc_app/official_fill.dart';
import 'package:ksiegowosc_app/offline.dart';
import 'package:ksiegowosc_app/outbox.dart';
import 'package:ksiegowosc_app/screens.dart';
import 'package:ksiegowosc_app/session.dart';
import 'package:ksiegowosc_app/taxes.dart';

export 'package:ksiegowosc_app/session.dart';

part 'api_phone.dart';

/// A call failed; [status] 401 means the session is gone.
class ApiException implements Exception {
  const new(this.status, this.message);

  final int status;
  final String message;

  bool get signedOut => status == 401;

  /// No answer from the server: no network, the PC off, or the server down
  /// behind the reverse proxy (offline.dart).
  bool get unreachable => status == 0;

  @override
  String toString() => message;
}

class Api {
  new(
    this.base, {
    http.Client? client,
    this.native = false,
    this.store,
    OfflineStore? copy,
    Future<bool?> Function()? network,
    DateTime Function()? clock,
  }) : _http = client ?? http.Client(),
       kept = Copy(
         copy,
         fail: (m) => ApiException(0, m),
         network: network,
         clock: clock,
       );

  /// Keeps the cookie across starts of the app (native only); null: memory.
  final CookieStore? store;

  /// The phone's copy of each answer (offline.dart).
  final Copy kept;

  /// Null while the server answers; else why the app shows its copy.
  ValueNotifier<Offline?> get offline => kept.offline;

  /// What waits on the phone for the server (outbox.dart); none on the PC.
  late final Outbox? outbox = kept.store == null
      ? null
      : Outbox(kept.store!, clock: kept.clock);

  /// A GET that takes longer has lost its way.
  static const _wait = Duration(seconds: 45);

  /// The server's origin, e.g. http://localhost:8787.
  final Uri base;
  final http.Client _http;

  /// The Android app, not a browser: it names the server's origin itself
  /// (the server's check against forged requests from other sites) and keeps
  /// the session cookie itself, in [store] when there is one.
  final bool native;
  String? _cookie;

  Future<Map<String, Object?>> _send(String path, {Object? body}) async {
    final url = base.resolve(path);
    final headers = <String, String>{
      if (body != null) 'content-type': 'application/json',
      ..._session(),
    };
    final http.Response r;
    try {
      r = body == null
          ? await _http.get(url, headers: headers).timeout(_wait)
          : await _http.post(url, headers: headers, body: jsonEncode(body));
    } on Exception {
      return await kept.answer(path, get: body == null);
    }
    if (native) _keepCookie(r.headers['set-cookie']);
    final map = Copy.mapOf(r.body);
    if (Copy.gateway(r.statusCode, map)) {
      return await kept.answer(path, get: body == null);
    }
    await kept.reached(r.statusCode);
    if (r.statusCode >= 400) {
      throw ApiException(
        r.statusCode,
        (map['error'] as String?) ?? 'HTTP ${r.statusCode}',
      );
    }
    if (body == null) await kept.keep(path, r.body);
    return map;
  }

  /// Tries the server again; true when it answered (the bar goes).
  Future<bool> retry() async {
    try {
      await _send('/api/health');
      return true;
    } on ApiException catch (e) {
      return !e.unreachable;
    }
  }

  /// Any JSON route (GET, or POST with [body]): for the step lists
  /// (steps.dart), whose paths come from the server.
  Future<Map<String, Object?>> json(String path, {Object? body}) =>
      _send(path, body: body);

  Map<String, String> _session() => {
    if (native) 'origin': base.origin,
    if (native && _cookie != null) 'cookie': _cookie!,
  };

  void _keepCookie(String? set) {
    if (set == null) return;
    final pair = set.split(';').first.trim();
    if (!pair.startsWith('ks_sid=')) return;
    final gone = pair == 'ks_sid=' || set.toLowerCase().contains('max-age=0');
    _cookie = gone ? null : pair;
    unawaited(store?.write(_cookie));
  }

  /// The cookie the last start kept, before the first call.
  Future<void> restore() async {
    if (native && _cookie == null) _cookie = await store?.read();
  }

  /// The demo server's sign-in (no passkey); the real server has no such
  /// path and answers 404.
  Future<void> demoSignIn() => _send('/api/auth/demo', body: const {});

  /// The newest backup pack on the PC, or null when there is none yet.
  /// keyCopy: the PC has the restore line locked with a passphrase too.
  Future<({String name, int size, bool keyCopy})?> backupInfo() async {
    try {
      final j = await _send('/api/backup');
      return (
        name: j['name']! as String,
        size: (j['size']! as num).toInt(),
        keyCopy: j['keyCopy'] == true,
      );
    } on ApiException catch (e) {
      if (e.status == 404) return null;
      rethrow;
    }
  }

  /// One pack (or the key copy) as a stream of bytes (backup_copy.dart).
  Future<Stream<List<int>>> backupPack(String name) async {
    final req = http.Request('GET', base.resolve('/api/backup/$name'))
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

  /// Signed out on the server: the copy goes too.
  Future<AuthStatus> status() async {
    final st = AuthStatus.fromJson(await _send('/api/auth/status'));
    if (!st.signedIn && offline.value == null) await kept.forget();
    return st;
  }

  Future<DueList> due({bool all = false}) async =>
      DueList.fromJson(await _send('/api/due?days=90${all ? '&all=1' : ''}'));

  Future<PayList> pay() async => PayList.fromJson(await _send('/api/pay'));

  /// Last month's ZUS, PIT and VAT for Start.
  Future<TaxMonth> taxes() async =>
      TaxMonth.fromJson(await _send('/api/taxes'));

  /// The year's sales and costs (this year when [year] is null).
  Future<BooksAnswer> books([int? year]) async => BooksAnswer.fromJson(
    await _send(year == null ? '/api/books' : '/api/books?year=$year'),
  );

  /// The firm's own files on the PC ("Dokumenty firmy"), folder by folder
  /// in the server's order (`folders`), newest first in each.
  Future<List<FirmFile>> files() async {
    final j = await _send('/api/files');
    final order = [
      for (final d in (j['folders'] as List<Object?>?) ?? const <Object?>[])
        '${(d! as Map<String, Object?>)['folder']}',
    ];
    final files = [
      for (final f in j['files']! as List<Object?>)
        FirmFile.fromJson(f! as Map<String, Object?>),
    ];
    int at(FirmFile f) {
      final i = order.indexOf(f.folder);
      return i < 0 ? order.length : i;
    }

    // Stable: the server's newest-first order stays inside each folder.
    final keyed = [for (final (i, f) in files.indexed) (at(f), i, f)]
      ..sort((a, b) => a.$1 != b.$1 ? a.$1 - b.$1 : a.$2 - b.$2);
    return [for (final k in keyed) k.$3];
  }

  /// One file's bytes, or one PDF page as a PNG ([FirmFile.path]).
  /// With no answer, the bytes the phone kept the last time.
  Future<Uint8List> bytes(String path) async {
    final http.Response r;
    try {
      r = await _raw(
        () => _http.get(base.resolve(path), headers: _session()).timeout(_wait),
      );
    } on ApiException {
      return await kept.bytes(path);
    }
    if (r.statusCode >= 400) {
      throw ApiException(r.statusCode, 'HTTP ${r.statusCode}');
    }
    await kept.keepBytes(path, r.bodyBytes);
    return r.bodyBytes;
  }

  /// A call whose answer is not JSON (bytes, a file sent): no answer at all,
  /// or the reverse proxy's own error, is [ApiException.unreachable]; a 401
  /// ends the copy.
  Future<http.Response> _raw(Future<http.Response> Function() call) async {
    final http.Response r;
    try {
      r = await call();
    } on Exception {
      throw kept.none();
    }
    final s = r.statusCode;
    if (s >= 502 && s <= 504 && Copy.gateway(s, Copy.mapOf(r.body))) {
      throw kept.none();
    }
    await kept.reached(s);
    return r;
  }

  /// What the server checked by itself on the state's services: the white
  /// list and each JPK_V7 at the MF gate (official_checks.dart).
  Future<List<CheckLine>> official() async =>
      officialLines(await _send('/api/official'));

  /// Your firm as the books know it: NIP, REGON, address, taxes, accounts
  /// (firm.dart), for "Moja firma".
  Future<Firm> firm() async => Firm.fromJson(await _send('/api/firm'));

  /// The PIT-36 of the year as the books stand (GET /api/pit36), in the
  /// shape of [firm]: a preview, nothing is filed.
  Future<Firm> pit36() async => Firm.fromJson(await _send('/api/pit36'));

  /// The KSeF read key's end; Start asks for a new one 14 days before.
  Future<KsefKey> ksefKey() async =>
      KsefKey.fromJson(await _send('/api/ksef/key'));

  /// Your NIP, PESEL and JPK numbers, typed into the official pages' forms
  /// on the phone (official_fill.dart); asked when such a page opens.
  Future<OfficialIds> officialIds() async =>
      OfficialIds.fromJson(await _send('/api/official/ids'));

  /// Where "Wyślij do KSeF" goes: the real KSeF (live, turned on by hand on
  /// the PC with `ksiegowosc go-live ksef`) or the KSeF test host.
  Future<({bool live, String? since})> ksef() async {
    final j = await _send('/api/invoices/ksef');
    return (live: j['live'] == true, since: j['since'] as String?);
  }

  /// The invoice a draft makes, as the client would get it, marked PREVIEW:
  /// its page as a JPEG. Nothing is sent.
  Future<Uint8List> invoicePreview(Map<String, Object?> draft) async {
    final r = await _raw(
      () => _http.post(
        base.resolve('/api/invoices/preview?png=1'),
        headers: {'content-type': 'application/json', ..._session()},
        body: jsonEncode(draft),
      ),
    );
    if (r.statusCode >= 400) {
      final e = Copy.mapOf(r.body)['error'];
      throw ApiException(
        r.statusCode,
        e is String ? e : 'HTTP ${r.statusCode}',
      );
    }
    return r.bodyBytes;
  }

  /// Sends the draft to KSeF (the real one only when it is on): the number,
  /// the KSeF number, if the PDF was made, and KSeF's own page for it.
  Future<({String number, String ksef, bool live, bool pdf, String? link})>
  sendInvoice(Map<String, Object?> draft) async {
    final j = await _send('/api/invoices', body: draft);
    return (
      number: '${j['number']}',
      ksef: '${j['ksef']}',
      live: j['live'] == true,
      pdf: j['pdf'] == true,
      link: j['link'] as String?,
    );
  }

  /// Sends a file from the phone to the PC's "Z telefonu" folder; gives the
  /// name it was saved under (a fresh one: nothing is overwritten).
  Future<String> upload(String name, Uint8List bytes) async {
    final url = base.resolve(
      Uri(path: '/api/files', queryParameters: {'name': name}).toString(),
    );
    final r = await _raw(
      () => _http.post(url, headers: _session(), body: bytes),
    );
    if (r.statusCode >= 400) {
      throw ApiException(r.statusCode, 'HTTP ${r.statusCode}');
    }
    return (jsonDecode(r.body) as Map<String, Object?>)['name']! as String;
  }

  /// The bank link: its end, and if the phone can renew it.
  Future<BankLink> bank() async => BankLink.fromJson(await _send('/api/bank'));

  /// Starts the bank's login; the address to open in the browser.
  Future<String> bankLinkUrl() async =>
      (await _send('/api/bank/link', body: const {}))['url']! as String;

  /// The firm account's last known balance.
  Future<BankBalance> balance() async =>
      BankBalance.fromJson(await _send('/api/balance'));

  /// "Co się bardziej opłaca" for [year]; sums in złoty as typed, per month
  /// or per year; a null or empty sum takes the server's default.
  Future<FormsAnswer> forms({
    int? year,
    String per = 'month',
    String? revenue,
    String? costs,
    String? social,
    double? rate,
  }) async {
    final q = <String, String>{
      'year': ?year?.toString(),
      'per': per,
      if (revenue != null && revenue.isNotEmpty) 'revenue': revenue,
      if (costs != null && costs.isNotEmpty) 'costs': costs,
      if (social != null && social.isNotEmpty) 'social': social,
      'rate': ?rate?.toString(),
    };
    return FormsAnswer.fromJson(
      await _send(Uri(path: '/api/forms', queryParameters: q).toString()),
    );
  }

  /// Asks the tax agent; [history] gives it the turns before.
  Future<Turn> ask(String question, List<Turn> history, {String? id}) async =>
      turnFromJson(
        question,
        await _send(
          '/api/ask',
          body: {
            'id': ?id,
            'question': question,
            'history': [for (final t in history) t.toJson()],
          },
        ),
      );

  /// [code] comes from a signed-in device; the first passkey on this PC
  /// needs none.
  Future<Map<String, Object?>> registerOptions({String? code}) =>
      _send('/api/auth/register/options', body: {'code': ?code});

  Future<void> registerVerify(Map<String, Object?> response) =>
      _send('/api/auth/register/verify', body: {'response': response});

  Future<Map<String, Object?>> loginOptions() =>
      _send('/api/auth/login/options', body: const {});

  Future<void> loginVerify(Map<String, Object?> response) =>
      _send('/api/auth/login/verify', body: {'response': response});

  /// The phone's copy and cookie go even when the server does not answer.
  Future<void> logout() async {
    try {
      await _send('/api/auth/logout', body: const {});
    } finally {
      await kept.forget();
      if (native && _cookie != null) _keepCookie('ks_sid=; Max-Age=0');
    }
  }

  /// A new key for this phone's background note check (lib/push.dart).
  Future<String> notePhone() async =>
      (await _send('/api/note/phone', body: const {}))['key']! as String;

  Future<DeviceCode> deviceCode() async {
    final j = await _send('/api/auth/code', body: const {});
    return DeviceCode(
      j['code']! as String,
      DateTime.parse(j['expires']! as String),
    );
  }
}
