# scripts/nightly.sh: every check runs, also after a red one; bun and flutter are stubs, and so is mkdir (it writes
# into apps/app/build).
load helpers

ready() {
  stub flutter
  rm "$BIN/mkdir"
  stub mkdir
}

@test "nightly: all checks run in order; a busy build queue (75) is asked again" {
  ready
  stub bun '((CALL == 1)) && exit 75; exit 0'
  sut "$ROOT/scripts/nightly.sh"
  [ "$status" -eq 0 ]
  has "nightly: all green"
  [ "$(calls)" = "bun install --frozen-lockfile
bun install --frozen-lockfile
flutter pub get
flutter build apk --config-only
mkdir -p build/app/intermediates/flutter/debug
bun run scripts/coverage-gate.ts --fresh
bun tools/privacy/src/cli.ts history --no-live" ]
}

@test "nightly: the checks after a red one still run, and the end names the red ones" {
  ready
  stub flutter 'exit 1'
  stub bun '[[ $1 != run ]]'
  sut "$ROOT/scripts/nightly.sh"
  [ "$status" -eq 1 ]
  has "nightly: red: android-config coverage"
  called "bun tools/privacy/src/cli.ts history --no-live"
}
