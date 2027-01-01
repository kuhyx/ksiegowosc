import 'dart:async';

import 'dart:typed_data';

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/site_lock.dart';
import 'package:ksiegowosc_app/web_download.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

/// The browser ID the sites see. Android's WebView says "; wv" and
/// "Version/4.0", and e-Urząd Skarbowy turns that away as an old browser,
/// so we send Chrome's own. [desktop]: a PC's Chrome, for a site that sends
/// a phone away (Klient JPK_WEB).
String browserUa(String? real, {required bool desktop}) {
  final chrome =
      RegExp(r'Chrome/[\d.]+').firstMatch(real ?? '')?[0] ?? 'Chrome/143.0.0.0';
  if (desktop || real == null) {
    final kind = desktop ? 'X11; Linux x86_64' : 'Linux; Android 10; K';
    final mobile = desktop ? '' : 'Mobile ';
    return 'Mozilla/5.0 ($kind) AppleWebKit/537.36 (KHTML, like Gecko) '
        '$chrome ${mobile}Safari/537.36';
  }
  return real
      .replaceAll('; wv)', ')')
      .replaceAll(RegExp(r'Version/[\d.]+ '), '');
}

/// An official site inside the app, so a phone with no browser can open it.
/// The bar shows the address it is really on, with a lock for https, so you
/// see whose site it is. A link to some other site does not open
/// (site_lock.dart). Back goes back a page; X brings you back here.
class WebScreen extends StatefulWidget {
  const new({
    required this.url,
    this.desktop = false,
    this.fill,
    this.fillHost,
    this.onDownload,
    super.key,
  });

  final String url;
  final bool desktop;

  /// The script that fills the page's form (official_fill.dart): run once,
  /// when a page on [fillHost] (else [url]'s own host), exactly, has loaded;
  /// any failure only leaves the form empty.
  final Future<String?> Function()? fill;
  final String? fillHost;

  /// Each file you download on the site (web_download.dart): kept by this,
  /// which says what it did; with none, downloads do nothing, as in a WebView.
  final Future<String> Function(String name, Uint8List bytes)? onDownload;

  @override
  State<WebScreen> createState() => _WebScreenState();
}

class _WebScreenState extends State<WebScreen> {
  late Uri _at = Uri.parse(widget.url);
  final _web = WebViewController();
  int _progress = 0;
  String? _error;
  bool _filled = false;

  @override
  void initState() {
    super.initState();
    unawaited(_start());
  }

  void _set(void Function() f) {
    if (mounted) setState(f);
  }

  Future<void> _start() async {
    final ua = browserUa(await _web.getUserAgent(), desktop: widget.desktop);
    await _web.setJavaScriptMode(JavaScriptMode.unrestricted);
    await _web.setUserAgent(ua);
    await _web.setNavigationDelegate(
      NavigationDelegate(
        onPageStarted: (url) async {
          _set(() => _error = null);
          // A form that posts to another site gets here unasked.
          if (!_stays(url)) await _back();
        },
        onProgress: (p) => _set(() => _progress = p),
        onPageFinished: (url) async {
          if (widget.onDownload != null) await _js(downloadHook);
          await _fill(url);
        },
        onNavigationRequest: (r) async {
          if (widget.onDownload != null && isDownload(r.url)) {
            await _js(grabScript(r.url));
            return NavigationDecision.prevent;
          }
          return !r.isMainFrame || _stays(r.url)
              ? NavigationDecision.navigate
              : NavigationDecision.prevent;
        },
        onUrlChange: (c) => _set(() => _at = Uri.parse(c.url ?? '$_at')),
        onWebResourceError: (e) {
          if (e.isForMainFrame ?? true) {
            _set(() => _error = 'Błąd: ${e.description}');
          }
        },
        // Never past a bad certificate: the page may not be the office's.
        onSslAuthError: (e) {
          unawaited(e.cancel());
          _set(() => _error = '✗ certyfikat');
        },
      ),
    );
    if (widget.onDownload != null) {
      await _web.addJavaScriptChannel(
        downloadChannel,
        onMessageReceived: (m) => _got(Grabbed.parse(m.message)),
      );
    }
    await _web.loadRequest(_at);
  }

  /// Whether [url] may open here; says so when it may not.
  bool _stays(String url) {
    final to = Uri.tryParse(url);
    if (to != null && mayGo(Uri.parse(widget.url), to)) return true;
    if (mounted) showError(context, 'Obca: ${to?.host ?? url}');
    return false;
  }

  /// Runs [js] in the page; a page gone leaves things as they are.
  Future<void> _js(String js) async {
    try {
      await _web.runJavaScript(js);
    } on Object catch (_) {}
  }

  Future<void> _got(Grabbed g) async {
    final bars = Navigator.of(context, rootNavigator: true).context;
    final said = switch (g) {
      GrabbedFile(:final name, :final bytes) =>
        await widget.onDownload!(name, bytes).catchError(
          (Object e) => 'Niewysłane: $e',
        ),
      GrabFailed(:final why) => 'Niepobrane: $why',
    };
    if (!bars.mounted) return;
    showToast(bars, said);
  }

  Future<void> _fill(String url) async {
    final fill = widget.fill;
    if (fill == null || _filled) return;
    final host = widget.fillHost ?? Uri.parse(widget.url).host;
    if (Uri.tryParse(url)?.host != host) return;
    _filled = true;
    try {
      final js = await fill();
      if (js != null && mounted) await _web.runJavaScript(js);
    } on Object catch (_) {}
  }

  Future<void> _back() async {
    if (await _web.canGoBack()) {
      await _web.goBack();
    } else if (mounted) {
      Navigator.pop(context);
    }
  }

  Future<void> _outside() async {
    final bars = Navigator.of(context, rootNavigator: true).context;
    var ok = false;
    try {
      ok = await launchUrl(_at, mode: LaunchMode.externalApplication);
    } on Object catch (_) {}
    if (!ok && bars.mounted) {
      showError(bars, '✗ przeglądarka');
    }
  }

  /// Zamknij, Wstecz, where you are, Odśwież and Przeglądarka, and how far
  /// the page has loaded.
  Widget _keys(bool safe) => SafeArea(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (_progress > 0 && _progress < 100)
          LinearProgressIndicator(value: _progress / 100, minHeight: 2),
        Row(
          children: [
            IconButton(
              tooltip: 'Zamknij',
              icon: const Icon(Icons.close),
              onPressed: () => Navigator.pop(context),
            ),
            IconButton(
              tooltip: 'Wstecz',
              icon: const Icon(Icons.arrow_back),
              onPressed: _back,
            ),
            Icon(
              safe ? Icons.lock : Icons.lock_open,
              size: 16,
              color: safe ? null : context.statusColors.warning,
            ),
            const SizedBox(width: AppSpacing.xs),
            Expanded(
              child: Text(
                _at.host,
                key: const ValueKey('host'),
                overflow: TextOverflow.ellipsis,
              ),
            ),
            IconButton(
              tooltip: 'Odśwież',
              icon: const Icon(Icons.refresh),
              onPressed: _web.reload,
            ),
            IconButton(
              tooltip: 'Przeglądarka',
              icon: const Icon(Icons.open_in_browser),
              onPressed: _outside,
            ),
          ],
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final safe = _at.scheme == 'https';
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (popped, _) => popped ? null : _back(),
      // Its keys lie under the site, so nothing covers the page.
      child: AppPage(
        name: _at.host,
        bottomNavigationBar: _keys(safe),
        body: Column(
          children: [
            if (_error != null)
              AppCard(
                padding: EdgeInsets.zero,
                child: ListTile(
                  leading: Icon(
                    Icons.warning_amber,
                    color: context.statusColors.warning,
                  ),
                  title: Text(_error!),
                ),
              ),
            Expanded(child: WebViewWidget(controller: _web)),
          ],
        ),
      ),
    );
  }
}
