// Which sites the in-app browser may show (site_lock.dart).
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/official.dart';
import 'package:ksiegowosc_app/site_lock.dart';

void main() {
  bool may(String start, String to) => mayGo(Uri.parse(start), Uri.parse(to));

  test('the site of a page', () {
    expect(siteOf(Uri.parse('https://podatki-arch.mf.gov.pl/a')), 'gov.pl');
    expect(siteOf(Uri.parse('https://www.pekao.com.pl')), 'pekao.com.pl');
    expect(siteOf(Uri.parse('https://mbank.pl')), 'mbank.pl');
  });

  test('its own site only; a name that just looks like it is another', () {
    const shop = 'https://app.example.com/a';
    expect(may(shop, 'https://login.example.com/b'), isTrue);
    expect(may(shop, 'https://example.org/'), isFalse);
    expect(may(shop, 'https://example.com.evil.net/'), isFalse);
    expect(may(shop, 'https://login.gov.pl/'), isFalse);
    expect(may(shop, 'blob:https://app.example.com/1'), isTrue);
  });

  test("the state's sites: each other and a bank to log in, no more", () {
    for (final g in officialGroups) {
      for (final o in g.links) {
        expect(may(o.url, 'https://login.gov.pl/'), isTrue, reason: o.url);
        expect(may(o.url, 'https://www.zus.pl/'), isTrue, reason: o.url);
        expect(may(o.url, 'https://online.mbank.pl/'), isTrue, reason: o.url);
        expect(may(o.url, 'https://evil-gov.pl/'), isFalse, reason: o.url);
        expect(may(o.url, 'http://www.example.com/'), isFalse, reason: o.url);
      }
    }
    expect(may('https://www.mbank.pl/', 'https://www.gov.pl/'), isFalse);
  });
}
