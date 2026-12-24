#!/bin/bash
# The nightly checks on the PC (todoImplementer nightly.py). Every check runs,
# also after a red one; the red ones are named at the end.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

red=()
check() { # check <name> <command...>; exit 75 means the build queue is busy
    local name=$1 rc
    shift
    echo "== $name"
    while :; do
        rc=0
        "$@" || rc=$?
        ((rc == 75)) || break
    done
    ((rc == 0)) || red+=("$name")
}

check install bun install --frozen-lockfile
# The Kotlin tests' gradle build needs what these write.
check android-config bash -c 'cd apps/app && flutter pub get && flutter build apk --config-only &&
    mkdir -p build/app/intermediates/flutter/debug'
check coverage bun run scripts/coverage-gate.ts --fresh
check privacy bun tools/privacy/src/cli.ts history --no-live

if ((${#red[@]})); then
    echo "nightly: red: ${red[*]}" >&2
    exit 1
fi
echo "nightly: all green"
