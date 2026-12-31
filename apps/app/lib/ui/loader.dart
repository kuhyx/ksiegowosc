import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/ui/parts.dart';
import 'package:material_ui/material_ui.dart';

/// Shows [future]: a spinner, then [builder]'s list, or the error. A 401
/// sends you back to sign in. With [fit] the page fills the screen
/// ([FitBody]) instead of scrolling as a list.
class Loader<T> extends StatelessWidget {
  const new({
    required this.future,
    required this.onSignedOut,
    this.builder,
    this.whole,
    this.fit = false,
    this.room = true,
    super.key,
  });

  final Future<T> future;
  final VoidCallback onSignedOut;
  final List<Widget> Function(BuildContext context, T data)? builder;

  /// The whole body instead of [builder]'s list (a screen with its own list).
  final Widget Function(BuildContext context, T data)? whole;
  final bool fit;

  /// The list ends with [AppPage.room], so the page's buttons cover no row.
  final bool room;

  @override
  Widget build(BuildContext context) => FutureBuilder<T>(
    future: future,
    builder: (context, snap) {
      final err = snap.error;
      if (err is ApiException && err.signedOut) {
        WidgetsBinding.instance.addPostFrameCallback((_) => onSignedOut());
        return const SizedBox.shrink();
      }
      if (err != null) {
        return EmptyState(
          icon: Icons.error_outline,
          title: 'Błąd',
          message: '$err',
        );
      }
      final data = snap.data;
      if (data == null) return const Center(child: AppProgress());
      if (whole case final w?) return w(context, data);
      final children = builder!(context, data);
      if (fit) return FitBody(children: children);
      return Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 960),
          child: ListView(
            padding: const EdgeInsets.all(AppSpacing.md)
                .add(room ? AppPage.room : EdgeInsets.zero),
            children: children,
          ),
        ),
      );
    },
  );
}
