/// The bank link renewed from the phone (GET /api/bank, POST
/// /api/bank/link; docs/bank.md). The consent ends after at most 180 days;
/// then the bank wants you anyway, so the phone starts the login and the
/// server finishes it. Read-only: the link reads lines, it can not pay.
library;

import 'package:flutter/services.dart';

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

  /// Enable Banking's name ("mBank", "UniCredit"); null: no bank set up.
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
      return 'Bank $bank: połączenie wygasa za $daysLeft '
          '${daysLeft == 1 ? 'dzień' : 'dni'}';
    }
    return until == null
        ? 'Bank $bank: nie połączony'
        : 'Bank $bank: połączenie wygasło $until';
  }

  /// What the bank's page will want, in a few words.
  String get how {
    if (!ready) {
      return 'Ten bank połącz raz na komputerze: ksiegowosc bank link $bank. '
          'Potem odnowisz połączenie tutaj.';
    }
    return bank == 'UniCredit'
        ? 'Strona UniCredit poprosi o kod (nie przyjdzie powiadomienie). '
              'Kod pokazuje aplikacja biura: Konto, Ustawienia, '
              'Integracja PSD2 z bankami. Przepisz go na stronie banku.'
        : 'Zaloguj się na stronie banku i potwierdź w jego aplikacji.';
  }
}

const _channel = MethodChannel('ksiegowosc/open');

/// Opens [url] in the phone's browser (Opener.kt); false when it can not
/// (no browser, or the PC's web page, which has no such channel).
Future<bool> openInBrowser(String url) async {
  try {
    return await _channel.invokeMethod<bool>('url', {'url': url}) ?? false;
  } on MissingPluginException {
    return false;
  } on PlatformException {
    return false;
  }
}
