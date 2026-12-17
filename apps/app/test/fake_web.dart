// A fake WebView platform for the in-app browser (WebScreen): no page loads,
// the test plays the WebView's callbacks itself.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:webview_flutter_platform_interface/webview_flutter_platform_interface.dart';

const wv =
    'Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) AppleWebKit/537.36 '
    '(KHTML, like Gecko) Version/4.0 Chrome/158.0.7400.1 Mobile '
    'Safari/537.36';

class FakeWeb extends WebViewPlatform {
  late FakeController page;
  late FakeNav nav;

  @override
  PlatformWebViewController createPlatformWebViewController(
    PlatformWebViewControllerCreationParams params,
  ) => page = FakeController(params);

  @override
  PlatformNavigationDelegate createPlatformNavigationDelegate(
    PlatformNavigationDelegateCreationParams params,
  ) => nav = FakeNav(params);

  @override
  PlatformWebViewWidget createPlatformWebViewWidget(
    PlatformWebViewWidgetCreationParams params,
  ) => FakeView(params);
}

class FakeController extends PlatformWebViewController {
  new(super.params) : super.implementation();

  String? real = wv;
  String? ua;
  Uri? loaded;
  JavaScriptMode? js;
  bool back = false;
  int backs = 0;
  int reloads = 0;
  final ran = <String>[];
  bool jsFails = false;

  @override
  Future<String?> getUserAgent() async => real;
  @override
  Future<void> setUserAgent(String? userAgent) async => ua = userAgent;
  @override
  Future<void> setJavaScriptMode(JavaScriptMode javaScriptMode) async =>
      js = javaScriptMode;
  @override
  Future<void> setPlatformNavigationDelegate(
    PlatformNavigationDelegate handler,
  ) async {}
  @override
  Future<void> loadRequest(LoadRequestParams params) async =>
      loaded = params.uri;
  @override
  Future<bool> canGoBack() async => back;
  @override
  Future<void> goBack() async => backs++;
  @override
  Future<void> reload() async => reloads++;

  /// The JavaScript channels the page got, by name.
  final channels = <String, JavaScriptChannelParams>{};

  @override
  Future<void> addJavaScriptChannel(JavaScriptChannelParams params) async =>
      channels[params.name] = params;
  @override
  Future<void> runJavaScript(String javaScript) async {
    if (jsFails) throw StateError('page gone');
    ran.add(javaScript);
  }
}

class FakeNav extends PlatformNavigationDelegate {
  new(super.params) : super.implementation();

  late PageEventCallback started;
  late PageEventCallback finished;
  late ProgressCallback progress;
  late UrlChangeCallback url;
  late WebResourceErrorCallback error;
  late SslAuthErrorCallback ssl;
  NavigationRequestCallback? request;

  @override
  Future<void> setOnPageStarted(PageEventCallback onPageStarted) async =>
      started = onPageStarted;
  @override
  Future<void> setOnPageFinished(PageEventCallback onPageFinished) async =>
      finished = onPageFinished;
  @override
  Future<void> setOnProgress(ProgressCallback onProgress) async =>
      progress = onProgress;
  @override
  Future<void> setOnUrlChange(UrlChangeCallback onUrlChange) async =>
      url = onUrlChange;
  @override
  Future<void> setOnWebResourceError(
    WebResourceErrorCallback onWebResourceError,
  ) async => error = onWebResourceError;
  @override
  Future<void> setOnSSlAuthError(SslAuthErrorCallback onSslAuthError) async =>
      ssl = onSslAuthError;
  @override
  Future<void> setOnNavigationRequest(
    NavigationRequestCallback onNavigationRequest,
  ) async => request = onNavigationRequest;
}

class FakeView extends PlatformWebViewWidget {
  new(super.params) : super.implementation();

  @override
  Widget build(BuildContext context) => const SizedBox.expand();
}

class FakeSsl extends PlatformSslAuthError {
  new() : super(certificate: null, description: 'untrusted');

  bool cancelled = false;

  @override
  Future<void> cancel() async => cancelled = true;
  @override
  Future<void> proceed() => throw StateError('never past a bad certificate');
}

/// The url_launcher channel answers [answer] (an Error: it throws).
List<MethodCall> launcher(Object Function() answer) {
  final calls = <MethodCall>[];
  const ch = MethodChannel('plugins.flutter.io/url_launcher');
  final m = TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger
    ..setMockMethodCallHandler(ch, (c) async {
      calls.add(c);
      final a = answer();
      if (a is Error) throw PlatformException(code: 'no');
      return a;
    });
  addTearDown(() => m.setMockMethodCallHandler(ch, null));
  return calls;
}

String host(WidgetTester t) =>
    t.widget<Text>(find.byKey(const ValueKey('host'))).data!;
