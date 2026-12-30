/// The KSeF read key's end (GET /api/ksef/key; docs/official.md). KSeF ends
/// each key 90 days after you made it and nothing makes it longer, so Start
/// asks for a new one from 14 days before (the server's `warning`).
library;

/// What GET /api/ksef/key says.
class KsefKey {
  const new({this.expires, this.daysLeft, this.warning});

  factory fromJson(Map<String, Object?> j) => KsefKey(
    expires: j['expires'] as String?,
    daysLeft: (j['daysLeft'] as num?)?.toInt(),
    warning: j['warning'] as String?,
  );

  /// The key's last day, when known.
  final String? expires;

  /// Days till then; below 0 once it ended.
  final int? daysLeft;

  /// The daily note's line; set only from 14 days before the end.
  final String? warning;

  /// Shown on Start: the key ends within 14 days, or it ended.
  bool get needsYou => warning != null && daysLeft != null;

  /// The one line on Start.
  String get line {
    return daysLeft! < 0 ? 'KSeF ✗ $expires' : 'KSeF ≤ $expires';
  }

  /// The command for the sheet behind "Jak?"; it prints the clicks itself.
  static const how = 'ksiegowosc ksef read-key';
}
