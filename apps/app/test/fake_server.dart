// The fake server and passkeys that app_test.dart runs the whole app against.
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/app.dart';
import 'package:ksiegowosc_app/passkey.dart';
import 'package:ksiegowosc_app/push.dart';
import 'package:material_ui/material_ui.dart';

import 'fake_steps.dart';

class FakePasskeys implements Passkeys {
  final calls = <String>[];

  @override
  bool get supported => true;

  @override
  Future<Map<String, Object?>> create(Map<String, Object?> options) async {
    calls.add('create ${options['challenge']}');
    return {'id': 'k1', 'type': 'public-key'};
  }

  @override
  Future<Map<String, Object?>> get(Map<String, Object?> options) async {
    calls.add('get ${options['challenge']}');
    return {'id': 'k1', 'type': 'public-key'};
  }
}

/// A tiny server: one passkey slot, one session flag, one due row.
class FakeServer {
  bool signedIn = false;
  int passkeys = 0;

  /// The session ends on the next /api/due, /api/books or /api/taxes
  /// (server restart, 7 days over).
  bool expireOnDue = false;

  /// /api/due: 'one' row, 'none', or 'fail' (a 500).
  String dueMode = 'one';

  /// /api/balance: 'one' saved balance, 'none' saved, or 'fail' (a 500).
  String balanceMode = 'one';

  /// /api/bank: 'ended' (UniCredit, the phone can renew it), 'fine' (100
  /// days left), 'new' (never linked on the PC), or 'fail' (a 500);
  /// /api/bank/link: [bankLinkStatus] 200 gives the bank's address.
  String bankMode = 'fine';

  /// /api/ksef/key: 'fine' (no warning yet), 'ends' (in 5 days), 'ended',
  /// or 'fail' (a 500).
  String keyMode = 'fine';

  /// /api/taxes: 'draft' (November not booked, PIT a draft), 'booked'
  /// (PIT final with a transfer, VAT unknown), or 'fail' (a 500).
  String taxesMode = 'draft';
  int bankLinkStatus = 200;
  final posts = <String, Object?>{};
  bool agentOn = true;
  final books = <String>[];

  /// The paths GET asked for, in order.
  final gotten = <String>[];

  late final client = MockClient((req) async {
    final p = req.url.path;
    if (req.method == 'GET') gotten.add(p);
    if (req.method == 'POST' && p != '/api/files') {
      posts[p] = jsonDecode(req.body);
    }
    http.Response ok(Object j) => http.Response(
      jsonEncode(j),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );
    if (stepsRoute(req, signedIn: signedIn) case final r?) return r;
    switch (p) {
      case '/api/auth/status':
        return ok({
          'signedIn': signedIn,
          'passkeys': passkeys,
          'canAddFirst': passkeys == 0,
          'host': 'localhost',
        });
      case '/api/auth/register/options':
      case '/api/auth/login/options':
        return ok({'challenge': 'c-$p'});
      case '/api/auth/register/verify':
        passkeys++;
        signedIn = true;
        return ok({'ok': true});
      case '/api/auth/login/verify':
      case '/api/auth/demo':
        signedIn = true;
        return ok({'ok': true});
      case '/api/note/phone':
        return ok({'key': 'phone-key', 'phones': 1});
      case '/api/auth/logout':
        signedIn = false;
        return ok({'ok': true});
      case '/api/firm':
        return ok({
          'sections': [
            {
              'title': 'Firma',
              'rows': [
                {'label': 'NIP', 'value': '1234563218', 'copy': '1234563218'},
              ],
            },
          ],
          'warnings': <Object?>[],
          'source': 'biuro (kopia 2026-12-10) i tax.json',
        });
      case '/api/pit36':
        return ok({
          'sections': [
            {
              'title': 'Wynik PIT-36 za 2026',
              'rows': [
                {'label': 'Zwrot z urzędu skarbowego', 'value': '3 600,00 zł'},
              ],
            },
          ],
          'warnings': ['Brak jeszcze PIT-11 za 2026 od drugiego płatnika.'],
          'source': 'księgi z biura; to podgląd, nic nie jest wysyłane',
        });
      case '/api/official/ids':
        return ok({
          'nip': '1234563218',
          'jpk': ['a' * 32],
        });
      case '/api/official':
        return ok({
          'today': '2026-12-10',
          'whiteList': {
            'listed': false,
            'requestId': 'r-1',
            'date': '2026-12-10',
          },
          'jpk': [
            {
              'ref': 'a',
              'period': '2026-07',
              'code': 200,
              'description': 'UPO',
              'ok': true,
            },
          ],
        });
      case '/api/auth/code':
        return ok({'code': 'ABCD-EFGH', 'expires': '2026-12-07T10:10:00Z'});
      case '/api/bank':
        if (bankMode == 'fail') return http.Response('{"error":"x"}', 500);
        return ok({
          'bank': 'UniCredit',
          'linked': bankMode == 'fine',
          'until': bankMode == 'new' ? null : '2026-12-01',
          'daysLeft': bankMode == 'fine' ? 100 : null,
          'note': null,
          'ready': bankMode != 'new',
        });
      case '/api/ksef/key':
        if (keyMode == 'fail') return http.Response('{"error":"x"}', 500);
        final left = {'fine': 60, 'ends': 5, 'ended': -2}[keyMode]!;
        return ok({
          'has': true,
          'expires': '2027-03-10',
          'daysLeft': left,
          'warning': left > 14 ? null : 'KSeF: klucz do odczytu wygasa',
        });
      case '/api/bank/link':
        if (bankLinkStatus != 200) {
          return http.Response('{"error":"x"}', bankLinkStatus);
        }
        return ok({'bank': 'UniCredit', 'url': 'https://bank.example/login'});
      case '/api/savings':
        return ok({
          'today': '2026-12-18',
          'bank': null,
          'caps': <Object?>[],
          'wait': {'items': <Object?>[], 'dropped': 0, 'saved': 0},
          'allegro': null,
          'notes': [
            {'title': 'Notatka testowa', 'text': 'Tekst.'},
          ],
        });
      case '/api/balance':
        if (balanceMode == 'fail') return http.Response('{"error":"x"}', 500);
        return ok(
          balanceMode == 'none'
              ? {'balance': null, 'date': null, 'currency': null, 'ops': 0}
              : {
                  'balance': 1234567,
                  'date': '2026-12-08',
                  'currency': 'PLN',
                  'ops': 12,
                },
        );
      case '/api/due':
        if (expireOnDue) signedIn = false;
        if (!signedIn) return http.Response('{"error":"sign in first"}', 401);
        if (dueMode == 'fail') return http.Response('{"error":"x"}', 500);
        if (dueMode == 'none') {
          return ok({'today': '2026-12-07', 'rows': <Object?>[]});
        }
        return ok({
          'today': '2026-12-07',
          'rows': [
            {
              'date': '2026-12-05',
              'kind': 'ZUS',
              'period': '2026-11',
              'amount': 43254,
              'what': 'pay ZUS',
              'check': 'same',
            },
          ],
        });
      case '/api/pay':
        return ok({
          'today': '2026-12-07',
          'warnings': <String>[],
          'diff': false,
          'transfers': [
            {
              'due': '2026-12-21',
              'to': 'mikrorachunek',
              'account': '00000000000000000000000000',
              'amount': 117000,
              'tax': {
                'idType': 'N',
                'id': 'x',
                'period': '26M11',
                'symbol': 'PIT4R',
              },
              'title': '/TI/N1/OKR/26M11/SFP/PIT4R/',
              'what': 'PIT-5 2026-11',
            },
          ],
        });
      case '/api/taxes':
        if (expireOnDue) signedIn = false;
        if (!signedIn) return http.Response('{"error":"sign in first"}', 401);
        if (taxesMode == 'fail') return http.Response('{"error":"x"}', 500);
        final booked = taxesMode == 'booked';
        return ok({
          'today': '2026-12-10',
          'period': '2026-11',
          'booked': booked,
          'total': 186529,
          'items': [
            {
              'kind': 'ZUS',
              'amount': 79929,
              'parts': {'social': 0, 'health': 79929, 'work': 0},
              'paid': true,
              'due': '2026-12-22',
              'payBy': '2026-12-21',
            },
            {
              'kind': 'PIT',
              'amount': 52200,
              'paid': false,
              'due': '2026-12-21',
              'payBy': '2026-12-18',
              'draft': !booked,
              'diff': booked,
              if (booked)
                'transfer': {
                  'due': '2026-12-21',
                  'to': 'mikrorachunek',
                  'account': '11111111111111111111111111',
                  'amount': 52200,
                  'tax': {'period': '26M11', 'symbol': 'PIT5'},
                  'title': '/TI/N1/OKR/26M11/SFP/PIT5/',
                  'what': 'PIT-5 2026-11',
                },
            },
            {
              'kind': 'VAT',
              'amount': booked ? null : 0,
              'paid': false,
              'due': '2026-12-28',
              'payBy': '2026-12-09',
            },
          ],
        });
      case '/api/books':
        books.add(req.url.queryParameters['year'] ?? '');
        if (expireOnDue) signedIn = false;
        if (!signedIn) return http.Response('{"error":"sign in first"}', 401);
        Map<String, Object?> sale(
          String n,
          String st,
          String? pd,
          String? dd,
        ) => {
          'number': n,
          'date': '2026-11-30',
          'party': 'Client Inc',
          'country': 'US',
          'net': 350000,
          'vat': null,
          'ksef': null,
          'status': st,
          'paidOn': pd,
          'dueOn': dd,
          if (n.startsWith('1/'))
            'copy': {
              'client': {
                'name': 'Client Inc',
                'street': '1 Main St',
                'postCode': '10001',
                'city': 'New York',
                'country': 'US',
                'taxId': '111111111',
              },
              'lines': [
                {
                  'name': 'Software development',
                  'unit': 'szt.',
                  'quantity': 1,
                  'unitNet': 350000,
                  'vat': 'np',
                },
              ],
              'currency': 'PLN',
              'saleType': 'service',
              'paymentDays': 14,
              'issued': '2026-11-30',
              'sold': '2026-11-30',
            },
        };
        if (req.url.queryParameters['year'] == '2025') {
          return ok({
            'year': 2025,
            'sales': <Object?>[],
            'costs': <Object?>[],
            'months': <Object?>[],
            'byCategory': <Object?>[],
            'total': {'income': 0, 'costs': 0, 'gain': 0},
          });
        }
        return ok({
          'year': 2026,
          'sales': [
            sale('1/11/2026', 'sent', null, '2026-12-14'),
            sale('2/11/2026', 'sent', null, null),
            sale('3/11/2026', 'paid', '2026-12-01', '2026-12-14'),
            sale('4/11/2026', 'paid', null, null),
          ],
          'costs': [
            {
              'number': 'K/1',
              'date': '2026-11-03',
              'party': 'Biuro',
              'country': 'PL',
              'net': 20000,
              'vat': 4600,
              'ksef': 'K-1',
              'category': 'Usługi księgowe',
            },
          ],
          'byCategory': [
            {'category': 'Usługi księgowe', 'net': 20000},
            {'category': '', 'net': 0},
          ],
          'months': [
            {
              'period': '2026-11',
              'income': 1500000,
              'costs': 0,
              'gain': 1500000,
            },
          ],
          'total': {'income': 1500000, 'costs': 0, 'gain': 1500000},
        });
      case '/api/forms':
        return ok({
          'year': 2027,
          'per': 'month',
          'revenue': 18000000,
          'costs': 0,
          'social': 520164,
          'rate': 12,
          'rates': [12, 8.5],
          'forms': [
            {
              'form': 'ryczalt12',
              'label': 'Ryczałt (12%)',
              'tax': 2037800,
              'health': 996696,
              'total': 3034496,
              'onHand': 14445340,
            },
          ],
          'breakEven': {'skala': 3346900, 'liniowy': 4268600},
          'notes': <String>[],
        });
      case '/api/files':
        if (req.method == 'POST') {
          return ok({'name': 'z-telefonu/${req.url.queryParameters['name']}'});
        }
        return ok({'files': <Object?>[]});
      case '/api/ask':
        if (!agentOn) {
          return http.Response('{"error":"no Anthropic API key"}', 503);
        }
        return ok({
          'answer': 'Tak: art. 22p ust. 4 PIT (Dz.U. 2026 poz. 592)',
          'tools': [
            {
              'name': 'get_provision',
              'input': {'cite': 'art. 22p ust. 4 PIT'},
            },
          ],
          'model': 'm',
        });
    }
    return http.Response('{"error":"nope"}', 404);
  });
}

Widget app(FakeServer s, Passkeys k, {PhonePush? push, bool demo = false}) =>
    KsiegowoscApp(
      api: Api(Uri.parse('http://localhost:8787'), client: s.client),
      passkeys: k,
      push: push,
      demo: demo,
    );
