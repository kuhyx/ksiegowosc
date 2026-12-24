// A fake server for one screen (http MockClient) and the helpers around it.
import 'dart:convert';

import 'package:design_system/design_system.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:material_ui/material_ui.dart';

http.Response ok(Object j) => http.Response(
  jsonEncode(j),
  200,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

http.Response fail(int status) => http.Response('{"error":"x$status"}', status);

Api fakeApi(Future<http.Response> Function(http.Request req) answer) =>
    Api(Uri.parse('http://localhost:8787'), client: MockClient(answer));

Future<void> show(WidgetTester t, Widget w) async {
  await t.pumpWidget(MaterialApp(theme: buildLightTheme(), home: w));
  await t.pumpAndSettle();
}
