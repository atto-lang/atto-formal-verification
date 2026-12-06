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
