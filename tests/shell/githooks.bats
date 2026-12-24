# The git hooks: each first runs the privacy check (tools/privacy); pre-commit and pre-push then run the tests of the change.
# git and the shared cap (gate_cap.sh, fit.sh) are stubs: no real tests, no GitHub.
load helpers

# Git runs the hooks with /bin/sh. Under kcov they run with bash instead: kcov traces a shell through
# BASH_ENV, which bash ignores in sh mode, and its own sh workaround garbles the arguments.
hook() {
  local sh=/bin/sh
  [[ -n "${KCOV_BASH_XTRACEFD:-}" ]] && sh=/bin/bash
  sut "$sh" "$ROOT/.githooks/$1" "${@:2}"
}

# A repo at $T/top whose test picker says where it ran; no shared cap ($UTILS_ROOT is empty). The check passes.
top() {
  mkdir -p "$T/top/scripts"
  stub test_changed.sh "${1:-echo \"tests in \$PWD vs \$TEST_CHANGED_BASE\"}" "$T/top/scripts"
  stub git "case \$* in
    'rev-parse --show-toplevel') echo '$T/top' ;;
    'merge-base HEAD origin/main') echo b4se ;;
  esac"
  stub bun
  export UTILS_ROOT="$T/utils"
  unset GATE_CAP_END
}

@test "pre-commit runs the tests of the change from the top of the repo; a failure stops the commit" {
  top
  hook pre-commit
  [ "$status" -eq 0 ]
  has "tests in $T/top vs "
  top 'exit 4'
  hook pre-commit
  [ "$status" -eq 4 ]
}

@test "with the shared cap both hooks start again under it, and the tests get its time box" {
  top
  stub gate_cap.sh 'shift 2; GATE_CAP_END=9 exec "$@"' "$T/utils/gate_cap"
  stub fit.sh 'shift; exec "$@"' "$T/utils/gate_cap"
  local h
  for h in pre-commit pre-push; do
    hook "$h"
    called "gate_cap.sh $h -- $ROOT/.githooks/$h"
    export GATE_CAP_END=9
    hook "$h"
    [ "$status" -eq 0 ]
    called "fit.sh -- scripts/test_changed.sh"
    has "tests in $T/top"
    unset GATE_CAP_END
  done
}

# git gives a hook GIT_DIR and GIT_INDEX_FILE of the real repo; tests under the hook that make a repo of their own
# with git must not reach it (once they made it bare and committed their files to it).
@test "the hooks run the tests with no git variable that points at this repo" {
  top 'echo "dir=${GIT_DIR-none} index=${GIT_INDEX_FILE-none} tree=${GIT_WORK_TREE-none} common=${GIT_COMMON_DIR-none}"'
  export GIT_DIR="$T/real/.git" GIT_INDEX_FILE="$T/real/.git/index" GIT_WORK_TREE="$T/real" GIT_COMMON_DIR="$T/real/.git"
  local h
  for h in pre-commit pre-push; do
    hook "$h"
    [ "$status" -eq 0 ]
    has "dir=none index=none tree=none common=none"
  done
}

@test "a hook stops when git has no top folder" {
  top
  rm -r "$T/top"
  hook pre-commit
  [ "$status" -eq 1 ]
  hook pre-push
  [ "$status" -eq 1 ]
  hook commit-msg msg.txt
  [ "$status" -eq 1 ]
  not_called test_changed.sh
  not_called bun
}

@test "each hook runs its privacy check first; pre-commit and pre-push go on to the tests" {
  top
  hook pre-commit
  [ "$status" -eq 0 ]
  called "bun tools/privacy/src/cli.ts staged"
  hook pre-push origin https://github.com/me/ksiegowosc.git
  [ "$status" -eq 0 ]
  called "bun tools/privacy/src/cli.ts push origin"
  has "tests in $T/top vs b4se"
  : >"$STUB_LOG"
  hook commit-msg .git/COMMIT_EDITMSG
  [ "$status" -eq 0 ]
  called "bun tools/privacy/src/cli.ts message .git/COMMIT_EDITMSG"
  not_called test_changed.sh
}

@test "private data, or no bun to look for it, stops every hook before the tests" {
  local h
  top
  stub bun 'echo "a.ts:1: REAL nip"; exit 1'
  for h in pre-commit commit-msg pre-push; do
    hook "$h" origin
    [ "$status" -ne 0 ]
    has "REAL nip"
  done
  rm "$BIN/bun"
  for h in pre-commit commit-msg pre-push; do
    hook "$h" origin
    [ "$status" -ne 0 ]
  done
  not_called test_changed.sh
}

@test "the check of the staged files reads the index git points at" {
  top
  stub bun 'echo "index=$GIT_INDEX_FILE"'
  export GIT_INDEX_FILE="$T/real/.git/next-index-1.lock"
  hook pre-commit
  has "index=$T/real/.git/next-index-1.lock"
}

@test "commit-msg runs under the shared cap" {
  top
  stub gate_cap.sh 'shift 2; GATE_CAP_END=9 exec "$@"' "$T/utils/gate_cap"
  hook commit-msg m.txt
  [ "$status" -eq 0 ]
  called "gate_cap.sh commit-msg -- $ROOT/.githooks/commit-msg m.txt"
}
