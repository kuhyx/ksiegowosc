import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:material_ui/material_ui.dart';

/// Kontrola, on one screen with no bar on top: what is left of leaving
/// the provider step by step (the done ones hidden), then a timeline of what
/// to do and from when (GET /api/plan). An app that embeds this one opens it
/// as a screen of its own: only there a bar holds the arrow back.
/// Only what is wrong shows above them: last month's jumps, a month that
/// differs from the provider. Pull the list down to load it again.
class CheckScreen extends StatelessWidget {
  const new({
    required this.api,
    required this.onSignedOut,
    this.today = DateTime.now,
    this.reload = 0,
    this.todo,
    super.key,
  });

  final Api api;
  final VoidCallback onSignedOut;

  /// Today, for the timeline.
  final DateTime Function() today;

  /// A new number loads the list again (HomeScreen: the tab opened again,
  /// the app back on screen), so it never shows what the server has changed.
  final int reload;

  /// The step whose card opens by itself (HomeScreen.todo).
  final ValueNotifier<String?>? todo;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: ModalRoute.canPopOf(context) ?? false
        ? AppBar(title: const Text('Kontrola'))
        : null,
    body: SafeArea(
      child: StepsScreen(
        api: api,
        path: '/api/plan',
        title: 'Kontrola',
        onSignedOut: onSignedOut,
        bar: false,
        compact: true,
        today: today,
        reload: reload,
        todo: todo,
      ),
    ),
  );
}
