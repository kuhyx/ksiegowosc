import 'package:design_system/design_system.dart';
import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/passkey.dart';
import 'package:ksiegowosc_app/ui/official_screen.dart';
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

  /// The last code was too short to be one.
  bool _short = false;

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

  /// A code too short to be one stays here: the server takes five wrong tries.
  Future<void> _useCode() async {
    final code = _code.text.trim();
    if (code.replaceAll(RegExp(r'[\s-]'), '').length < 8) {
      setState(() => _short = true);
      return;
    }
    await _run(() => _add(code: code));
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
            label: const Text('Demo'),
          ),
          const SizedBox(height: AppSpacing.md),
          AppCard(
            padding: EdgeInsets.zero,
            child: ListTile(
              leading: Icon(
                Icons.warning_amber,
                color: context.statusColors.warning,
              ),
              title: const Text('Zmyślone'),
            ),
          ),
        ],
      );
    } else if (st.host == null) {
      body = const Text('Otwórz: http://localhost:8787');
    } else if (!widget.passkeys.supported) {
      body = const HowChips([(Icons.key_off, 'Nieobsługiwane')]);
    } else {
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (st.canAddFirst)
            FilledButton.icon(
              onPressed: _busy ? null : () => _run(_add),
              icon: const Icon(Icons.key),
              label: const Text('Utwórz'),
            )
          else ...[
            // With no passkey here yet there is nothing to sign in with, and
            // a grey key does not say why: just the way to add one.
            if (st.passkeys > 0) ...[
              FilledButton.icon(
                onPressed: _busy ? null : () => _run(_signIn),
                icon: const Icon(Icons.key),
                label: const Text('Zaloguj'),
              ),
              const SizedBox(height: AppSpacing.xl),
            ],
            // A new device: on a signed-in one (for the PC, the phone), this
            // key in Terminy gives the code to type here.
            HowChips([
              if (st.host == 'localhost')
                (Icons.smartphone, 'Telefon')
              else
                (Icons.devices, 'Zalogowane'),
              (Icons.event, 'Terminy'),
              (Icons.add_to_home_screen, 'Urządzenie'),
              (Icons.dialpad, 'Kod'),
            ]),
            const SizedBox(height: AppSpacing.sm),
            TextField(
              controller: _code,
              decoration: InputDecoration(
                labelText: 'Kod',
                hintText: 'ABCD-EFGH',
                errorText: _short ? 'Kod ma 8 znaków' : null,
              ),
              onChanged: (_) => setState(() => _short = false),
              onSubmitted: _busy ? null : (_) => _useCode(),
            ),
            const SizedBox(height: AppSpacing.sm),
            OutlinedButton(
              onPressed: _busy ? null : _useCode,
              child: const Text('Dodaj'),
            ),
          ],
        ],
      );
    }
    return AppPage(
      name: 'Księgowość',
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
