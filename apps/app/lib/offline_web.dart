import 'package:http/http.dart' as http;
import 'package:ksiegowosc_app/offline.dart';

/// The page on the PC: the server serves the page itself, so a copy would
/// not help when it is off. None is kept.
OfflineStore? platformCopy({bool? android}) => null;

/// The browser's own client.
http.Client platformClient({bool? android}) => http.Client();

/// The browser does not say.
Future<bool?> phoneNetwork() async => null;
