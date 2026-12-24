#!/bin/bash
# Runs the tests for what changed vs HEAD, or vs $TEST_CHANGED_BASE (staged, unstaged and untracked files):
# the bun tests that load a changed TS/JS file (all of them when a package.json or bun.lock changed);
# the changed files of tests/shell;
# `fvm flutter test` in apps/app when a file under it changed, but not in a git hook (10 s are too few; the night run does).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base="${TEST_CHANGED_BASE:-HEAD}"
mapfile -t CHANGED < <({ git diff --name-only "$base" 2>/dev/null || true; git ls-files --others --exclude-standard; } | sort -u)
if [[ ${#CHANGED[@]} -eq 0 ]]; then echo "no changes vs $base: nothing to test"; exit 0; fi
changed() { grep -E "$1" < <(printf '%s\n' "${CHANGED[@]}"); }
rc=0
ran=0
if changed '(^|/)package\.json$|^bun\.lock$' >/dev/null; then
  ran=1
  bun test || rc=1
elif changed '\.(ts|tsx|js|mjs)$' >/dev/null; then
  ran=1
  bun test --pass-with-no-tests "--changed=$base" || rc=1
fi
bats=()
while IFS= read -r f; do if [[ -e "$f" ]]; then bats+=("$f"); fi; done < <(changed '^tests/shell/.*\.bats$')
if [[ ${#bats[@]} -gt 0 ]]; then
  ran=1
  bats "${bats[@]}" || rc=1
fi
if [[ -z "${GATE_CAP_END:-}" ]] && changed '^apps/app/' >/dev/null; then
  ran=1
  (cd apps/app && fvm flutter test --reporter=failures-only) || rc=1
fi
if [[ $ran -eq 0 ]]; then echo "no tests map to the changed files"; fi
exit "$rc"
