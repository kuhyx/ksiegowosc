/// The sign-in's side of the client (api.dart): what the server says of the
/// session, a code for a new device, and where the phone keeps its cookie.
library;

import 'package:flutter/services.dart';

/// What `/api/auth/status` says.
class AuthStatus {
  const new({
    required this.signedIn,
    required this.passkeys,
    required this.canAddFirst,
    required this.host,
  });

  factory fromJson(Map<String, Object?> j) => AuthStatus(
    signedIn: j['signedIn']! as bool,
    passkeys: (j['passkeys']! as num).toInt(),
    canAddFirst: j['canAddFirst']! as bool,
    host: j['host'] as String?,
  );

  final bool signedIn;
  final int passkeys;

  /// No passkey exists yet and this call came from this PC.
  final bool canAddFirst;

  /// The passkey name (RP ID): "localhost" or the public name the phone
  /// uses; null on an IP address, where passkeys cannot work.
  final String? host;
}

/// A one-time code for adding a device.
class DeviceCode {
  const new(this.code, this.expires);

  final String code;
  final DateTime expires;
}

/// Where the phone keeps its session cookie between starts (Session.kt).
abstract interface class CookieStore {
  Future<String?> read();
  Future<void> write(String? cookie);
}

/// [CookieStore] over the 'ksiegowosc/session' channel: the app's private
/// storage on Android, left out of backups.
class ChannelCookieStore implements CookieStore {
  static const _channel = MethodChannel('ksiegowosc/session');

  /// No channel (a build without Session.kt): nothing kept, as before.
  @override
  Future<String?> read() async {
    try {
      return await _channel.invokeMethod<String>('get');
    } on MissingPluginException {
      return null;
    }
  }

  @override
  Future<void> write(String? cookie) async {
    try {
      await _channel.invokeMethod<void>('set', {'cookie': cookie});
    } on MissingPluginException {
      return;
    }
  }
}
