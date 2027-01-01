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
        return AppCard(
          padding: EdgeInsets.zero,
          child: ListTile(
            leading: Icon(
              off == null ? Icons.outbox : Icons.cloud_off,
              color: off == null
                  ? context.statusColors.info
                  : context.statusColors.danger,
            ),
            title: Text(off?.line ?? 'Połączono'),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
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
                    tooltip: 'Ponów',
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
