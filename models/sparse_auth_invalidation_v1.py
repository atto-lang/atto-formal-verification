#!/usr/bin/env python3
"""Finite SMT reference checks for sparse authorization invalidation.

This model checks local fail-closed decision predicates and deliberately
defective fast paths. It is not an authentication implementation, a
cryptographic proof, a distributed-stream proof, or an unbounded theorem.
"""
from __future__ import annotations

import json
from z3 import And, Bool, Int, Not, Or, Solver, sat, unsat


def variables():
    names = (
        "signature_valid", "issuer_audience_valid", "time_valid",
        "identity_canonical", "strong_mode", "authority_linearizable",
        "snapshot_complete", "stream_contiguous", "heartbeat_fresh",
        "capacity_available", "unknown_revocation", "tombstone_retained",
    )
    flags = {name: Bool(name) for name in names}
    versions = {
        name: Int(name)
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
    current_versions = And(*[
        v[f"token_{scope}"] >= v[f"min_{scope}"]
        for scope in ("user", "session", "tenant", "global")
    ])
    bounded_snapshot = And(
        flags["snapshot_complete"],
        flags["stream_contiguous"],
        flags["heartbeat_fresh"],
        flags["capacity_available"],
        Not(flags["unknown_revocation"]),
        flags["tombstone_retained"],
    )
    # Strong mode always requires a current authoritative barrier. Bounded
    # mode can use only a complete, contiguous, fresh and retained snapshot.
    decision = And(
        claims_valid,
        current_versions,
        Or(
            flags["authority_linearizable"],
            And(Not(flags["strong_mode"]), bounded_snapshot),
        ),
    )
    return claims_valid, current_versions, bounded_snapshot, decision


def token_claims_valid(flags):
    return [
        flags["signature_valid"],
        flags["issuer_audience_valid"],
        flags["time_valid"],
        flags["identity_canonical"],
    ]


def versions_equal(v):
    return [
        v[f"token_{scope}"] == v[f"min_{scope}"]
        for scope in ("user", "session", "tenant", "global")
    ]


def healthy_snapshot(flags):
    return [
        flags["snapshot_complete"], flags["stream_contiguous"],
        flags["heartbeat_fresh"], flags["capacity_available"],
        Not(flags["unknown_revocation"]), flags["tombstone_retained"],
    ]


def bounded_no_authority(flags):
    return [Not(flags["strong_mode"]), Not(flags["authority_linearizable"])]


def require_unsat(name, constraints):
    solver = Solver()
    solver.add(*constraints)
    result = solver.check()
    if result != unsat:
        raise RuntimeError(f"{name}: expected UNSAT, got {result}")
    return {"name": name, "result": "UNSAT"}


def require_sat(name, constraints):
    solver = Solver()
    solver.add(*constraints)
    result = solver.check()
    if result != sat:
        raise RuntimeError(f"{name}: expected SAT, got {result}")
    return {"name": name, "result": "SAT", "witness": str(solver.model())}


def main():
    f, v = variables()
    claims, current, bounded, eligible = semantics(f, v)
    claim_inputs = token_claims_valid(f)
    fresh_versions = versions_equal(v)
    healthy = healthy_snapshot(f)
    no_authority_bounded = bounded_no_authority(f)

    proofs = []
    # Any stale version at any authorization scope blocks eligibility.
    for scope in ("user", "session", "tenant", "global"):
        clauses = [
            *claim_inputs, *healthy, *no_authority_bounded,
            *[
                v[f"token_{key}"] < v[f"min_{key}"]
                if key == scope else
                v[f"token_{key}"] == v[f"min_{key}"]
                for key in ("user", "session", "tenant", "global")
            ],
            eligible,
        ]
        proofs.append(require_unsat(f"stale_{scope}_version_denied", clauses))

    # Every token-envelope check is independently necessary.
    for claim in ("signature_valid", "issuer_audience_valid", "time_valid", "identity_canonical"):
        clauses = [
            *fresh_versions, *healthy, *no_authority_bounded,
            *[Not(f[claim]) if name == claim else f[name]
              for name in ("signature_valid", "issuer_audience_valid",
                           "time_valid", "identity_canonical")],
            eligible,
        ]
        proofs.append(require_unsat(f"invalid_{claim}_denied", clauses))

    # Flip precisely one local certificate/health condition at a time.
    broken_gates = (
        ("incomplete_snapshot_denied", "snapshot_complete", False),
        ("sequence_gap_denied", "stream_contiguous", False),
        ("stale_heartbeat_denied", "heartbeat_fresh", False),
        ("capacity_exhaustion_denied", "capacity_available", False),
        ("unknown_revocation_denied", "unknown_revocation", True),
        ("early_tombstone_eviction_denied", "tombstone_retained", False),
    )
    for label, broken_flag, value in broken_gates:
        gate_inputs = []
        for name in ("snapshot_complete", "stream_contiguous",
                     "heartbeat_fresh", "capacity_available",
                     "unknown_revocation", "tombstone_retained"):
            gate_inputs.append(f[ name ] == value if name == broken_flag
                               else (Not(f[name]) if name == "unknown_revocation" else f[name]))
        proofs.append(require_unsat(
            label,
            [*claim_inputs, *fresh_versions, *no_authority_bounded,
             *gate_inputs, eligible],
        ))

    # Strong mode cannot fall back to the bounded cache if authority is absent.
    proofs.append(require_unsat(
        "strong_mode_requires_authoritative_barrier",
        [
            *claim_inputs, *fresh_versions, *healthy,
            f["strong_mode"], Not(f["authority_linearizable"]), eligible,
        ],
    ))

    positives = [
        require_sat(
            "bounded_fresh_snapshot_is_eligible",
            [*claim_inputs, *fresh_versions, *healthy,
             *no_authority_bounded, eligible],
        ),
        require_sat(
            "strong_authoritative_validation_is_eligible",
            [*claim_inputs, *fresh_versions, f["strong_mode"],
             f["authority_linearizable"], eligible],
        ),
    ]

    mutants = []
    # A defective comparator that omits a scope must admit a stale token.
    for scope in ("user", "session", "tenant", "global"):
        mutant_current = And(*[
            v[f"token_{key}"] >= v[f"min_{key}"]
            for key in ("user", "session", "tenant", "global")
            if key != scope
        ])
        mutant_decision = And(claims, mutant_current, bounded)
        scope_versions = [
            v[f"token_{key}"] < v[f"min_{key}"]
            if key == scope else
            v[f"token_{key}"] == v[f"min_{key}"]
            for key in ("user", "session", "tenant", "global")
        ]
        mutants.append(require_sat(
            f"mutant_omits_{scope}_version_check",
            [*claim_inputs, *healthy, *no_authority_bounded,
             *scope_versions, mutant_decision],
        ))

    # Each mutant removes exactly the named gate and supplies a counterexample.
    for label, defect, gate_inputs in (
        ("mutant_ignores_snapshot_completeness",
         Not(f["snapshot_complete"]),
         [Not(f["snapshot_complete"]), f["stream_contiguous"],
          f["heartbeat_fresh"], f["capacity_available"],
          Not(f["unknown_revocation"]), f["tombstone_retained"]]),
        ("mutant_ignores_stream_gap",
         Not(f["stream_contiguous"]),
         [f["snapshot_complete"], Not(f["stream_contiguous"]),
          f["heartbeat_fresh"], f["capacity_available"],
          Not(f["unknown_revocation"]), f["tombstone_retained"]]),
        ("mutant_ignores_heartbeat_freshness",
         Not(f["heartbeat_fresh"]),
         [f["snapshot_complete"], f["stream_contiguous"],
          Not(f["heartbeat_fresh"]), f["capacity_available"],
          Not(f["unknown_revocation"]), f["tombstone_retained"]]),
        ("mutant_ignores_capacity_or_retention",
         Or(Not(f["capacity_available"]), Not(f["tombstone_retained"])),
         [f["snapshot_complete"], f["stream_contiguous"],
          f["heartbeat_fresh"], Not(f["capacity_available"]),
          Not(f["unknown_revocation"]), f["tombstone_retained"])]),
        ("mutant_ignores_unknown_revocation",
         f["unknown_revocation"],
         [f["snapshot_complete"], f["stream_contiguous"],
          f["heartbeat_fresh"], f["capacity_available"],
          f["unknown_revocation"], f["tombstone_retained"]]),
    ):
        mutant_decision = And(
            claims, current, Not(f["strong_mode"]), mutant_fast_gate(
                f, label
            ),
        )
        mutants.append(require_sat(
            label,
            [*claim_inputs, *fresh_versions, *no_authority_bounded,
             *gate_inputs, defect, mutant_decision],
        ))

    # A broken strong path that treats local snapshot freshness as authority.
    mutants.append(require_sat(
        "mutant_strong_mode_bypasses_authoritative_barrier",
        [*claim_inputs, *fresh_versions, *healthy,
         f["strong_mode"], Not(f["authority_linearizable"]),
         And(claims, current, bounded)],
    ))

    # Separate retention mutant: keep capacity healthy while dropping a live floor.
    mutants.append(require_sat("mutant_ignores_retention", [
        *claim_inputs, *fresh_versions, *no_authority_bounded,
        *[f[k] for k in ("snapshot_complete", "stream_contiguous", "heartbeat_fresh", "capacity_available")],
        Not(f["unknown_revocation"]), Not(f["tombstone_retained"]),
        And(claims, current, Not(f["strong_mode"]), f["snapshot_complete"],
            f["stream_contiguous"], f["heartbeat_fresh"], f["capacity_available"], Not(f["unknown_revocation"]))]))

    # Commit-time fence: authorization read and write must share the same epoch.
    admitted, committed, token_epoch = Int("admitted_epoch"), Int("committed_epoch"), Int("token_epoch")
    valid_epochs = And(admitted >= 0, committed >= admitted, committed <= 2**64-1, token_epoch == admitted)
    fence = token_epoch == committed
    proofs.append(require_unsat("revocation_between_admission_and_commit_denied", [valid_epochs, committed > admitted, fence]))
    mutants.append(require_sat("mutant_admission_only_fence", [valid_epochs, committed > admitted, token_epoch == admitted]))
    # Watermark freshness cannot be extended by a delayed local receipt.
    certified, receipt, now, ttl = (Int(n) for n in ("certified", "receipt", "now", "ttl"))
    clocks = And(certified >= 0, receipt >= certified, now >= receipt, ttl > 0)
    proofs.append(require_unsat("expired_certificate_denied", [clocks, now > certified + ttl, now <= certified + ttl]))
    mutants.append(require_sat("mutant_receipt_renews_certificate", [clocks, now > certified + ttl, now <= receipt + ttl]))

    # Commit authority must fence every scope, not just a user's epoch.
    scope_names = ("user", "session", "tenant", "policy")
    before = {k: Int("fence_before_" + k) for k in scope_names}
    after = {k: Int("fence_after_" + k) for k in scope_names}
    jwt = {k: Int("fence_jwt_" + k) for k in scope_names}
    domain = [And(before[k] >= 0, after[k] >= before[k],
                  after[k] <= 2**64-1, jwt[k] == before[k])
              for k in scope_names]
    all_fences = [jwt[k] == after[k] for k in scope_names]
    for k in scope_names:
        race = after[k] > before[k]
        proofs.append(require_unsat("commit_fence_" + k,
                                    [*domain, race, *all_fences]))
        mutants.append(require_sat("mutant_omits_commit_fence_" + k,
                                   [*domain, race, *[jwt[i] == after[i]
                                                    for i in scope_names if i != k]]))
    # A certificate for a committed watermark cannot cover a local prefix.
    local_cursor, cert_cursor, committed_cursor = (
        Int("local_cursor"), Int("cert_cursor"), Int("committed_cursor"))
    missing = [local_cursor >= 0, local_cursor < committed_cursor,
               cert_cursor == committed_cursor]
    proofs.append(require_unsat("missing_committed_watermark_denied",
                                [*missing, local_cursor == cert_cursor]))
    mutants.append(require_sat("mutant_ignores_committed_watermark", missing))
    # Exact expiry boundary is exclusive, and receipt does not renew it.
    issued_at, received_at, evaluated_at, cert_ttl = (
        Int("issued_at"), Int("received_at"), Int("evaluated_at"), Int("cert_ttl"))
    expired = [issued_at >= 0, received_at >= issued_at,
               evaluated_at >= received_at, cert_ttl > 0,
               evaluated_at >= issued_at + cert_ttl]
    proofs.append(require_unsat("exclusive_certificate_expiry",
                                [*expired, evaluated_at < issued_at + cert_ttl]))
    mutants.append(require_sat("mutant_renews_expiry_on_receipt",
                               [*expired, evaluated_at < received_at + cert_ttl]))

    # Conservative replacement: an authenticated newer generation retains all
    # observed floors, and cannot reset the trusted monotonic time high-water mark.
    old_floor, new_floor, stale_token = (Int(n) for n in ("recovery_old_floor", "recovery_new_floor", "recovery_stale_token"))
    old_gen, new_gen, before_time, after_time = (Int(n) for n in ("old_gen", "new_gen", "before_time", "after_time"))
    floor_domain = [old_floor >= 0, new_floor >= 0, stale_token >= 0,
                    old_floor <= 2**64-1, new_floor <= 2**64-1, stale_token <= 2**64-1]
    proofs.append(require_unsat("replacement_preserves_stale_denial",
        [*floor_domain, new_floor >= old_floor, stale_token < old_floor, stale_token >= new_floor]))
    mutants.append(require_sat("replacement_drops_live_floor",
        [*floor_domain, old_floor > 0, new_floor == 0, stale_token < old_floor, stale_token >= new_floor]))
    proofs.append(require_unsat("replacement_rejects_generation_replay",
        [old_gen >= 0, new_gen > old_gen, new_gen == old_gen]))
    mutants.append(require_sat("replacement_reuses_generation",
        [old_gen >= 0, new_gen == old_gen, new_gen >= old_gen]))
    proofs.append(require_unsat("replacement_rejects_clock_rollback",
        [before_time >= 0, after_time >= before_time, after_time < before_time]))
    mutants.append(require_sat("replacement_resets_clock_floor",
        [before_time >= 0, after_time >= 0, after_time < before_time]))

    report = {
        "status": "PASS",
        "proof_obligations_unsat": len(proofs),
        "positive_witnesses_sat": len(positives),
        "mutation_counterexamples_sat": len(mutants),
        "proofs": proofs,
        "positives": [{"name": x["name"], "result": x["result"]} for x in positives],
        "mutations": [{"name": x["name"], "result": x["result"]} for x in mutants],
        "scope": "finite SMT checks for local invalidation fast-path guards; no cryptographic, distributed stream, or end-to-end authorization refinement proof",
    }
    print(json.dumps(report, sort_keys=True))
    return report


def mutant_fast_gate(flags, label):
    omit = {
        "mutant_ignores_snapshot_completeness": "snapshot_complete",
        "mutant_ignores_stream_gap": "stream_contiguous",
        "mutant_ignores_heartbeat_freshness": "heartbeat_fresh",
        "mutant_ignores_capacity_or_retention": "capacity_available",
        "mutant_ignores_unknown_revocation": "unknown_revocation",
    }[label]
    gates = [flags[name] for name in
             ("snapshot_complete", "stream_contiguous", "heartbeat_fresh", "capacity_available", "tombstone_retained")
             if name != omit]
    if omit == "unknown_revocation":
        gates.append(flags["tombstone_retained"])
    gates.append(Not(flags["unknown_revocation"]) if omit != "unknown_revocation" else True)
    return And(*gates)


if __name__ == "__main__":
    main()
