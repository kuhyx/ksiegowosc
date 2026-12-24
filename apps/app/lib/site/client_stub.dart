import 'package:http/http.dart' as http;

/// Only the web build has a server in the page.
http.Client siteClient() => http.Client();
