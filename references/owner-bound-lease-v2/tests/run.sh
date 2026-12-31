#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for cc in gcc clang; do
  "$cc" --version | head -n 1
  "$cc" -std=c11 -O1 -g -Wall -Wextra -Werror -pthread -fsanitize=address,undefined -fno-sanitize-recover=all src/owner_gate.c tests/stress.c -o "$work/$cc"
  timeout 60s "$work/$cc"
done
gcc -std=c11 -O1 -g -Wall -Wextra -Werror -pthread -fsanitize=thread src/owner_gate.c tests/stress.c -o "$work/tsan"
timeout 60s "$work/tsan"
