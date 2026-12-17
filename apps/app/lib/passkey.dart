/// Passkeys: the browser's WebAuthn on the web build (the PC), Android's
/// Credential Manager on the phone (docs/passkeys.md).
library;

import 'dart:convert';

import 'package:flutter/services.dart';

import 'package:ksiegowosc_app/passkey_native.dart'
    if (dart.library.js_interop) 'package:ksiegowosc_app/passkey_web.dart'
    as impl;

/// Makes or uses a passkey from the server's WebAuthn options (JSON form)
/// and gives back the browser's answer in JSON form.
abstract interface class Passkeys {
  bool get supported;
  Future<Map<String, Object?>> create(Map<String, Object?> options);
  Future<Map<String, Object?>> get(Map<String, Object?> options);
}

Passkeys platformPasskeys() => impl.PlatformPasskeys();

/// One browser WebAuthn call: the options as JSON text in, the credential's
/// toJSON() as JSON text out, or null when no passkey was chosen.
typedef WebAuthnCall = Future<String?> Function(String optionsJson);

/// The browser's side (passkey_web.dart) as plain calls on JSON text, so the
/// JSON work here runs off the web too.
class WebAuthnPasskeys implements Passkeys {
  const new({
    required this._available,
    required this._create,
    required this._get,
  });

  final bool Function() _available;
  final WebAuthnCall _create;
  final WebAuthnCall _get;

  @override
  bool get supported => _available();

  Map<String, Object?> _answer(String? json) {
    if (json == null) throw StateError('no passkey chosen');
    return jsonDecode(json) as Map<String, Object?>;
  }

  @override
  Future<Map<String, Object?>> create(Map<String, Object?> options) async =>
      _answer(await _create(jsonEncode(options)));

  @override
  Future<Map<String, Object?>> get(Map<String, Object?> options) async =>
      _answer(await _get(jsonEncode(options)));
}

/// Plain words for a failed sign-in: Android's passkey sheet times out when
/// the finger comes too late, or you close it, or the phone has no passkey.
String passkeyError(Object e) {
  if (e is! PlatformException) return 'Błąd: $e';
  final what = '${e.code} ${e.message}'.toLowerCase();
  if (what.contains('timed out') || what.contains('timeout')) {
    return 'Czas minął. Spróbuj jeszcze raz i od razu przyłóż palec.';
  }
  if (what.contains('cancel')) return 'Przerwano. Spróbuj jeszcze raz.';
  if (what.contains('no_credential') || what.contains('no credential')) {
    return 'Ten telefon nie ma passkeya Księgowości. '
        'Dodaj go kodem z zalogowanego urządzenia.';
  }
  return 'Błąd: ${e.message ?? e.code}';
}
