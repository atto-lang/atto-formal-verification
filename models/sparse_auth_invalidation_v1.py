#!/usr/bin/env python3
"""Finite SMT reference checks for sparse authorization invalidation.

This model checks fail-closed decision conditions and deliberately defective
fast paths. It is not an authentication implementation, a cryptographic proof,
a distributed-stream proof, or an unbounded revocation-latency theorem.
"""
from __future__ import annotations

import json
from z3 import And, Bool, Not, Or, Solver, sat, unsat


def variables():
    names = (
        "signature_valid", "issuer_audience_valid", "time_valid",
        "identity_canonical", "strong_mode", "authority_linearizable",
        "snapshot_complete", "stream_contiguous", "heartbeat_fresh",
        "capacity_available", "unknown_revocation", "tombstone_retained",
    )
    flags = {name: Bool(name) for name in names}
    versions = {
        name: __import__("z3").Int(name)
        for name in (
            "token_user", "token_session", "token_tenant", "token_global",
            "min_user", "min_session", "min_tenant", "min_global",
        )
    }
    return flags, versions


def semantics(flags, v):
    claims_valid = And(
        flags["signature_valid"],
        flags["issuer_audience_valid"],
        flags["time_valid"],
        flags["identity_canonical"],
    )
    current_versions = And(
        v["token_user"] >= v["min_user"],
        v["token_session"] >= v["min_session"],
        v["token_tenant"] >= v["min_tenant"],
        v["token_global"] >= v["min_global"],
    )
    bounded_snapshot = And(
        flags["snapshot_complete"],
        flags["stream_contiguous"],
        flags["heartbeat_fresh"],
        flags["capacity_available"],
        Not(flags["unknown_revocation"]),
        flags["tombstone_retained"],
    )
    # A strong-mode operation must cross an authoritative/linearizable
    # validation boundary. Bounded mode may use the local snapshot only when
    # completeness, stream position, freshness and retention are certified.
    decision = And(
        claims_valid,
        current_versions,
        Or(
            flags["authority_linearizable"],
            And(Not(flags["strong_mode"]), bounded_snapshot),
        ),
    )
    return claims_valid, current_versions, bounded_snapshot, decision


def assumptions_for_positive(flags, v, strong=False):
    clauses = [
        flags["signature_valid"],
        flags["issuer_audience_valid"],
        flags["time_valid"],
        flags["identity_canonical"],
        flags["strong_mode"] if strong else Not(flags["strong_mode"]),
        flags["authority_linearizable"] if strong else Not(flags["authority_linearizable"]),
    ]
    for key in ("user", "session", "tenant", "global"):
        clauses.append(v[f"token_{key}"] == v[f"min_{key}"])
    if not strong:
        clauses.extend([
            flags["snapshot_complete"], flags["stream_contiguous"],
            flags["heartbeat_fresh"], flags["capacity_available"],
            Not(flags["unknown_revocation"]), flags["tombstone_retained"],
        ])
    return clauses


def require_unsat(name, constraints):
    solver = Solver()
    solver.add(*constraints)
    result = solver.check()
    assert result == unsat, f"{name}: expected UNSAT, got {result} {solver.model() if result == sat else ''}"
    return {"name": name, "result": "UNSAT"}


def require_sat(name, constraints):
    solver = Solver()
    solver.add(*constraints)
    result = solver.check()
    assert result == sat, f"{name}: expected SAT, got {result}"
    model = solver.model()
    return {"name": name, "result": "SAT", "witness": str(model)}


def main():
    f, v = variables()
    claims, versions, bounded, eligible = semantics(f, v)

    safe_base = assumptions_for_positive(f, v, strong=False)
    strong_base = assumptions_for_positive(f, v, strong=True)

    proofs = []
    # A stale token version in any dimension can never be eligible.
    for scope in ("user", "session", "tenant", "global"):
        proofs.append(require_unsat(
            f"stale_{scope}_version_denied",
            safe_base + [eligible, v[f"token_{scope}"] < v[f"min_{scope}"]],
        ))
    proofs.append(require_unsat(
        "invalid_claim_envelope_denied",
        safe_base + [eligible, Not(claims)],
    ))
    proofs.append(require_unsat(
        "incomplete_snapshot_denied",
        safe_base + [Not(f["snapshot_complete"]), flags_false(f, v, eligible)],
    ))
    proofs.append(require_unsat(
        "sequence_gap_denied",
        safe_base + [Not(f["stream_contiguous"]), flags_false(f, v, eligible)],
    ))
    proofs.append(require_unsat(
        "stale_heartbeat_denied",
        safe_base + [Not(f["heartbeat_fresh"]), flags_false(f, v, eligible)],
    ))
    proofs.append(require_unsat(
        "capacity_exhaustion_denied",
        safe_base + [Not(f["capacity_available"]), flags_false(f, v, eligible)],
    ))
    proofs.append(require_unsat(
        "unknown_revocation_denied",
        safe_base + [f["unknown_revocation"], flags_false(f, v, eligible)],
    ))
    proofs.append(require_unsat(
        "early_tombstone_eviction_denied",
        safe_base + [Not(f["tombstone_retained"]), flags_false(f, v, eligible)],
    ))
    proofs.append(require_unsat(
        "strong_mode_requires_authoritative_barrier",
        safe_base + [f["strong_mode"], Not(f["authority_linearizable"]), eligible],
    ))

    positives = [
        require_sat("bounded_fresh_snapshot_is_eligible", safe_base + [eligible]),
        require_sat("strong_authoritative_validation_is_eligible", strong_base + [eligible]),
    ]

    # Mutation controls deliberately remove one safety condition at a time.
    # Each must produce a concrete SAT stale-eligibility witness.
    mutants = []
    base_claims = [
        f["signature_valid"], f["issuer_audience_valid"], f["time_valid"],
        f["identity_canonical"], Not(f["strong_mode"]),
        Not(f["authority_linearizable"]),
    ]
    all_versions_fresh_except = lambda stale: [
        (v[f"token_{key}"] < v[f"min_{key}"]) if key == stale
        else (v[f"token_{key}"] >= v[f"min_{key}"])
        for key in ("user", "session", "tenant", "global")
    ]
    for scope in ("user", "session", "tenant", "global"):
        # Defect: forget this scope's version comparison.
        mutant_current = And(*[
            v[f"token_{key}"] >= v[f"min_{key}"]
            for key in ("user", "session", "tenant", "global") if key != scope
        ])
        mutant_decision = And(claims, mutant_current, bounded)
        mutants.append(require_sat(
            f"mutant_omits_{scope}_version_check",
            base_claims + [
                f["snapshot_complete"], f["stream_contiguous"],
                f["heartbeat_fresh"], f["capacity_available"],
                Not(f["unknown_revocation"]), f["tombstone_retained"],
                *all_versions_fresh_except(scope), mutant_decision,
            ],
        ))

    # Defective fast-paths ignore the certificates that make a local snapshot
    # trustworthy. Unknown revocation is intentionally unconstrained except
    # where shown, so the counterexample can rely on a missing invalidation.
    for label, defect in (
        ("mutant_ignores_snapshot_completeness", Not(f["snapshot_complete"])),
        ("mutant_ignores_stream_gap", Not(f["stream_contiguous"])),
        ("mutant_ignores_heartbeat_freshness", Not(f["heartbeat_fresh"])),
        ("mutant_ignores_capacity_or_retention", Or(
            Not(f["capacity_available"]), Not(f["tombstone_retained"])
        )),
        ("mutant_ignores_unknown_revocation", f["unknown_revocation"]),
    ):
        mutant_fast_path = And(
            claims, versions,
            f["heartbeat_fresh"] if label != "mutant_ignores_heartbeat_freshness" else True,
            f["snapshot_complete"] if label != "mutant_ignores_snapshot_completeness" else True,
            f["stream_contiguous"] if label != "mutant_ignores_stream_gap" else True,
            f["capacity_available"] if label != "mutant_ignores_capacity_or_retention" else True,
            f["tombstone_retained"] if label != "mutant_ignores_capacity_or_retention" else True,
        )
        if label == "mutant_ignores_unknown_revocation":
            mutant_fast_path = And(mutant_fast_path, f["snapshot_complete"],
                                   f["stream_contiguous"], f["heartbeat_fresh"],
                                   f["capacity_available"], f["tombstone_retained"])
        mutants.append(require_sat(
            label,
            base_claims + [
                *[v[f"token_{key}"] == v[f"min_{key}"]
                  for key in ("user", "session", "tenant", "global")],
                defect, mutant_fast_path,
            ],
        ))

    mutants.append(require_sat(
        "mutant_strong_mode_bypasses_authoritative_barrier",
        [
            *base_claims,
            f["strong_mode"], Not(f["authority_linearizable"]),
            f["snapshot_complete"], f["stream_contiguous"], f["heartbeat_fresh"],
            f["capacity_available"], Not(f["unknown_revocation"]), f["tombstone_retained"],
            *[v[f"token_{key}"] == v[f"min_{key}"]
              for key in ("user", "session", "tenant", "global")],
            And(claims, versions, bounded),
        ],
    ))

    report = {
        "status": "PASS",
        "proof_obligations_unsat": len(proofs),
        "positive_witnesses_sat": len(positives),
        "mutation_counterexamples_sat": len(mutants),
        "proofs": proofs,
        "positives": [{"name": x["name"], "result": x["result"]} for x in positives],
        "mutations": [{"name": x["name"], "result": x["result"]} for x in mutants],
        "scope": "finite SMT checks for local invalidation fast-path guards; no distributed stream, crypto, or end-to-end authorization refinement proof",
    }
    print(json.dumps(report, sort_keys=True))
    return report


def flags_false(flags, versions, decision):
    return decision


if __name__ == "__main__":
    main()
