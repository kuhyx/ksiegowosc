/// The official pages' forms, filled in for you on the phone (WebScreen):
/// your NIP, PESEL or JPK number typed into the page's own fields, as you
/// would type them. Each script only runs on the page's own address, waits
/// up to 10 s for the field, never types over what is there, and fails
/// quietly (the page then is as it was). Fields read from each site on
/// 2026-12-10 (docs/official.md).
library;

/// Your own ids for the forms (GET /api/official/ids); never shown or kept.
class OfficialIds {
  const new({required this.nip, this.pesel, this.jpk = const []});

  factory fromJson(Map<String, Object?> j) => OfficialIds(
    nip: j['nip'] as String? ?? '',
    pesel: j['pesel'] as String?,
    jpk: [for (final r in j['jpk'] as List? ?? const []) '$r'],
  );

  final String nip;
  final String? pesel;

  /// The JPK_V7 reference numbers, the newest first.
  final List<String> jpk;

  String? get goodNip => RegExp(r'^\d{10}$').hasMatch(nip) ? nip : null;
  String? get goodPesel =>
      pesel != null && RegExp(r'^\d{11}$').hasMatch(pesel!) ? pesel : null;
  String? get goodRef =>
      jpk.isNotEmpty && RegExp(r'^[0-9a-f]{32}$').hasMatch(jpk.first)
      ? jpk.first
      : null;
}

/// Makes the script for a page from your ids; null: nothing to fill.
typedef Fill = String? Function(OfficialIds ids);

/// Waits up to 10 s for [sel], then runs [body] with `el` (the field) and
/// `set(el, v)`, which types v into an empty field and tells the page
/// (input, change, blur: Klient JPK_WEB takes a value only on blur), true
/// when it did.
String _wait(String sel, String body) =>
    '''
(function () {
  var t = Date.now();
  function set(e, v) {
    if (!e || e.value) return false;
    e.value = v;
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new Event('change', { bubbles: true }));
    e.dispatchEvent(new Event('blur'));
    return true;
  }
  function go() {
    try {
      var el = document.querySelector('@SEL');
      if (!el) { if (Date.now() - t < 10000) setTimeout(go, 300); return; }
      @BODY
    } catch (e) {}
  }
  go();
})();
'''
        .replaceAll('@SEL', sel)
        .replaceAll('@BODY', body);

/// podatki.gov.pl generator: NIP chosen, typed, searched (no captcha).
String? fillMikrorachunek(OfficialIds ids) {
  final nip = ids.goodNip;
  if (nip == null) return null;
  return _wait('#NIPTextBox', '''
var r = document.getElementById('radioNIP');
if (r && !r.checked) r.click();
if (set(el, '@NIP')) {
  var b = document.querySelector('button[onclick="search()"]');
  if (b) b.click();
}''').replaceAll('@NIP', nip);
}

/// eskladka.pl: NIP first (the page's default), PESEL second when known.
/// Not sent: the page checks you are a person (reCAPTCHA) when you press
/// SPRAWDŹ yourself.
String? fillNrs(OfficialIds ids) {
  final nip = ids.goodNip;
  if (nip == null) return null;
  final pesel = ids.goodPesel;
  final second = pesel == null
      ? ''
      : r'''
if (!$('#SecoundIdA').val()) {
  $('#sel2').val('PESEL').trigger('change');
  setTimeout(function () {
    $('#SecoundIdA').val('@PESEL').trigger('input').trigger('change');
  }, 300);
}'''
            .replaceAll('@PESEL', pesel);
  return _wait('#FirstId[name=Nip]', r'''
var $ = window.jQuery;
if (!$ || el.value) return;
$(el).val('@NIP').trigger('input').trigger('change');
@SECOND''').replaceAll('@NIP', nip).replaceAll('@SECOND', second);
}

/// Klient JPK_WEB status: the newest JPK_V7's reference number, checked.
String? fillJpk(OfficialIds ids) {
  final ref = ids.goodRef;
  if (ref == null) return null;
  return _wait('#refNumber', '''
if (set(el, '@REF')) {
  var b = (el.closest('form') || document).querySelector('button.akmf-btn-main') ||
    document.querySelector('button.akmf-btn-main');
  if (b) setTimeout(function () { b.click(); }, 200);
}''').replaceAll('@REF', ref);
}

/// CEIDG search: NIP typed and searched (no captcha).
String? fillCeidg(OfficialIds ids) {
  final nip = ids.goodNip;
  if (nip == null) return null;
  return _wait('#nip', '''
if (set(el, '@NIP')) {
  var b = el.form && el.form.querySelector('button[type=submit]');
  if (b) setTimeout(function () { b.click(); }, 200);
}''').replaceAll('@NIP', nip);
}
