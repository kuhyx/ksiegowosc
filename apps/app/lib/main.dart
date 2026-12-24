import 'package:flutter/foundation.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/app.dart';
import 'package:ksiegowosc_app/offline_native.dart'
    if (dart.library.js_interop) 'package:ksiegowosc_app/offline_web.dart';
import 'package:ksiegowosc_app/passkey.dart';
import 'package:ksiegowosc_app/push.dart';
import 'package:ksiegowosc_app/site_app.dart';
import 'package:material_ui/material_ui.dart';

/// The phone build's server: the PC's public name, which a reverse proxy
/// passes to the server. The default is an example; the real one at build time:
/// flutter build apk --dart-define=KSIEGOWOSC_URL=https://...
const _phoneUrl = String.fromEnvironment(
  'KSIEGOWOSC_URL',
  defaultValue: 'https://books.example.com',
);

/// The demo build (demo.sh): made-up books from the demo server on the PC.
const demoBuild = bool.fromEnvironment('KSIEGOWOSC_DEMO');

/// The server for this build. On the PC ([web]) the server serves this page,
/// so the API is the [page]'s origin; the phone calls the public name and
/// keeps a copy of each answer for when the PC is off (docs/offline.md).
Api platformApi({
  bool web = kIsWeb,
  Uri? page,
  bool? android,
  bool site = siteApp,
}) => site
    ? siteApi()
    : web
    ? Api((page ?? Uri.base).replace(path: '/', query: '', fragment: ''))
    : Api(
        Uri.parse(_phoneUrl),
        native: true,
        store: ChannelCookieStore(),
        client: platformClient(android: android),
        copy: platformCopy(android: android),
        network: phoneNetwork,
      );

KsiegowoscApp buildApp({bool web = kIsWeb}) => KsiegowoscApp(
  api: platformApi(web: web),
  passkeys: platformPasskeys(),
  push: PhonePush(),
  // ignore: avoid_redundant_argument_values, true in the demo build
  demo: demoBuild,
);

void main() => runApp(buildApp());
