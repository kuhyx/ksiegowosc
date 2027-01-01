/// Finding pages, which draw no title.
library;

import 'package:design_system/design_system.dart';
import 'package:flutter_test/flutter_test.dart';

/// Waits until a toast has gone. Its words keep the colour of the theme they
/// were shown in (a fault of design_system's `showToast`), so an audit, which
/// changes the theme, cannot measure them.
Future<void> toastGone(WidgetTester t) async {
  // Its time starts once it has come in.
  await t.pumpAndSettle();
  await t.pump(const Duration(seconds: 9));
  await t.pumpAndSettle();
}

/// The page a screen reader calls [name].
Finder appPage(String name) =>
    find.byWidgetPredicate((w) => w is AppPage && w.name == name);
