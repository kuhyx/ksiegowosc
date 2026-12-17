// The scripts that fill the official pages' forms on the phone: what they
// type, where, and that bad ids give no script at all.
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/official.dart';
import 'package:ksiegowosc_app/official_fill.dart';

void main() {
  final ref = 'a1b2c3d4' * 4;
  final me = OfficialIds(nip: '1234563218', pesel: '44051401359', jpk: [ref]);

  test('the ids: from the server; only well-formed ones are typed', () {
    final j = OfficialIds.fromJson({
      'nip': '1234563218',
      'pesel': '44051401359',
      'jpk': [ref, 'b' * 32],
    });
    expect(
      (j.goodNip, j.goodPesel, j.goodRef),
      ('1234563218', '44051401359', ref),
    );
    final none = OfficialIds.fromJson(const {});
    expect((none.nip, none.pesel, none.jpk.length), ('', null, 0));
    expect((none.goodNip, none.goodPesel, none.goodRef), (null, null, null));
    const bad = OfficialIds(nip: "1'; x", pesel: '123', jpk: ['../x']);
    expect((bad.goodNip, bad.goodPesel, bad.goodRef), (null, null, null));
    for (final f in [fillMikrorachunek, fillNrs, fillJpk, fillCeidg]) {
      expect(f(bad), isNull);
    }
  });

  test('each page: its own field, your id, a search where no captcha', () {
    expect(mikrorachunek.fill, fillMikrorachunek);
    expect(mikrorachunek.fillHost, 'podatki-arch.mf.gov.pl');
    expect(
      (nrs.fill, jpkStatus.fill, ceidg.fill),
      (fillNrs, fillJpk, fillCeidg),
    );
    expect(eUrzad.fill, isNull);

    final m = fillMikrorachunek(me)!;
    expect(m, contains("querySelector('#NIPTextBox')"));
    expect(m, contains("set(el, '1234563218')"));
    expect(m, contains('search()'));

    final n = fillNrs(me)!;
    expect(n, contains("querySelector('#FirstId[name=Nip]')"));
    expect(n, contains(r"$(el).val('1234563218')"));
    expect(n, contains(r"$('#sel2').val('PESEL')"));
    expect(n, contains(r"$('#SecoundIdA').val('44051401359')"));
    expect(n, isNot(contains('btnSend'))); // you press SPRAWDŹ (reCAPTCHA)
    final noPesel = fillNrs(const OfficialIds(nip: '1234563218'))!;
    expect(noPesel, isNot(contains('sel2')));

    final j = fillJpk(me)!;
    expect(j, contains("querySelector('#refNumber')"));
    expect(j, contains("set(el, '$ref')"));
    expect(j, contains('akmf-btn-main'));

    final c = fillCeidg(me)!;
    expect(c, contains("querySelector('#nip')"));
    expect(c, contains("set(el, '1234563218')"));
    expect(c, contains('button[type=submit]'));
    for (final s in [m, n, j, c]) {
      expect(s, isNot(contains('@'))); // every slot filled
    }
  });
}
