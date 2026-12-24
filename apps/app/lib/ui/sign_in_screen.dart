import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/passkey.dart';
import 'package:kuhy_credit/kuhy_credit.dart';
import 'package:material_ui/material_ui.dart';

/// Passkey sign-in, the first passkey on this PC, or a new device with a
/// one-time code from a signed-in device.
class SignInScreen extends StatefulWidget {
  const new({
    required this.status,
    required this.api,
    required this.passkeys,
    required this.onDone,
    this.demo = false,
    super.key,
  });

  /// The demo app (demo.sh): made-up books, a sign-in with no passkey.
  final bool demo;

  final AuthStatus status;
  final Api api;
  final Passkeys passkeys;
  final VoidCallback onDone;

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _code = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() step) async {
    setState(() => _busy = true);
    try {
      await step();
      widget.onDone();
    } on Object catch (e) {
      if (mounted) showError(context, passkeyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _add({String? code}) async {
    final options = await widget.api.registerOptions(code: code);
    await widget.api.registerVerify(await widget.passkeys.create(options));
  }

  Future<void> _signIn() async {
    final options = await widget.api.loginOptions();
    await widget.api.loginVerify(await widget.passkeys.get(options));
  }

  @override
  Widget build(BuildContext context) {
    final st = widget.status;
    final Widget body;
    if (widget.demo) {
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          FilledButton.icon(
            onPressed: _busy ? null : () => _run(widget.api.demoSignIn),
            icon: const Icon(Icons.science),
            label: const Text('Zaloguj do wersji demo'),
          ),
          const SizedBox(height: AppSpacing.md),
          const Text(
            'DEBUG ONLY: tylko do testów, nie używaj tej aplikacji. Dane są '
            'zmyślone, a serwer demo działa na komputerze. Nic nie trafia do '
            'prawdziwych ksiąg.',
          ),
        ],
      );
    } else if (st.host == null) {
      body = const Text(
        'Passkey nie działa na adresie IP. Otwórz http://localhost:8787.',
      );
    } else if (!widget.passkeys.supported) {
      body = const Text('Ta wersja aplikacji nie ma jeszcze passkeyów.');
    } else {
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (st.canAddFirst)
            FilledButton.icon(
              onPressed: _busy ? null : () => _run(_add),
              icon: const Icon(Icons.key),
              label: const Text('Utwórz passkey na tym komputerze'),
            )
          else ...[
            FilledButton.icon(
              onPressed: _busy || st.passkeys == 0 ? null : () => _run(_signIn),
              icon: const Icon(Icons.login),
              label: const Text('Zaloguj passkeyem'),
            ),
            const SizedBox(height: AppSpacing.xl),
            const Text(
              'Nowe urządzenie? Na zalogowanym urządzeniu kliknij '
              '„Dodaj urządzenie” i wpisz tu kod.',
            ),
            const SizedBox(height: AppSpacing.sm),
            TextField(
              controller: _code,
              decoration: const InputDecoration(
                labelText: 'Kod',
                hintText: 'ABCD-EFGH',
              ),
              onChanged: (_) => setState(() {}),
            ),
            const SizedBox(height: AppSpacing.sm),
            OutlinedButton(
              onPressed: _busy || _code.text.trim().length < 8
                  ? null
                  : () => _run(() => _add(code: _code.text.trim())),
              child: const Text('Dodaj passkey'),
            ),
          ],
        ],
      );
    }
    return Scaffold(
      appBar: AppBar(title: const Text('Księgowość: zaloguj się')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 480),
          child: ListView(
            padding: const EdgeInsets.all(AppSpacing.lg),
            shrinkWrap: true,
            children: [
              body,
              const SizedBox(height: AppSpacing.xl),
              const KuhyCredit(),
            ],
          ),
        ),
      ),
    );
  }
}
