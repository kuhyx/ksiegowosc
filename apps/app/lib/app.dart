import 'dart:async';

import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/passkey.dart';
import 'package:ksiegowosc_app/push.dart';
import 'package:ksiegowosc_app/ui/home_screen.dart';
import 'package:ksiegowosc_app/ui/sign_in_screen.dart';
import 'package:material_ui/material_ui.dart';

class KsiegowoscApp extends StatelessWidget {
  const new({
    required this.api,
    required this.passkeys,
    this.push,
    this.demo = false,
    super.key,
  });

  /// The made-up demo app, for Claude's checks only: a DEBUG band on every
  /// screen and DEBUG ONLY as its title, demo sign-in.
  final bool demo;

  final Api api;
  final Passkeys passkeys;

  /// Phone notes (lib/push.dart); null in tests that leave them out.
  final PhonePush? push;

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: demo ? 'DEBUG ONLY' : 'Księgowość',
    // Our own DEBUG band stands in for Flutter's (same word, same corner).
    debugShowCheckedModeBanner: !demo,
    theme: buildLightTheme(),
    darkTheme: buildDarkTheme(),
    builder: demo
        ? (context, child) => Banner(
            message: 'DEBUG',
            location: BannerLocation.topEnd,
            color: Colors.red,
            child: child,
          )
        : null,
    home: AuthGate(api: api, passkeys: passkeys, push: push, demo: demo),
  );
}

/// Shows the tabs only with a session; anything else gets the sign-in
/// screen. A 401 from any call comes back here (the screens' callbacks).
class AuthGate extends StatefulWidget {
  const new({
    required this.api,
    required this.passkeys,
    this.push,
    this.todo,
    this.demo = false,
    super.key,
  });

  final bool demo;

  /// What to open first ([HomeScreen.todo]).
  final ValueNotifier<String?>? todo;

  final Api api;
  final Passkeys passkeys;
  final PhonePush? push;

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  late Future<AuthStatus> _status = _load();

  /// The status; the phone's note check starts too (its key needs a session).
  Future<AuthStatus> _load() async {
    await widget.api.restore();
    final st = await widget.api.status();
    unawaited(widget.push?.register(widget.api, signedIn: st.signedIn));
    return st;
  }

  void _refresh() => setState(() {
    _status = _load();
  });

  @override
  Widget build(BuildContext context) => FutureBuilder<AuthStatus>(
    future: _status,
    builder: (context, snap) {
      if (snap.hasError) {
        // No answer and no copy yet (docs/offline.md): try again by hand.
        return Scaffold(
          body: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              EmptyState(
                icon: Icons.cloud_off,
                title: 'Brak połączenia z serwerem',
                message: '${snap.error}',
              ),
              FilledButton(
                onPressed: _refresh,
                child: const Text('Spróbuj ponownie'),
              ),
            ],
          ),
        );
      }
      final st = snap.data;
      if (st == null) {
        return const Scaffold(body: Center(child: CircularProgressIndicator()));
      }
      if (!st.signedIn) {
        return SignInScreen(
          status: st,
          api: widget.api,
          passkeys: widget.passkeys,
          onDone: _refresh,
          demo: widget.demo,
        );
      }
      return HomeScreen(
        api: widget.api,
        onSignedOut: _refresh,
        push: widget.push,
        todo: widget.todo,
      );
    },
  );
}
