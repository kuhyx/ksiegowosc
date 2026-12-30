import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/legal/base.dart';
import 'package:ksiegowosc_app/phone/check.dart';

const unit = Unit(
  kind: 'act',
  source: 'PIT',
  cite: 'art. 22p ust. 1 PIT',
  ref: 'Dz.U. 2020 poz. 1',
  date: '2020-01-02',
  text: 'Płatność ponad 15 000 zł na rachunek spoza wykazu w terminie 7 dni.',
);

void main() {
  test('a cite of what was not sent is marked', () {
    for (final cite in [
      'art. 23 ust. 1 PIT',
      'art. 22p ust. 9 PIT',
      'art. 22p ust. 1 VAT',
      'art. 22p–22r PIT',
      'art. 22p ustawy o PIT',
      'Dz.U. 2026 poz. 9',
      'docs/legal/x.md',
      '0114-KDIP1-1.4012.1.2026.1.AB',
    ]) {
      expect(checked('Tak: $cite.', [unit]).text, contains(unknownMark));
    }
    expect(
      checked('art. 22p ust. 1 PIT, Dz.U. 2020 poz. 1', [unit]).text,
      isNot(contains(unknownMark)),
    );
    expect(checked('Tak.', [unit]).note, contains('0 §'));
  });

  test('a short article, a section, a list and a quotation are checked', () {
    const whole = Unit(
      kind: 'act',
      source: 'OP',
      cite: 'art. 70 OP',
      ref: 'Dz.U. 2020 poz. 2',
      date: '2020-01-02',
      text:
          '§ 1. Zobowiązanie przedawnia się z upływem 5 lat. '
          '§ 6. Bieg terminu zawiesza: 1) wniosek podatnika.',
    );
    const section = Unit(
      kind: 'act',
      source: 'RMF-odsetki',
      cite: '§ 12 RMF-odsetki',
      ref: 'Dz.U. 2020 poz. 3',
      date: '2020-01-02',
      text: '1. Odsetki zaokrągla się do pełnych złotych.',
    );
    bool marked(String answer) =>
        checked(answer, const [whole, section]).text.contains(unknownMark);
    expect(marked('Zob. art. 70 § 1 OP.'), isFalse);
    expect(marked('Zob. art. 70 § 3 OP.'), isTrue);
    expect(marked('Zob. art. 70 § 6 pkt 1 OP.'), isFalse);
    expect(marked('Zob. art. 70 § 6 pkt 2 OP.'), isTrue);
    // The act after the last one counts for the whole list.
    expect(marked('Zob. art. 70 § 1, art. 70 § 6 OP.'), isFalse);
    expect(marked('Zob. art. 70 § 1 albo inaczej art. 70 § 6 OP.'), isTrue);
    expect(marked('Zob. § 12 RMF-odsetki.'), isFalse);
    expect(marked('Zob. § 70 OP.'), isTrue);
  });

  test('a cite inside words copied from the law is the law’s own', () {
    const law = Unit(
      kind: 'act',
      source: 'PIT',
      cite: 'art. 22p ust. 1 PIT',
      ref: 'Dz.U. 2020 poz. 1',
      date: '2020-01-02',
      text: 'Podatnicy, o których mowa w art. 99, nie zaliczają kosztu.',
    );
    bool marked(String answer) =>
        checked(answer, const [law]).text.contains(unknownMark);
    expect(
      marked('Ustawa: „o których mowa w art. 99, nie zaliczają”.'),
      isFalse,
    );
    expect(
      marked('Ustawa: „o których mowa w art. 98, nie zaliczają”.'),
      isTrue,
    );
    expect(marked('„Podatnicy, o których mowa” to art. 99.'), isTrue);
  });

  test('the small model needs a cite and only the units’ numbers', () {
    const c = ' (art. 22p ust. 1 PIT)';
    expect(trusted('Ponad 15 000 złotych, siedem dni$c', [unit]), isTrue);
    for (final bad in [
      'Ponad 15 000 zł',
      'Stawka 19%$c',
      'Czternaście dni$c',
      'Dwanaście miesięcy$c',
      'Siedemset złotych$c',
      'Opłatę tygodniową$c',
      '7 miesięcy$c',
      'Do końca kwietnia$c',
    ]) {
      expect(trusted(bad, [unit]), isFalse, reason: bad);
    }
  });

  test('a date, a day of the month and tys. are checked whole', () {
    const c = ' (art. 22p ust. 1 PIT)';
    const law = Unit(
      kind: 'act',
      source: 'PIT',
      cite: 'art. 22p ust. 1 PIT',
      text:
          '1. Termin: 20 lutego, w lutym, art. 7, 7) i pkt 9. Zapłata do 25. '
          'dnia, limit 200 tys. zł albo 1,2 mln zł, siedem dni od 7-go marca.\n'
          '2. Stawka wg ust. 3 i 4.',
    );
    for (final good in [
      'Do 20 lutego$c',
      'W lutym$c',
      'Do 25 dnia$c',
      'Do 25-go dnia$c',
      'Limit 200 000 zł$c',
      'Limit dwieście tysięcy złotych$c',
      'Limit 1 200 000 zł$c',
      'Od 7 marca$c',
    ]) {
      expect(trusted(good, [law]), isTrue, reason: good);
    }
    for (final bad in [
      'Do 7 lutego$c',
      'Do 25 lutego$c',
      'Do 25. marca$c',
      'Limit 200 zł$c',
      'Limit 1000 zł$c',
      'Do 25 zł$c',
      'Liczba 9$c',
      'Liczba 2$c',
      'Liczba 4$c',
      'Liczba 1$c',
    ]) {
      expect(trusted(bad, [law]), isFalse, reason: bad);
    }
  });
}
