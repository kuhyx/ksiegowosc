import 'dart:math' as math;

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/books.dart';
import 'package:ksiegowosc_app/savings.dart';
import 'package:ksiegowosc_app/savings_api.dart';
import 'package:ksiegowosc_app/ui/allegro_paste.dart';
import 'package:ksiegowosc_app/ui/loader.dart';
import 'package:ksiegowosc_app/ui/parts.dart';
import 'package:ksiegowosc_app/ui/savings_parts.dart';
import 'package:material_ui/material_ui.dart';

/// Oszczędzanie (docs/spending.md): what the bank lines and the Allegro
/// orders say about where the money goes, and where it could cost less.
/// The bank part comes with the daily fetch by itself; the Allegro orders
/// come from the page "Kupione", pasted in the box at the bottom (or
/// `ksiegowosc bank allegro FILE` on the PC). Your own notes (what you found
/// out and decided) come from ~/.config/ksiegowosc/savings.json.
class SavingsScreen extends StatefulWidget {
  const new({required this.api, required this.onSignedOut, super.key});

  final Api api;
  final VoidCallback onSignedOut;

  @override
  State<SavingsScreen> createState() => _SavingsScreenState();
}

class _SavingsScreenState extends State<SavingsScreen> {
  late Future<Savings> _data = widget.api.savings();

  void _reload() => setState(() {
    _data = widget.api.savings();
  });

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Oszczędzanie'),
      actions: [
        IconButton(
          tooltip: 'Odśwież',
          onPressed: _reload,
          icon: const Icon(Icons.refresh),
        ),
      ],
    ),
    body: Loader<Savings>(
      future: _data,
      onSignedOut: widget.onSignedOut,
      builder: (context, s) => [
        if (s.bank == null && s.allegro == null && s.notes.isEmpty)
          const EmptyState(
            icon: Icons.savings,
            title: 'Jeszcze nic',
            message:
                'Wyciągi przyjdą z codziennym pobraniem z banku; zamówienia '
                'z Allegro wklej poniżej.',
          ),
        if (s.bank case final b?) _Totals(b, s.allegro),
        if (s.notes.isNotEmpty) _Notes(s.notes),
        if (s.ideas.isNotEmpty) _Ideas(s.ideas),
        if (s.caps.isNotEmpty) _Caps(s.caps),
        if (s.wait.isNotEmpty || s.dropped > 0) _WaitCard(s),
        if (s.bank case final b?) ..._bank(context, b),
        if (s.allegro case final a?) ..._allegro(context, a),
        AllegroPaste(
          api: widget.api,
          first: s.allegro == null,
          onSignedOut: widget.onSignedOut,
          onAdded: _reload,
        ),
      ],
    ),
  );
}

/// Spent a month and a year, and Allegro in the last 12 months.
class _Totals extends StatelessWidget {
  const new(this.b, this.a);

  final BankSpend b;
  final AllegroSpend? a;

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: SmallSum(
              label: 'Wydajesz miesięcznie',
              grosze: b.perMonth,
              under: 'średnio z ${b.months} mies.',
            ),
          ),
          Expanded(
            child: SmallSum(
              label: 'Rocznie',
              grosze: b.perMonth * 12,
              under: 'od ${b.from}',
            ),
          ),
          if (a != null)
            Expanded(
              child: SmallSum(
                label: 'Allegro, 12 mies.',
                grosze: a!.last12,
                under: '${a!.orders} zamówień w sumie',
              ),
            ),
        ],
      ),
    ),
  );
}

/// What you found out and decided (savings.json).
class _Notes extends StatelessWidget {
  const new(this.notes);

  final List<Note> notes;

  @override
  Widget build(BuildContext context) => Section('Co już wiesz', [
    for (final n in notes)
      ListTile(
        contentPadding: EdgeInsets.zero,
        dense: true,
        leading: const Icon(Icons.lightbulb_outline),
        title: Text(n.title),
        subtitle: Text(n.text),
        trailing: n.save == null
            ? null
            : Chip(label: Text(n.save!), visualDensity: VisualDensity.compact),
      ),
  ], under: 'Twoje ustalenia z rozmów o kosztach');
}

/// Where it could cost less, the biggest saving first.
class _Ideas extends StatelessWidget {
  const new(this.ideas);

  final List<Idea> ideas;

  @override
  Widget build(BuildContext context) => Section('Gdzie można taniej', [
    for (final i in ideas)
      ListTile(
        contentPadding: EdgeInsets.zero,
        dense: true,
        leading: const Icon(Icons.trending_down),
        title: Text(i.text),
        trailing: i.year == null
            ? null
            : Text(
                '~${zl(i.year!)}/rok',
                style: Theme.of(context).textTheme.labelLarge,
              ),
      ),
  ]);
}

/// The monthly limits: this month so far, and at this pace.
class _Caps extends StatelessWidget {
  const new(this.caps);

  final List<Cap> caps;

  @override
  Widget build(BuildContext context) {
    final s = context.statusColors;
    return Section('Limity w tym miesiącu', [
      for (final c in caps) ...[
        Text(
          '${c.words}: ${zl(c.spent)} z ${zl(c.limit)}'
          '${c.pace > c.limit ? ', w tym tempie ${zl(c.pace)}' : ''}',
        ),
        Padding(
          padding: const EdgeInsets.only(
            top: AppSpacing.xs,
            bottom: AppSpacing.sm,
          ),
          child: LinearProgressIndicator(
            value: c.limit > 0 ? math.min(1, c.spent / c.limit) : 1,
            color: c.spent > c.limit
                ? s.danger
                : c.pace > c.limit
                ? s.warning
                : s.success,
          ),
        ),
      ],
    ], under: 'Ustawiasz je na PC: ksiegowosc bank cap SŁOWA ZŁ');
  }
}

/// The buys you sleep on, and what the dropped ones saved.
class _WaitCard extends StatelessWidget {
  const new(this.s);

  final Savings s;

  @override
  Widget build(BuildContext context) => Section('Poczekaj dobę', [
    for (final w in s.wait)
      ListTile(
        contentPadding: EdgeInsets.zero,
        dense: true,
        leading: Icon(w.ready ? Icons.help_outline : Icons.bedtime),
        title: Text(w.grosze == null ? w.what : '${w.what}, ${zl(w.grosze!)}'),
        subtitle: Text(
          w.ready ? 'Minęła doba: kupić czy odpuścić?' : 'Od ${w.since}',
        ),
      ),
    Text('Odpuszczone: ${s.dropped}, zaoszczędzone ${zl(s.waitSaved)}.'),
  ], under: 'ksiegowosc bank wait RZECZ ZŁ, rano: bought albo drop');
}

/// The bank part: the months, the groups, the payees, what repeats.
List<Widget> _bank(BuildContext context, BankSpend b) {
  final labels = [
    ...{
      for (final m in b.monthly)
        for (final p in m.parts) p.label,
    },
  ];
  final colors = chartColors(context, labels.length);
  return [
    Section('Wydatki w miesiącach', [
      SizedBox(
        height: 180,
        child: Bars(
          columns: [
            for (final m in b.monthly)
              (
                monthShort(m.month),
                [
                  for (final p in m.parts)
                    (colors[labels.indexOf(p.label)], p.grosze),
                ],
                '${m.month}: ${zl(m.total)}',
              ),
          ],
        ),
      ),
      const SizedBox(height: AppSpacing.sm),
      Legend([for (final (i, l) in labels.indexed) (colors[i], l)]),
    ], under: 'Bez podatków, ZUS, oszczędności i przelewów między kontami'),
    Section('Na co idą pieniądze', [
      SmallTable(
        head: const ['Grupa', 'Miesięcznie', 'Rocznie', '%'],
        rows: [
          for (final g in b.groups)
            [g.label, zl(g.month), zl(g.year), '${g.share}%'],
        ],
        shares: [for (final g in b.groups) g.share / 100],
      ),
    ]),
    if (b.payees.isNotEmpty)
      Section('Komu płacisz najwięcej', [
        SmallTable(
          head: const ['Odbiorca', 'Rocznie', 'Razy'],
          rows: [
            for (final p in b.payees)
              ['${p.payee}\n${p.label}', zl(p.year), '${p.n}'],
          ],
        ),
      ]),
    if (b.repeats.isNotEmpty)
      Section('Co miesiąc', [
        SmallTable(
          head: const ['Co', 'Miesięcznie', 'Uwagi'],
          rows: [
            for (final r in b.repeats)
              [
                '${r.payee}\n${r.label}',
                zl(r.month),
                [
                  if (r.stopped) 'ustało (${r.last})',
                  if (r.rise != null) 'podrożało o ${zl(r.rise!)}',
                  if (!r.stopped && r.rise == null) '${r.months} mies.',
                ].join(', '),
              ],
          ],
        ),
      ], under: 'Subskrypcje, rachunki i inne stałe płatności'),
  ];
}

/// The Allegro part: years, 24 months, groups, what you buy again, the
/// biggest buys.
List<Widget> _allegro(BuildContext context, AllegroSpend a) {
  final c = Theme.of(context).colorScheme;
  return [
    Section(
      'Allegro',
      [
        SmallTable(
          head: const ['Rok', 'Razem'],
          rows: [
            for (final y in a.years.reversed) [y.label, zl(y.grosze)],
          ],
        ),
        const SizedBox(height: AppSpacing.md),
        SizedBox(
          height: 140,
          child: Bars(
            columns: [
              for (final (i, m) in a.months.indexed)
                (
                  i % 3 == 0 ? monthShort(m.label) : '',
                  [(c.primary, m.grosze)],
                  '${m.label}: ${zl(m.grosze)}',
                ),
            ],
          ),
        ),
      ],
      under:
          '${a.orders} zamówień od ${a.from} do ${a.to}, razem ${zl(a.total)}',
    ),
    Section('Allegro: na co', [
      SmallTable(
        head: const ['Grupa', '12 mies.', 'Razem', 'Szt.'],
        rows: [
          for (final g in a.groups)
            [g.group, zl(g.last12), zl(g.total), '${g.n}'],
        ],
        shares: [for (final g in a.groups) g.total / math.max(1, a.total)],
      ),
    ]),
    if (a.repeats.isNotEmpty)
      Section('Kupujesz wiele razy', [
        SmallTable(
          head: const ['Rzecz', 'Szt.', 'Za sztukę', 'Razem'],
          rows: [
            for (final r in a.repeats)
              [
                r.name,
                '${r.qty}',
                [zl(r.min), if (r.max != r.min) zl(r.max)].join('–'),
                zl(r.total),
              ],
          ],
        ),
      ], under: 'Taniej: więcej sztuk naraz, po najniższej cenie'),
    if (a.biggest.isNotEmpty)
      Section('Największe zakupy', [
        SmallTable(
          head: const ['Co', 'Kiedy', 'Ile'],
          rows: [
            for (final o in a.biggest) [o.title, o.date, zl(o.total)],
          ],
        ),
      ]),
  ];
}
