# Specify proof obligations for actor recovery and vault publication

Draft design · NOT_EXECUTED

Model the [actor lifecycle](https://github.com/atto-lang/atto-spec/pull/940) and [vault revisions](https://github.com/atto-lang/atto-spec/pull/939) separately. The following arguments depend on atomic durable conditional writes, immutable pinned bytes, stable operation IDs and non-reused epochs. Each storage adapter must justify those assumptions.

## Abstract state and proof sketches

Start with an empty inbox, cursor zero, no owner, epoch zero and a valid genesis manifest. Crash discards all volatile state. Keep durable inbox, owner record, timer generations, committed receipts and manifest head. A takeover atomically replaces the owner and advances the epoch. Model delayed operations explicitly.

| ID | Claim and inductive step | Defective control |
| --- | --- | --- |
| DR1 | Only the current owner may commit. Takeover strictly increases the epoch. Commit compares both fields in the same transaction, so an earlier pair cannot match. | Check ownership before pausing, then publish after takeover without rechecking. |
| DR2 | Every acknowledged input is pending or consumed. Append persists before ACK. Only consumption of the next sequence can advance the cursor, atomically with state and receipt. Crash preserves this partition. | Persist the cursor before the state and crash between writes. |
| DR3 | A published head references a complete version. Staging leaves the old head reachable. Publication requires verified durable payloads. Reclamation excludes all pinned and current roots. | Reclaim a pinned blob after advancing the head, then read the old snapshot. |
| DR4 | Restore cannot create authority. Decode produces data only. All handles derive from current host policy and are checked at use. | Restore a previously granted handle after revocation. |
| DR5 | A retained operation ID maps to at most one payload and receipt. Atomic insert or matching lookup preserves uniqueness. | Drop a reply and append again without checking the receipt. |

## Falsification plan

Explore two contenders, two messages, one timer, two manifest generations and a delayed writer. Inject crash before and after every durable transition. Include a successful activation and commit witness to rule out vacuous safety. Require a counterexample per defective control and minimize its trace. Record actual bounds, model revision, solver version, command, output and replayable witnesses. Treat timeout or unknown as inconclusive.

Separately test eventual wake under fair scheduling, eventual store availability, finite failures and a compatible image. Without those assumptions a permanently quarantined actor is a valid counterexample to unconditional progress. External effects can be duplicated outside the transactional boundary. No exactly-once delivery theorem is proposed.
