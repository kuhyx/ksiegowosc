// /api/books parsed: a cost with VAT and a KSeF number.
import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/books.dart';

void main() {
  test('sales and costs, months and the year', () {
    final b = BooksAnswer.fromJson({
      'year': 2026,
      'sales': <Object?>[],
      'costs': [
        {
          'number': 'K/1',
          'date': '2026-07-03',
          'party': 'Biuro',
          'country': 'PL',
          'net': 20000,
          'vat': 4600,
          'ksef': '5260250274-20260703-X',
        },
      ],
      'months': <Object?>[],
      'total': {'income': 0, 'costs': 20000, 'gain': -20000},
    });
    expect(b.costs.single.vat, 4600);
    expect(b.costs.single.ksef, '5260250274-20260703-X');
    expect(b.total.period, '2026');
    expect(b.total.gain, -20000);
  });

  test("the tax bar follows the year's real form", () {
    BookMonth y(int income, int gain) =>
        BookMonth(period: '2026', income: income, costs: 0, gain: gain);
    final low = taxStep('ryczalt12', y(1000000, 0));
    expect(low.limit, ryczaltSteps.first);
    expect(low.counts, 'przychód');
    expect(low.label, 'Wyższa zdrowotna od 60\u00a0000,00 zł (ryczałt)');
    expect(taxStep('ryczalt12', y(10000000, 0)).limit, ryczaltSteps.last);
    final top = taxStep('ryczalt12', y(40000000, 0));
    expect(top.label, 'Zdrowotna: najwyższy próg (ryczałt)');
    expect(top.limit, ryczaltSteps.last);
    expect(taxStep('liniowy', y(0, -5)).value, 0);
    expect(taxStep('liniowy', y(0, 5)).limit, solidarityThreshold);
    expect(taxStep('skala', y(0, 7)).value, 7);
  });
}
