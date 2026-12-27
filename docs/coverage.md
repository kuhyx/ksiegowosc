# The tests cover each line

```sh
bun run scripts/coverage-gate.ts
```

- The gate runs `bun test` with coverage on.
- A test gets 30 s there, because the gate itself loads the PC (`bun test` alone gives 5 s).
- Eight workers run the test files side by side.
- Each source file in git must then reach 100% of its lines.
- The tests must run each `function` in it too.
- The gate skips the test files.
- The gate gives 0% to a file that no test loads.
- Then the gate runs `flutter test --coverage` in `apps/app`.
- Each Dart file in `apps/app/lib` must reach 100% of its lines.
- A Dart file with only comments, imports, exports and `const` strings has no line to run, so it is no gap.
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
- The `--only=Shell` flag runs just that part.
- A night run on the PC runs all the parts (`scripts/nightly.sh`).

## A part that passed does not run again

- The gate has four parts: TypeScript, Flutter, shell and Kotlin.
- Flutter runs beside the other three.
- When a part passes, the gate keeps a hash of the files it read, in `.git/coverage-gate`.
- With the same files, that part does not run again for a day, in any worktree.
- So a server change runs only the TypeScript part.
- `INPUTS` in `scripts/coverage-gate.ts` lists the files each part reads.
- When a test starts to read a file of another part, you add that file to `INPUTS`.
- A change of the gate itself runs all four parts.
- The `--fresh` flag runs all four parts too.

## How we test the shell scripts

- Each test runs a script with a fake HOME in a new, blank folder.
- Fakes take the place of `sudo`, `bun`, `curl`, `adb`, `gh` and the rest.
- Each fake writes its call to a log, so the test can check it.
- A test sets `KSIEGOWOSC_REPO` to point `run.sh` and `phone.sh` at a fake repo.
- With `kcov`, the tests start the git hooks with `bash`, not `sh`.
- `kcov` can not see into `sh`, so it would miss those lines.

## Git runs the tests of your change

- `.githooks/pre-commit` runs the tests of the change (`scripts/test_changed.sh`), not the whole gate.
- A hook gets 10 s, 2 GiB and 3 threads at most (`gate_cap` in the `utils` repo).
- When the time is up and no test failed, the commit goes on, and the night run runs all the tests.
- A hook skips the Flutter and Kotlin tests, as they need more time than that.
- The hooks look for private data first (`docs/privacy.md`).
- When that check needs more time, the hook stops the commit.
- Then `.githooks/pre-push` runs the tests of the commits you push.
- You turn the hooks on once in each copy of the repo:

```sh
git config core.hooksPath .githooks
```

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
