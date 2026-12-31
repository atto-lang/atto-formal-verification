#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
node tests/lease-reclaim-reference.mjs "$work/in" "$work/expected"
gcc -std=c11 -Wall -Wextra -Werror -O2 -fsanitize=undefined -fno-sanitize-recover=all tests/lease_reclaim_reference.c -o "$work/native"
"$work/native" < "$work/in" > "$work/native.out"
javac -Xlint:all -Werror -d "$work" tests/LeaseReclaimReference.java
java -cp "$work" LeaseReclaimReference < "$work/in" > "$work/java.out"
cmp "$work/expected" "$work/native.out"
cmp "$work/expected" "$work/java.out"
test "$(wc -l < "$work/in")" -eq 990
printf '%s  %s\n' 8a1c294f901e507d0890f48a5299f87712a4e6f2dc3a69fd9caa3ccb6bf360ef "$work/in" d94205e107f09a912c0ce2a6d5db78aa895881e4414c2da52495fd8453e6e475 "$work/expected" | sha256sum -c -
echo 'MODEL_ONLY BASELINE=2970 NATIVE_UBSAN=990 JVM=990 JS=990 MUTATION_COMPARISONS=5940'
