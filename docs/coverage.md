# The tests cover each line

```sh
bun run scripts/coverage-gate.ts
```

- The gate runs `bun test` with coverage on.
- Each source file in git must then reach 100% of its lines.
- The tests must run each `function` in it too.
- The gate skips the test files.
- The gate gives 0% to a file that no test loads.
- Then the gate runs `flutter test --coverage` in `apps/app`.
- Each Dart file in `apps/app/lib` must reach 100% of its lines.
- Only a browser can run `lib/passkey_web.dart`, so the gate skips its count.
- Instead, the gate runs the tests in `apps/app/test/web` in Chrome.
- Chrome gives no coverage, so this part has no count.
- Last, `kcov` runs the `bats` tests in `tests/shell`.
- Each shell script in git must reach 100% of its lines.
- Then `gradle` runs the Kotlin tests of the Android app (`apps/app/android/app/src/test`).
- `Robolectric` runs them on a fake Android on the PC.
- `JaCoCo` counts the lines they run.
- Each Kotlin file in `src/main/kotlin` must reach 100% of its lines.
- The tests must run each `fun` in it too.
- The gate prints the name of each file short of 100%.
- Then the gate gives the exit code 1.
- At 100% in all the files, the gate gives 0.
- The `--no-flutter` flag skips the Flutter part.
- The `--no-shell` flag skips the shell part.
- The `--no-kotlin` flag skips the Kotlin part.

## How we test the shell scripts

- Each test runs a script with a fake HOME in a new, blank folder.
- Fakes take the place of `sudo`, `bun`, `curl`, `adb`, `gh` and the rest.
- Each fake writes its call to a log, so the test can check it.
- A test sets `KSIEGOWOSC_REPO` to point `run.sh` and `phone.sh` at a fake repo.
- With `kcov`, the tests start the git hooks with `bash`, not `sh`.
- `kcov` can not see into `sh`, so it would miss those lines.

## Git runs the gate for you

- `.githooks/pre-commit` runs the gate before each commit.
- The repo is public, so `.githooks/pre-push` checks each commit and message first.
- It refuses the push if one holds a value from `~/.config/ksiegowosc/private-values.txt`.
- That list holds the real NIP, accounts, address and amounts; it stays out of the repo.
- Then it runs the gate too.
- You turn the hooks on once in each copy of the repo:

```sh
git config core.hooksPath .githooks
```

- On a PC with no Flutter, you set `KSIEGOWOSC_NO_FLUTTER=1`.
- On a PC with no `kcov` or `bats`, you set `KSIEGOWOSC_NO_SHELL=1`.
- On a PC with no Android SDK, you set `KSIEGOWOSC_NO_KOTLIN=1`.

## How we test the Kotlin code

- `MainActivity.kt` just links the parts, so the tests can run each part.
- `Channels.kt`, `Passkeys.kt`, `Backup.kt` and `Push.kt` hold the work.
- `MockK` fakes the passkey store of Android, Google Play, and Flutter.
- No test calls Google.
- Our Android SDK breaks one step of the build for the tests.
- So `build.gradle.kts` gives that step a small part of the SDK.
- That part holds no code.
- `Robolectric` brings its own Android for the tests.
- The gate checks the files on disk, not just the staged ones.

## How we test the entry file of a tool

- Each `cli.ts` keeps its work in `export async function run(argv)`.
- Its last line calls `run` when you start that file.
- So a test can load the file, and call `run` with fakes.
- The fakes take the place of `fetch`, the clock and the files.
- No test sends a call to the provider, the bank, KSeF, the MF or ZUS.
- No test reads your real home folder.
