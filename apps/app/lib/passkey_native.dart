import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/passkey.dart';

/// Android: Credential Manager (MainActivity.kt) keeps the passkey, in Google
/// Password Manager on the phone. Android lets the app use passkeys for the
/// server's public name only because the server's assetlinks.json names this
/// app's signing key. Elsewhere (tests, a desktop VM) there are none.
class PlatformPasskeys implements Passkeys {
  /// [android] stands in for the platform check (tests).
  new({bool? android}) : supported = android ?? Platform.isAndroid;

  static const _channel = MethodChannel('ksiegowosc/passkeys');

  @override
  final bool supported;

  @override
  Future<Map<String, Object?>> create(Map<String, Object?> options) =>
      _call('create', options);

  @override
  Future<Map<String, Object?>> get(Map<String, Object?> options) =>
      _call('get', options);

  Future<Map<String, Object?>> _call(
    String method,
    Map<String, Object?> options,
  ) async {
    if (!supported) throw UnsupportedError('No passkeys on this platform.');
    final answer = await _channel.invokeMethod<String>(
      method,
      jsonEncode(options),
    );
    if (answer == null) throw StateError('Android gave no passkey answer.');
    return jsonDecode(answer) as Map<String, Object?>;
  }
}
