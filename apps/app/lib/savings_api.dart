// The Oszczędzanie tab's two routes, kept apart from api.dart so each file
// stays small enough to read whole.
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/savings.dart';

/// GET /api/savings and POST /api/savings/allegro.
extension SavingsApi on Api {
  /// The Oszczędzanie tab: where the money goes and where it could cost less.
  Future<Savings> savings() async =>
      Savings.fromJson(await json('/api/savings'));

  /// Adds the Allegro page "Kupione", copied whole: how many orders the page
  /// had, how many were new, and how many are saved now.
  Future<({int found, int added, int orders})> importAllegro(
    String text,
  ) async {
    final j = await json('/api/savings/allegro', body: {'text': text});
    return (
      found: (j['found']! as num).toInt(),
      added: (j['added']! as num).toInt(),
      orders: (j['orders']! as num).toInt(),
    );
  }
}
