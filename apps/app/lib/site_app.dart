import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/site/client_stub.dart'
    if (dart.library.js_interop) 'package:ksiegowosc_app/site/client_web.dart';

/// The browser build for strangers (scripts/build_site_app.sh): the server
/// runs in the page (apps/server/site), nothing goes to a network.
const siteApp = bool.fromEnvironment('SITE_APP');

/// The API of that build: the client hands each request to the page.
Api siteApi() => Api(
  Uri.base.replace(path: '/', query: '', fragment: ''),
  client: siteClient(),
);
