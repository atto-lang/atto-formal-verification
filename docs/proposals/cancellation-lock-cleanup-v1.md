# Atomic task cancellation and lock cleanup v1

Status: **MODEL_ONLY**. The model is a one-task, one-peer, one-lock atomic transition system with positive, non-reused generation identity. It does not establish scheduler fairness, physical unlock memory ordering, exception/unwind implementation, multiple-lock ordering, or compiler refinement.

## Stable obligation IDs
| ID | Statement | Expected |
|---|---|---|
| cancel.lock.terminal-no-owner | Inductive phase/owner invariant | UNSAT |
| cancel.lock.peer-isolation | Peer lock is not changed by selected task | UNSAT |
| cancel.lock.stale-ticket | Stale generation cannot mutate phase or ownership | UNSAT |
| cancel.lock.phase-monotone | Phase cannot regress | UNSAT |
| cancel.lock.no-reacquire | Cancelling task cannot acquire a lock | UNSAT |
| cancel.lock.cancel-retains | Cancellation request alone does not release | UNSAT |
| cancel.lock.cleanup-post | Matched scheduled cleanup terminates without owned lock | UNSAT |

Four SAT witnesses characterize omitted release, wrong-owner release, stale release and reacquisition guards. Two SAT controls show that cleanup with a task or peer lock is reachable. These are model mutation witnesses, not production mutation-test kills.

## Backend refinement obligations
All nine compiler/runtime lanes (java, rs, llvm, net, cranelift, wasm, js, forge, wasmtime) are UNQUALIFIED for this model. Each lane must map phase, generation, owner and terminal publication to concrete implementation state; execute compiled cancellation/cleanup guests, including stale generation and peer isolation; validate actual lock release and failure handling. Prove or explicitly bound concurrent interleavings. No host-only result upgrades a backend.

## Local evidence
Z3 4.13.3.0 via libz3: seven UNSAT and six SAT verdicts, in order. Exact input Git blob 7547bcbf75ff9e9482fc92cce3c93e45ff1ed330. Hosted workflow is a separate pinned solver replay. No cross-org transfer or secrets.

## Multiple-lock unwind extension

Separate bounded candidate model: two tasks, two exclusive globally ordered locks, two generations per task. Each task maintains a stack; acquisition is strictly increasing, release/cleanup is LIFO, cancellation blocks acquisition, and terminal publication requires an empty stack. A matching scheduled cleanup reduces the rank (remaining stack length + 1) until terminal. This does not assert fairness, actual blocking wait-graph deadlock freedom, memory ordering, exception unwinding implementation or backend refinement.

Authoring runtime: 212 reachable states, 6784 transition evaluations, 772 state-changing transitions, all 36 generation/phase pairs. Seven defective variants detected: stale-ticket -> stale-ticket; late-acquire -> late-acquire; reverse-order -> lock-order; peer-release -> peer-lock; early-terminal -> terminal-debt; wrong-unwind -> unwind-order; stalled-cleanup -> cleanup-progress. Actual hosted execution is separate evidence. All nine backend implementations remain unqualified.
