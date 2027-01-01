/// The bank link renewed from the phone (GET /api/bank, POST
/// /api/bank/link; docs/bank.md). The consent ends after at most 180 days;
/// then the bank wants you anyway, so the phone starts the login and the
/// server finishes it. Read-only: the link reads lines, it can not pay.
library;

import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/on_pc.dart';
import 'package:url_launcher/url_launcher.dart';

/// What GET /api/bank says.
class BankLink {
  const new({
    required this.bank,
    required this.linked,
    required this.until,
    required this.daysLeft,
    required this.ready,
  });

  factory fromJson(Map<String, Object?> j) => BankLink(
    bank: j['bank'] as String?,
    linked: j['linked'] == true,
    until: j['until'] as String?,
    daysLeft: (j['daysLeft'] as num?)?.toInt(),
    ready: j['ready'] == true,
  );

  /// Enable Banking's name ("mBank", "ExampleBank"); null: no bank set up.
  final String? bank;
  final bool linked;

  /// The link's last day (or the day it ended).
  final String? until;
  final int? daysLeft;

  /// The phone can renew it; else it needs `ksiegowosc bank link` once.
  final bool ready;

  /// Shown on Start: no link, or one that ends within 14 days.
  bool get needsYou => bank != null && (!linked || (daysLeft ?? 0) <= 14);

  /// The one line on Start.
  String get line {
    if (linked) {
      return '$bank: $daysLeft ${daysLeft == 1 ? 'dzień' : 'dni'}';
    }
    return until == null ? '$bank: odłączony' : '$bank: wygasł $until';
  }

  /// What the renewal needs: the command for the PC, or the bank's code.
  String get how => ready ? '$bank · kod' : 'ksiegowosc bank link $bank';
}

const _channel = MethodChannel('ksiegowosc/open');

/// Opens [url] in the phone's browser (Opener.kt); false when it can not
/// (no browser, or the PC's web page, which has no such channel). The Linux
/// app has no channel either, but the PC's browser is there.
Future<bool> openInBrowser(String url) async {
  try {
    return await _channel.invokeMethod<bool>('url', {'url': url}) ?? false;
  } on MissingPluginException {
    return onLinux && await launchUrl(Uri.parse(url));
  } on PlatformException {
    return false;
  }
}
