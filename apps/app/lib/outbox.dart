/// What waits on the phone for the PC (docs/offline.md): a file for "Z
/// telefonu", a question for the agent (then its answer, till Zapytaj shows
/// it), an invoice for KSeF. It lives in the copy's folder `out`, so it
/// stays when the app restarts and when you sign out.
library;

import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:ksiegowosc_app/offline.dart';

enum OutKind { file, ask, answer, invoice }

class OutItem {
  const new({
    required this.id,
    required this.kind,
    required this.title,
    required this.at,
    this.data = const {},
  });

  factory fromJson(String id, Map<String, Object?> j) => OutItem(
    id: id,
    kind: OutKind.values.byName('${j['kind']}'),
    title: '${j['title']}',
    at: DateTime.parse('${j['at']}'),
    data: (j['data'] as Map<String, Object?>?) ?? const {},
  );

  /// Sorts by the time it was made.
  final String id;
  final OutKind kind;

  /// The line on the list ("Do wysłania").
  final String title;
  final DateTime at;

  /// file: {name}; ask: {q}; answer: {q, a, tools}; invoice: the draft
  /// the server takes, and {buyer, gross} to show.
  final Map<String, Object?> data;

  Map<String, Object?> toJson() => {
    'kind': kind.name,
    'title': title,
    'at': at.toUtc().toIso8601String(),
    'data': data,
  };
}

class Outbox {
  new(this.store, {DateTime Function()? clock})
    : _clock = clock ?? DateTime.now;

  final OfflineStore store;
  final DateTime Function() _clock;
  int _made = 0;

  /// How many wait for the PC (answers not counted); the bar shows it.
  final count = ValueNotifier<int>(0);

  Future<void>? _sending;

  /// Runs [send] once the one before it has ended: two at once would both
  /// read what waits and send all of it twice.
  Future<T> alone<T>(Future<T> Function() send) async {
    final before = _sending;
    final mine = before == null ? send() : before.then((_) => send());
    final ended = mine.then<void>((_) {}, onError: (_) {});
    _sending = ended;
    try {
      return await mine;
    } finally {
      if (identical(_sending, ended)) _sending = null;
    }
  }

  /// All, the oldest first; a broken one is left out.
  Future<List<OutItem>> items() async {
    final names = [
      for (final n in await store.names('out'))
        if (n.endsWith('.json')) n,
    ]..sort();
    final out = <OutItem>[];
    for (final n in names) {
      final raw = await store.read(n);
      try {
        final id = n.substring(4, n.length - 5);
        out.add(OutItem.fromJson(id, Copy.mapOf(utf8.decode(raw!))));
      } on Object {
        continue;
      }
    }
    count.value = out.where((i) => i.kind != OutKind.answer).length;
    return out;
  }

  Future<void> _put(OutItem i) async {
    await store.write('out/${i.id}.json', utf8.encode(jsonEncode(i.toJson())));
    await items();
  }

  /// Keeps one more; [bytes] go beside it (a file).
  Future<OutItem> add(
    OutKind kind,
    String title,
    Map<String, Object?> data, {
    List<int>? bytes,
  }) async {
    final now = _clock();
    final id =
        '${now.microsecondsSinceEpoch.toString().padLeft(17, '0')}-'
        '${_made++}';
    if (bytes != null) await store.write('out/$id.bin', bytes);
    final i = OutItem(id: id, kind: kind, title: title, at: now, data: data);
    await _put(i);
    return i;
  }

  Future<Uint8List?> bytes(OutItem i) => store.read('out/${i.id}.bin');

  Future<void> remove(OutItem i) async {
    await store.delete('out/${i.id}.json');
    await store.delete('out/${i.id}.bin');
    await items();
  }

  /// A question's answer came: it waits for Zapytaj in its place.
  Future<void> answered(OutItem ask, Map<String, Object?> turn) => _put(
    OutItem(
      id: ask.id,
      kind: OutKind.answer,
      title: ask.title,
      at: ask.at,
      data: turn,
    ),
  );
}
