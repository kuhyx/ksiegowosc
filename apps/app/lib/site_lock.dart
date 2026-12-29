/// The in-app browser (WebScreen) stays on the site it was opened for: a link
/// to some other site does not open.
library;

/// The sites of the state: each may send you on to the others.
const _state = {'gov.pl', 'zus.pl', 'eskladka.pl'};

/// Where the state's login page sends you when you log in with your bank.
const _banks = {
  'aliorbank.pl',
  'bankmillennium.pl',
  'bnpparibas.pl',
  'bosbank.pl',
  'credit-agricole.pl',
  'erste.pl',
  'ing.pl',
  'ingbank.pl',
  'inteligo.pl',
  'ipko.pl',
  'mbank.pl',
  'mojeid.pl',
  'pekao.com.pl',
  'pekao24.pl',
  'pkobp.pl',
  'santander.pl',
  'velobank.pl',
};

/// The site of the page [u]: mbank.pl of online.mbank.pl. All of gov.pl is
/// one site; "com.pl" is none, so there the name is one part longer.
String siteOf(Uri u) {
  final parts = u.host.split('.');
  final shared = RegExp(r'(^|\.)(com|org|net|edu|waw)\.pl$');
  final n = shared.hasMatch(u.host) ? 3 : 2;
  return parts.skip(parts.length > n ? parts.length - n : 0).join('.');
}

/// Whether the browser opened for [start] may show [to]. An address that is
/// no web page (blob:, about:, an app's own) is not a site, so it may.
bool mayGo(Uri start, Uri to) {
  if (!to.isScheme('https') && !to.isScheme('http')) return true;
  final own = siteOf(start);
  final site = siteOf(to);
  return site == own ||
      _state.contains(own) && (_state.contains(site) || _banks.contains(site));
}
