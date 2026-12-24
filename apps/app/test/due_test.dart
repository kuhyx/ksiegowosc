import 'package:flutter_test/flutter_test.dart';
import 'package:ksiegowosc_app/due.dart';

void main() {
  test('Polish money form', () {
    expect(pln(123456), '1 234,56 zł');
    expect(pln(123456789), '1 234 567,89 zł');
    expect(pln(5), '0,05 zł');
    expect(pln(-100), '-1,00 zł');
    expect(pln(null), '');
  });

  test('urgency of a row', () {
    const row = DueRow(date: '2026-12-20', kind: 'ZUS', what: 'x', check: '');
    expect(daysTo('2026-12-07', '2026-12-20'), 13);
    expect(daysTo('2026-03-28', '2026-03-30'), 2); // across the DST change
    expect(urgency(row, '2026-12-07'), Urgency.none);
    expect(urgency(row, '2026-12-14'), Urgency.soon);
    expect(urgency(row, '2026-12-21'), Urgency.late);
    const done = DueRow(
      date: '2026-12-20',
      kind: 'ZUS',
      what: 'x',
      check: '',
      provider: ProviderSide(amount: 1, status: 'paid', done: true),
    );
    expect(urgency(done, '2026-12-21'), Urgency.none);
    const diff = DueRow(
      date: '2026-12-20',
      kind: 'ZUS',
      what: 'x',
      check: 'DIFF',
    );
    expect(urgency(diff, '2026-12-07'), Urgency.diff);
  });

  test('rows from the server JSON', () {
    final l = DueList.fromJson({
      'today': '2026-12-07',
      'rows': [
        {
          'date': '2026-12-10',
          'kind': 'ZUS',
          'period': '2026-11',
          'amount': 43254,
          'what': 'pay',
          'check': 'same',
          'provider': {'amount': 43254, 'status': 'unpaid', 'done': false},
          'pay': 43254,
          'note': 'zapłać',
        },
        {'date': '2026-12-21', 'kind': 'PIT-5', 'what': 'x', 'check': ''},
      ],
    });
    expect(l.rows.first.provider!.amount, 43254);
    expect(l.rows.last.amount, isNull);
    expect((l.rows.first.pay, l.rows.first.note), (43254, 'zapłać'));
    expect((l.rows.last.pay, l.rows.last.note), (null, ''));
    expect(
      const DueRow(
        date: '2026-12-20',
        kind: 'ryczałt',
        what: '',
        check: '',
      ).steps,
      '/api/due/steps?kind=rycza%C5%82t&date=2026-12-20',
    );
    expect(daysLabel(0), 'dziś');
    expect(daysLabel(3), 'za 3 dni');
    expect(daysLabel(-2), '2 dni temu');
  });

  test(
    "to set aside: open sums due within 40 days, ours or else the provider's",
    () {
      DueRow row(
        String date, {
        int? amount,
        int? inf,
        int? pay,
        bool done = false,
      }) => DueRow(
        date: date,
        kind: 'ZUS',
        what: 'pay',
        check: '',
        amount: amount,
        pay: pay,
        provider: inf == null
            ? null
            : ProviderSide(amount: inf, status: 'x', done: done),
      );
      final d = DueList(
        today: '2026-12-09',
        rows: [
          row('2026-12-21', amount: 100),
          row('2026-12-22', inf: 50),
          row('2026-12-23', amount: 7, inf: 7, done: true),
          row('2026-12-31'), // a filing: no sum
          row('2026-12-28', amount: 9, inf: 0, pay: 0), // 0 to pay is 0
          row('2027-01-18', amount: 1), // 40 days on: still in
          row('2027-01-19', amount: 1000), // 41 days on: later
        ],
      );
      final a = toSetAside(d);
      expect(a.sum, 151);
      expect(a.rows.map((r) => r.date), [
        '2026-12-21',
        '2026-12-22',
        '2027-01-18',
      ]);
      expect(toSetAside(const DueList(today: '2026-12-09', rows: [])).sum, 0);
    },
  );
}
