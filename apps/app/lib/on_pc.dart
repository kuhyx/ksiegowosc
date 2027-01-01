/// Whether the app runs on the PC: the web page, or as a part of a Linux
/// desktop app. There the office's sites open in the browser, as no WebView
/// is at hand, and the firm's files are on the disk.
library;

import 'package:flutter/foundation.dart';

bool get onPc => kIsWeb || onLinux;

/// The Linux desktop app (not its page in a browser).
bool get onLinux => !kIsWeb && defaultTargetPlatform == TargetPlatform.linux;
