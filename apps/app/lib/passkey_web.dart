import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:ksiegowosc_app/passkey.dart';
import 'package:web/web.dart' as web;

// The browser's WebAuthn (Chrome 129+, Firefox 119+, Safari 18.4+). Only the
// JS calls live here; the JSON work is WebAuthnPasskeys (passkey.dart).
// package:web 1.1.2 lacks the WebAuthn JSON helpers, so they are declared
// here with their real types.

@JS('JSON.parse')
external JSObject _jsonParse(String s);

@JS('PublicKeyCredential.parseCreationOptionsFromJSON')
external web.PublicKeyCredentialCreationOptions _parseCreation(JSObject json);

@JS('PublicKeyCredential.parseRequestOptionsFromJSON')
external web.PublicKeyCredentialRequestOptions _parseRequest(JSObject json);

/// PublicKeyCredential.toJSON(): the JSON form the server's
/// @simplewebauthn verify functions take.
extension on web.PublicKeyCredential {
  external JSObject toJSON();
}

@JS('JSON.stringify')
external String _jsonStringify(JSObject o);

String? _json(web.Credential? c) =>
    c == null ? null : _jsonStringify((c as web.PublicKeyCredential).toJSON());

class PlatformPasskeys extends WebAuthnPasskeys {
  new()
    : super(
        available: () => globalContext.has('PublicKeyCredential'),
        create: (options) async => _json(
          await web.window.navigator.credentials
              .create(
                web.CredentialCreationOptions(
                  publicKey: _parseCreation(_jsonParse(options)),
                ),
              )
              .toDart,
        ),
        get: (options) async => _json(
          await web.window.navigator.credentials
              .get(
                web.CredentialRequestOptions(
                  publicKey: _parseRequest(_jsonParse(options)),
                ),
              )
              .toDart,
        ),
      );
}
