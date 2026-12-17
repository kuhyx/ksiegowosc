# The git hooks: pre-commit runs the coverage gate; pre-push first checks that no commit holds a private value.
# git, gh and bun are stubs: no real gate, no GitHub.
load helpers

# Git runs the hooks with /bin/sh. Under kcov they run with bash instead: kcov traces a shell through
# BASH_ENV, which bash ignores in sh mode, and its own sh workaround garbles the arguments.
hook() {
  local sh=/bin/sh
  [[ -n "${KCOV_BASH_XTRACEFD:-}" ]] && sh=/bin/bash
  sut "$sh" "$ROOT/.githooks/$1" "${@:2}"
}

top() { stub git "[[ \$* == 'rev-parse --show-toplevel' ]] && echo '$1'"; }

@test "pre-commit runs the gate from the top of the repo, --no-flutter, --no-shell and --no-kotlin on request" {
  mkdir "$T/top"
  top "$T/top"
  stub bun 'echo "gate in $PWD"; exit 4'
  hook "pre-commit"
  [ "$status" -eq 4 ]
  has "gate in $T/top"
  called "bun run scripts/coverage-gate.ts"
  export KSIEGOWOSC_NO_FLUTTER=1
  hook "pre-commit"
  called "bun run scripts/coverage-gate.ts --no-flutter"
  export KSIEGOWOSC_NO_SHELL=1
  hook "pre-commit"
  called "bun run scripts/coverage-gate.ts --no-flutter --no-shell"
  export KSIEGOWOSC_NO_KOTLIN=1
  hook "pre-commit"
  called "bun run scripts/coverage-gate.ts --no-flutter --no-shell --no-kotlin"
}

@test "pre-commit stops when git has no top folder" {
  top "$T/missing"
  stub bun
  hook "pre-commit"
  [ "$status" -eq 1 ]
  not_called bun
}

@test "pre-push refuses with no private list, and when a commit holds a private value" {
  stub bun
  export KSIEGOWOSC_PRIVATE_LIST="$T/missing.txt"
  hook "pre-push" origin https://github.com/me/ksiegowosc.git
  [ "$status" -eq 1 ]
  has "pre-push: no private list at $T/missing.txt; push refused."
  printf '1234500000\n' >"$T/list.txt"
  export KSIEGOWOSC_PRIVATE_LIST="$T/list.txt"
  ln -s "$(command -v grep)" "$BIN/grep"
  stub git '[[ $1 == log ]] && echo "+const nip = \"1234500000\";"'
  hook "pre-push" origin https://github.com/me/ksiegowosc.git
  [ "$status" -eq 1 ]
  called "git log --all -p --format=%B"
  has "pre-push: a commit holds a value from $T/list.txt; push refused."
  not_called bun
}

@test "pre-push with clean commits runs the gate; a failed gate stops the push" {
  mkdir "$T/top"
  top "$T/top"
  printf '1234500000\n' >"$T/list.txt"
  export KSIEGOWOSC_PRIVATE_LIST="$T/list.txt"
  ln -s "$(command -v grep)" "$BIN/grep"
  stub bun 'exit 1'
  export KSIEGOWOSC_NO_FLUTTER=1 KSIEGOWOSC_NO_KOTLIN=1
  hook "pre-push" origin ssh://git@github.com/me/ksiegowosc.git
  [ "$status" -eq 1 ]
  called "git log --all -p --format=%B"
  called "bun run scripts/coverage-gate.ts --no-flutter --no-kotlin"
  top "$T/missing"
  hook "pre-push" origin ssh://git@github.com/me/ksiegowosc.git
  [ "$status" -eq 1 ]
  [ "$(grep -c '^bun ' "$STUB_LOG")" -eq 1 ]
}
