# Sparse authorization invalidation: bounded SMT reference model

This artifact supplements the contract proposal in atto-common-source #286. It checks local fast-path decision predicates under explicit abstract inputs. It is not an authorization implementation.

## Model

A token carries a monotonic version for each issuer/user, session, tenant and global-policy scope. A local bounded fast path may use the token only when:
- signature, issuer/audience, time bounds and canonical identity are valid;
- every token scope version is at least the corresponding retained invalidation minimum;
- the invalidation snapshot is complete;
- the authenticated invalidation stream is contiguous;
- the heartbeat proves a fresh committed watermark;
- retention capacity and tombstones have not failed;
- no revocation is known to be missing.

Strong mode requires an authoritative/linearizable validation barrier. It cannot silently rely on the bounded snapshot when that barrier is absent.

## Executable checks

`models/sparse_auth_invalidation_v1.py` asks Z3 to prove fail-closed conditions UNSAT and to produce SAT counterexamples for deliberately weakened fast paths. It covers all four version scopes, invalid claim envelopes, incomplete snapshots, sequence gaps, stale heartbeats, capacity/retention exhaustion, unknown invalidations and strong-mode authority bypass.

The test uses symbolic integer versions and Boolean certificate/health flags. It validates the decision predicates, not the authenticity of a real token, event stream, heartbeat or database transaction.

## Scope limits

No cryptographic verification is performed. The model assumes signed versions and authority watermarks are already authenticated and correctly bound to one issuer/audience/snapshot. It does not model distributed reorder, duplication, replay, key rotation, clock drift bounds quantitatively, concurrent token issuance/revocation, persistence crash consistency, tenant isolation implementation, or unbounded liveness. It is not a TLA+/PlusCal model of the invalidation stream and does not certify a backend.

Implementation acceptance still requires property-based tests against real event ingestion and token issuance, crash/restart/gap/replay fault injection, measured memory bounds and false-eligibility negative controls on each backend.
