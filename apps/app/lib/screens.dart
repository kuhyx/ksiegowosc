/// The answers of `/api/pay` and `/api/ask`.
library;

import 'package:phone_claude/phone_claude.dart';

String _s(Object? v) => v == null ? '' : '$v';

/// One transfer to make: to the tax mikrorachunek or to ZUS.
class Transfer {
  const new({
    required this.due,
    required this.to,
    required this.account,
    required this.amount,
    required this.title,
    required this.what,
    this.symbol,
    this.period,
    this.qr,
  });

  factory fromJson(Map<String, Object?> j) {
    final tax = j['tax'] as Map<String, Object?>?;
    return Transfer(
      due: _s(j['due']),
      to: _s(j['to']),
      account: _s(j['account']),
      amount: (j['amount']! as num).toInt(),
      title: _s(j['title']),
      what: _s(j['what']),
      symbol: tax?['symbol'] as String?,
      period: tax?['period'] as String?,
      qr: (j['qr'] as List<Object?>?)?.cast<String>(),
    );
  }

  final String due;

  /// "mikrorachunek" or "ZUS".
  final String to;
  final String account;

  /// In grosze.
  final int amount;
  final String title;
  final String what;

  /// The tax form's symbol (PIT4R, VAT-7) and period (26M11); null for ZUS.
  final String? symbol;
  final String? period;

  /// The bank QR code, as rows of '1' (dark) and '0'; ZUS only (server qr.ts).
  final List<String>? qr;
}

class PayList {
  const new({
    required this.today,
    required this.transfers,
    required this.warnings,
    required this.diff,
  });

  factory fromJson(Map<String, Object?> j) => PayList(
    today: _s(j['today']),
    transfers: [
      for (final t in j['transfers']! as List<Object?>)
        Transfer.fromJson(t! as Map<String, Object?>),
    ],
    warnings: [for (final w in (j['warnings'] as List<Object?>?) ?? []) '$w'],
    diff: j['diff'] == true,
  );

  final String today;
  final List<Transfer> transfers;
  final List<String> warnings;

  /// A sum differs from the provider's: check the due list before paying.
  final bool diff;
}

/// One question to the tax agent and its answer.
class Turn {
  const new(
    this.q,
    this.a, {
    this.tools = const [],
    this.by = AnsweredBy.desktop,
    this.note = '',
  });

  /// Who answered: the PC, or the phone.
  final AnsweredBy by;

  /// What was checked of a phone answer.
  final String note;

  final String q;
  final String a;

  /// The tools the agent used, e.g. "get_provision art. 22p PIT".
  final List<String> tools;

  Map<String, Object?> toJson() => {
    'q': q,
    'a': by == AnsweredBy.desktop
        ? a
        : '[Odpowiedź z telefonu, niesprawdzona przez komputer]\n$a',
  };
}

Turn turnFromJson(String q, Map<String, Object?> j) => Turn(
  q,
  _s(j['answer']),
  tools: [
    for (final t in (j['tools'] as List<Object?>?) ?? [])
      if (t is Map<String, Object?>)
        [
          t['name'],
          ...((t['input'] as Map<String, Object?>?)?.values ?? const []),
        ].join(' '),
  ],
);
