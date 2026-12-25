import 'dart:async';

import 'package:design_system/design_system.dart';
import 'package:flutter/services.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/guide.dart';
import 'package:ksiegowosc_app/ui/mbank_form_mock.dart';
import 'package:ksiegowosc_app/ui/mock_looks.dart';
import 'package:material_ui/material_ui.dart';

/// A guide (guide.dart) page by page: its number, the photo of the page (what
/// you tap ringed in red) or a schematic picture, the lines, then copy and
/// link keys; Wstecz and Dalej move between pages.
class GuideScreen extends StatefulWidget {
  const new({
    required this.api,
    required this.title,
    required this.guide,
    required this.onLink,
    super.key,
  });

  final Api api;
  final String title;
  final Guide guide;
  final void Function(({String label, String url})) onLink;

  @override
  State<GuideScreen> createState() => _GuideScreenState();
}

/// The guide photos asked for, kept while the app runs, so a page shows its
/// photo at once; a failed one is dropped, to be asked for again.
final _shots = <String, Future<Uint8List>>{};

/// The photo [name] (GET /api/guides/`name`), asked for once.
Future<Uint8List> _shotOf(Api api, String name) {
  final had = _shots[name];
  if (had != null) return had;
  final got = _shots[name] = api.bytes('/api/guides/$name');
  unawaited(
    got.then<void>(
      (_) {},
      onError: (Object _) {
        _shots.remove(name)?.ignore();
      },
    ),
  );
  return got;
}

/// Asks now for every photo in [g], before its pages are opened.
void preloadShots(Api api, Guide g) {
  for (final p in g.pages) {
    if (p.shot case final s?) unawaited(_shotOf(api, s));
  }
}

class _GuideScreenState extends State<GuideScreen> {
  final _pages = PageController();
  int _at = 0;

  @override
  void initState() {
    super.initState();
    preloadShots(widget.api, widget.guide);
  }

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  Future<void> _copy(String label, String value) async {
    await Clipboard.setData(ClipboardData(text: value));
    if (mounted) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text('Skopiowano: $label')));
    }
  }

  void _go(int to) => _pages.animateToPage(
    to,
    duration: const Duration(milliseconds: 250),
    curve: Curves.easeOut,
  );

  Widget _shot(String name) => FutureBuilder<Uint8List>(
    future: _shotOf(widget.api, name),
    builder: (context, s) => switch (s) {
      AsyncSnapshot(hasData: true, :final data?) => Image.memory(
        data,
        gaplessPlayback: true,
      ),
      AsyncSnapshot(hasError: true) => const ListTile(
        leading: Icon(Icons.image_not_supported),
        title: Text('Zdjęcia strony nie ma teraz. Kroki poniżej wystarczą.'),
      ),
      _ => const Padding(
        padding: EdgeInsets.all(AppSpacing.lg),
        child: Center(child: CircularProgressIndicator()),
      ),
    },
  );

  Widget _page(GuidePage p) => ListView(
    padding: const EdgeInsets.all(AppSpacing.md),
    children: [
      Text(p.title, style: Theme.of(context).textTheme.titleLarge),
      const SizedBox(height: AppSpacing.sm),
      if (p.shot case final s?)
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 420),
            child: _shot(s),
          ),
        )
      else if (p.screen case final screen?)
        mockFor(p, screen),
      const SizedBox(height: AppSpacing.sm),
      for (final l in p.lines)
        Padding(
          padding: const EdgeInsets.only(bottom: AppSpacing.xs),
          child: SelectableText(l),
        ),
      Wrap(
        spacing: AppSpacing.xs,
        runSpacing: AppSpacing.xs,
        children: [
          for (final c in p.copies)
            OutlinedButton.icon(
              onPressed: () => _copy(c.label, c.value),
              icon: const Icon(Icons.copy),
              label: Text('${c.label}: ${c.value}'),
            ),
          for (final l in p.links)
            OutlinedButton.icon(
              onPressed: () => widget.onLink(l),
              icon: const Icon(Icons.open_in_new),
              label: Text(l.label),
            ),
        ],
      ),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final n = widget.guide.pages.length;
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      // Built page by page: a photo is asked for only when its page shows.
      body: PageView.builder(
        controller: _pages,
        onPageChanged: (i) => setState(() => _at = i),
        itemCount: n,
        itemBuilder: (_, i) => _page(widget.guide.pages[i]),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.sm),
          child: Row(
            children: [
              TextButton(
                onPressed: _at == 0 ? null : () => _go(_at - 1),
                child: const Text('Wstecz'),
              ),
              Expanded(
                child: Text(
                  'Krok ${_at + 1} z $n',
                  textAlign: TextAlign.center,
                ),
              ),
              if (_at < n - 1)
                FilledButton(
                  onPressed: () => _go(_at + 1),
                  child: const Text('Dalej'),
                )
              else
                FilledButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('Gotowe'),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The drawn screen of [p], in the look of the place it copies.
Widget mockFor(GuidePage p, String screen) => switch (p.look) {
  'mbank' => MbankFormMock(title: screen, parts: p.parts, progress: p.progress),
  'provider' => ProviderAppMock(title: screen, parts: p.parts),
  _ => MockScreen(title: screen, parts: p.parts),
};

/// A schematic screen: a framed card with its title and parts drawn as plain
/// fields, round and square boxes and buttons; the one to tap is ringed red.
class MockScreen extends StatelessWidget {
  const new({required this.title, required this.parts, super.key});

  final String title;
  final List<MockPart> parts;

  Widget _part(BuildContext context, MockPart p) {
    final t = Theme.of(context).textTheme;
    final w = switch (p.kind) {
      MockKind.title => Text(p.label, style: t.titleMedium),
      MockKind.text => Text(p.label),
      MockKind.field => InputDecorator(
        decoration: InputDecoration(labelText: p.label),
        child: Text(p.value ?? ''),
      ),
      MockKind.choice => Row(
        children: [
          Icon(
            p.on ? Icons.radio_button_checked : Icons.radio_button_unchecked,
          ),
          const SizedBox(width: AppSpacing.xs),
          Expanded(child: Text(p.label)),
        ],
      ),
      MockKind.check => Row(
        children: [
          Icon(p.on ? Icons.check_box : Icons.check_box_outline_blank),
          const SizedBox(width: AppSpacing.xs),
          Expanded(child: Text(p.label)),
        ],
      ),
      MockKind.button => Align(
        alignment: Alignment.centerRight,
        child: FilledButton(onPressed: () {}, child: Text(p.label)),
      ),
      _ => Text(p.label),
    };
    return markRing(w, mark: p.mark);
  }

  @override
  // one-look: content, the line frames a drawing of another program's screen
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.all(AppSpacing.xs),
    decoration: BoxDecoration(
      border: Border.all(color: Theme.of(context).colorScheme.outline),
      borderRadius: BorderRadius.circular(12),
    ),
    child: Padding(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleMedium),
          const Divider(),
          for (final p in parts) _part(context, p),
        ],
      ),
    ),
  );
}
