#!/usr/bin/env bash
# Standalone projection regression. Golden pair from atto-source.rs 8adeab1.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cc -std=c11 -pedantic -Wall -Wextra -Werror -O2 verify_loan_v1.c -o "$tmp/check"
printf '%s\n' 'define class C as pub let int x = 21; end pub fnc main(): int { val c = new C(); val v = borrow! c; return v.x + v.x; }' > "$tmp/main.atto"
cat > "$tmp/wire" <<'WIRE'
ATTO_LOAN_CFG_V1
F|main|1|5
P|1|S|0|1|0|0|2|-|-|0|0
P|2|I|2|1|0|0|3|-|-|0|0
P|3|V|0|0|0|0|4|2:1,2:1|-|0|0
P|4|E|2|1|0|0|5|-|-|0|0
P|5|R|0|0|0|0|-|-|-|0|0
END
WIRE
if [[ -n ${ATTO_WIRE_BIN:-} ]]; then
    "$ATTO_WIRE_BIN" "$tmp/main.atto" > "$tmp/emitted"
    cmp "$tmp/emitted" "$tmp/wire"
fi
# This fixture is deliberately shorter than 256 bytes.
size=$(wc -c < "$tmp/main.atto")
(( size < 256 ))
printf "\\000\\000\\000$(printf '\\%03o' "$size")" > "$tmp/prefix"
cat "$tmp/main.atto" >> "$tmp/prefix"
cat "$tmp/prefix" "$tmp/wire" > "$tmp/good"
[[ $("$tmp/check" < "$tmp/good") == ATTO_LOAN_PROJECTION_V1 ]]
reject() {
    local status=0
    "$tmp/check" < "$tmp/bad" > "$tmp/out" || status=$?
    [[ $status == 1 && ! -s "$tmp/out" ]]
}
for edit in 's/2:1,2:1/2:1/' 's/|I|2|1|/|I|2|3|/' '/|E|/d' 's/|E|2|1|/|E|2|3|/' 's/P|1|/P|01|/' 's/|4|2:1/|5|2:1/'; do
    { cat "$tmp/prefix"; sed "$edit" "$tmp/wire"; } > "$tmp/bad"
    reject
done
{ cat "$tmp/good"; printf '\0'; } > "$tmp/bad"
reject
head -c -1 "$tmp/good" > "$tmp/bad"
reject
printf '\377\377\377\377' > "$tmp/bad"
reject
