#!/bin/bash
# Runs the tests for what changed vs HEAD (staged, unstaged and untracked files):
# `bun test` when a TS/JS file, a package.json or bun.lock changed;
# `fvm flutter test` in apps/app when a file under it changed.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
mapfile -t CHANGED < <({ git diff --name-only HEAD 2>/dev/null || true; git ls-files --others --exclude-standard; } | sort -u)
if [[ ${#CHANGED[@]} -eq 0 ]]; then echo "no changes vs HEAD: nothing to test"; exit 0; fi
rc=0
ran=0
if grep -qE '\.(ts|tsx|js|mjs)$|(^|/)package\.json$|^bun\.lock$' < <(printf '%s\n' "${CHANGED[@]}"); then
  ran=1
  bun test || rc=1
fi
if grep -q '^apps/app/' < <(printf '%s\n' "${CHANGED[@]}"); then
  ran=1
  (cd apps/app && fvm flutter test --reporter=failures-only) || rc=1
fi
if [[ $ran -eq 0 ]]; then echo "no tests map to the changed files"; fi
exit "$rc"
