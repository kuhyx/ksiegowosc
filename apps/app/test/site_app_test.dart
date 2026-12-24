import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/main.dart' as entry;

void main() {
  test('the site build talks to the server in the page', () {
    final api = entry.platformApi(site: true);
    expect(api.base.path, '/');
    expect(api.native, isFalse);
  });
}
