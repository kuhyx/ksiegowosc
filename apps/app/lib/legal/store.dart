/// The copy where there are files (Android); none on the page.
library;

export 'package:ksiegowosc_app/legal/store_native.dart'
    if (dart.library.js_interop) 'package:ksiegowosc_app/legal/store_web.dart';
