# Shared setup for the shell tests (docs/coverage.md, "The shell scripts").
# Each test gets a temp HOME and a PATH of stubs: no real install, sudo, server, systemd, phone or network.

ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"

setup() {
  T="$BATS_TEST_TMPDIR"
  BIN="$T/bin"
  export HOME="$T/home" STUB_LOG="$T/calls.log" USER=tester SHELL=/bin/bash
  mkdir -p "$BIN" "$HOME"
  : >"$STUB_LOG"
  unset KSIEGOWOSC_REPO KSIEGOWOSC_BROWSER PUBLISH_CADDY_SITE KSIEGOWOSC_PUBLIC_HOST GATE_CAP_END TEST_CHANGED_BASE UTILS_ROOT
  # The few real tools the scripts need; everything else is missing unless a test stubs it.
  local t
  for t in bash env dirname readlink cat mkdir ln ls find seq sed rm; do
    ln -s "$(command -v "$t")" "$BIN/$t"
  done
}

# stub NAME [BODY]: a fake NAME that logs "NAME args" to $STUB_LOG, then runs BODY (default: exit 0).
# BODY sees $CALL, the 1-based number of this call to NAME.
stub() {
  local dir="${3:-$BIN}"
  mkdir -p "$dir"
  cat >"$dir/$1" <<EOF
#!/bin/bash
echo "$1 \$*" >>"\$STUB_LOG"
CALL=1; [[ -f "\$STUB_LOG.$1" ]] && CALL=\$((\$(<"\$STUB_LOG.$1") + 1)); echo "\$CALL" >"\$STUB_LOG.$1"
${2:-exit 0}
EOF
  chmod +x "$dir/$1"
}

# sut CMD...: runs CMD on the stub PATH with stdin closed; sets $output and $status.
# (bats' own `run` hides the child scripts from kcov, so the tests use this instead.)
sut() {
  status=0
  output="$(PATH="$BIN" "$@" 2>&1 </dev/null)" || status=$?
}

# A temp copy of the repo layout the app scripts look at (they cd to $KSIEGOWOSC_REPO).
fake_repo() {
  export KSIEGOWOSC_REPO="$T/repo"
  mkdir -p "$KSIEGOWOSC_REPO/apps/app/lib" "$KSIEGOWOSC_REPO/apps/app/web" "$KSIEGOWOSC_REPO/apps/app/android"
  touch "$KSIEGOWOSC_REPO/apps/app/pubspec.yaml" "$KSIEGOWOSC_REPO/apps/app/pubspec.lock"
}

calls() { cat "$STUB_LOG"; }
called() { grep -qxF -- "$1" "$STUB_LOG" || { echo "no call: $1"; echo "calls:"; calls; return 1; }; }
not_called() { ! grep -q -- "^$1" "$STUB_LOG" || { echo "unexpected call: $1"; calls; return 1; }; }
has() { [[ "$output" == *"$1"* ]] || { echo "output lacks: $1"; echo "output: $output"; return 1; }; }
