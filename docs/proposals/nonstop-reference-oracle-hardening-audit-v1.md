# NonStop reference oracle hardening audit v1

Status: corrective review for PR #3. Code changes on the PR branch are not yet executed in a recorded exact-head CI run. Treat every new assertion below as NOT_EXECUTED until that run exists.

## Corrections applied to the bounded reference model

1. **Separate Raft term from actor ownership epoch.** Election/commit certificates use the Raft term. Sink fencing uses a distinct monotonically increasing ownership epoch. The prior model incorrectly reused term as the sink epoch, which can couple independent lifecycle domains and reject/accept the wrong ownership transition.
2. **Voter and candidate membership.** Vote journals now reject ballots from non-members, candidates outside the fixed cluster, malformed terms and non-boolean persisted/fresh flags. Quorum counts must be derived only from valid member ballots.
3. **Replica certificate validation.** Commit acknowledgements reject malformed records and non-member replicas before quorum counting.
4. **Joint configuration validation.** Old and new membership sets reject empty, malformed and duplicate member identifiers. Acknowledgements must have valid shape before old/new quorum intersection is evaluated.
5. **Full deduplication scope.** Effect identity now includes tenant, cluster, namespace, logical actor, incarnation and command ID. The payload digest is compared separately; same scoped key with a different digest is a conflict.
6. **Untrusted command and ledger types.** Reject arrays/primitives as command records and require an actual Map as the abstract dedup ledger.

## Required follow-up tests

- Same command ID in different tenants, clusters, namespaces, actors and incarnations.
- Raft term changes without an actor ownership transfer, and ownership-epoch changes while the Raft term remains constant.
- Non-member voters/candidates and malformed vote records.
- Duplicate member configuration entries and malformed commit acknowledgements.
- Crash/restart between persisting a vote and responding to a vote request.
- Log matching, conflicting suffix truncation and commit-index monotonicity under message reordering.
- Joint-consensus transition crashes at every old/new quorum boundary.
- Atomic sink fence update concurrent with effect settlement.
- Durability of dedup records across snapshot restore and compaction.

## Evidence boundary

The original bounded oracle's recorded hosted workflow failed on an earlier head; its log endpoint was unavailable for diagnosis. No exact-head run has been returned for the corrective commits yet. Do not claim the corrections pass until Node executes the updated model and the exact SHA is recorded in Actions. Even a passing finite oracle is not a Raft implementation or an unbounded consensus proof.

## Second audit pass — quorum, prefix and command binding

The follow-up model patch at exact head `8f8bf9d0adc1c2fba7e13a51ffc79cf9c48ab2c2` adds the following corrective checks:

7. **Commit acknowledgements bind one committed prefix.** The commit predicate now requires the requested Raft term and a caller-pinned prefix digest at/above the target index. Two acknowledgements for different entry prefixes cannot be combined into a quorum merely because each index is numerically large enough.
8. **Joint-consensus acknowledgements bind one configuration transition point.** Old/new quorum counts are computed only from durable acknowledgements for the same requested term and prefix digest. Mixed-term and mixed-prefix acknowledgements are negative controls.
9. **Recovery rejects impossible term regression and foreign replicas.** The bounded committed-log reference checks nondecreasing entry terms and rejects non-member names in the durable-replica certificate.
10. **Command identity binds actual payload bytes.** The reference now recomputes SHA-256 over the UTF-8 payload before consulting/updating the dedupe ledger; a caller cannot alter payload bytes while retaining a stale caller-supplied hash. A correctly rehashed changed payload under the same scoped command ID remains a conflict.

### Evidence status of this correction

- Source edits were committed and read back from the PR branch at `8f8bf9d0adc1c2fba7e13a51ffc79cf9c48ab2c2`.
- The workflow `NonStop fencing reference oracle` was created for that exact push, but its job was still queued with `steps: null` when inspected. This is **NOT_EXECUTED**, not a pass or failure.
- No TLC, SMT solver, compiler, guest, storage-provider or distributed fault-injection execution is claimed for this commit.
- The model continues to be a bounded reference oracle. It still does not implement Raft, prove log-matching across independently stored replica contents, model atomic database transactions, or prove unbounded safety/liveness. Quorum acknowledgements assume the supplied prefix digest is authenticated by the transport/storage boundary; that binding needs a separate protocol/integration proof.

### Additional tests still required

- A correct same-term, same-index-prefix joint quorum must be accepted.
- A correct commit quorum must be rejected when the expected prefix digest differs by one bit.
- Acks at higher indexes may count only if they carry the same authenticated digest for the requested committed prefix.
- Crash/restart tests must cover a persisted vote before reply, append before commit-index advancement, and commit-index advancement before reply.
- Concurrent fence advancement and effect settlement require a linearizable sink model; the current synchronous JavaScript reference does not model concurrency.
