import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/offline.dart';
import 'package:ksiegowosc_app/ui/outbox_screen.dart';
import 'package:material_ui/material_ui.dart';

/// The line over the tab row while the PC does not answer (docs/offline.md):
/// why, from when the data on screen is, how many things wait on the phone
/// (a tap shows them) and a key to try the PC again. It also shows while
/// something waits, with the PC back. Nothing at all otherwise.
class OfflineBar extends StatelessWidget {
  const new({required this.api, required this.onRetry, super.key});

  final Api api;

  /// Tries the PC again (HomeScreen).
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<Offline?>(
    valueListenable: api.offline,
    builder: (context, off, _) => ValueListenableBuilder<int>(
      valueListenable: api.outbox?.count ?? _none,
      builder: (context, waiting, _) {
        if (off == null && waiting == 0) return const SizedBox.shrink();
        final c = Theme.of(context).colorScheme;
        final t = Theme.of(context).textTheme;
        return Material(
          color: off == null ? c.secondaryContainer : c.errorContainer,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
            child: Row(
              children: [
                Icon(off == null ? Icons.outbox : Icons.cloud_off, size: 18),
                const SizedBox(width: AppSpacing.xs),
                Expanded(
                  child: Text(
                    off?.line ?? 'Komputer odpowiada',
                    style: t.bodySmall,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (waiting > 0)
                  TextButton(
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => OutboxScreen(api: api),
                      ),
                    ),
                    child: Text('$waiting czeka'),
                  ),
                if (off != null)
                  IconButton(
                    tooltip: 'Spróbuj teraz',
                    visualDensity: VisualDensity.compact,
                    onPressed: onRetry,
                    icon: const Icon(Icons.refresh),
                  ),
              ],
            ),
          ),
        );
      },
    ),
  );
}

/// No outbox (the page on the PC): nothing ever waits.
final _none = ValueNotifier<int>(0);
