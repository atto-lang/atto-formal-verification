#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ulimit -c 0
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir "$work/src" "$work/tests"
cp tests/reopen.cpp "$work/tests/"
sed 's/if (!eligible()) return false; \/\/ Another reopen may have won./\/\/ deliberately omitted revalidation/' src/lease.hpp > "$work/src/lease.hpp"
! cmp -s src/lease.hpp "$work/src/lease.hpp"
g++ -std=c++20 -O1 -pthread "$work/tests/reopen.cpp" -o "$work/test"
set +e
timeout 30s "$work/test" > "$work/out" 2>&1
rc=$?
set -e
test "$rc" -eq 134
grep -F 'FAIL ' "$work/out"
echo 'PASS stale publication mutant detected'
