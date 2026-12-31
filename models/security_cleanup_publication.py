"""Execute cleanup publication proofs with fail-closed mutation controls."""
import pathlib, re, subprocess
s = pathlib.Path(__file__).with_name("security_cleanup_publication.smt2").read_text()
def solve(source):
    result = subprocess.run(["z3", "-in", "-smt2"], input=source, text=True, capture_output=True, timeout=120, check=True)
    if result.stderr:
        raise RuntimeError(result.stderr)
    print(result.stdout, end="")
    lines = result.stdout.splitlines()
    labels = re.findall(r'^\(echo "([^"]+)"\)$', source, re.M)
    if len(lines) != 2 * len(labels) or lines[::2] != labels or any(x not in ("sat","unsat") for x in lines[1::2]):
        raise RuntimeError("invalid solver transcript")
    return lines[1::2]
if solve(s) != ["unsat"] * 12 + ["sat"] * 4:
    raise RuntimeError("baseline proof failed")
for name, old, new, i in [
    ("foreign-slot", "(and (= caller id) (= requestGen gen))", "(= requestGen gen)", 1),
    ("stale-generation", "(and (= caller id) (= requestGen gen))", "(= caller id)", 2),
    ("premature-publication", "internal destroyed detached", "internal detached", 3),
    ("public-completion", "internal destroyed detached", "destroyed detached", 4),
    ("claim-live", "(= p #b010) (not pin) owned", "(= p #b010) owned", 6),
    ("wrap-generation", "(not (= gen #xffffffffffffffff))", "true", 10),
]:
    if s.count(old) != 1 or solve(s.replace(old,new))[i] != "sat":
        raise RuntimeError("mutation survived: " + name)
    print("MUTANT", name, "DETECTED")
