/// Finding pages, which draw no title.
library;

import 'package:design_system/design_system.dart';
import 'package:flutter_test/flutter_test.dart';

/// The page a screen reader calls [name].
Finder appPage(String name) =>
    find.byWidgetPredicate((w) => w is AppPage && w.name == name);
