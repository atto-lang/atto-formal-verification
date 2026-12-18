# Typed AI inference safety obligations — proposed

Canonical semantics remain in atto-spec. Model providers as adversarial nondeterministic input, not truthful oracles. No solver run or proof is claimed.

| ID | Safety property | Deliberately defective control |
|---|---|---|
| AI-F01 | Decoder returns only schema-admissible values | Bypass required-field check |
| AI-F02 | No assurance escalation without matching evidence | Reuse evidence for different value |
| AI-F03 | Partial stream never inhabits complete state | Premature completion |
| AI-F04 | Tool dispatch requires live scoped capability | Accept model-provided authority |
| AI-F05 | Resource counters stay within configured bounds | Integer wrap or unchecked allocation |
| AI-F06 | Cancelled request cannot commit late result | Remove terminal-state guard |
| AI-F07 | Owned resources released exactly once | Duplicate cleanup or missing cleanup |
| AI-F08 | Retries preserve deadline and budget | Reset budget on fallback |
| AI-F09 | Committed effect is not repeated by replay | Lose deduplication receipt |
| AI-F10 | Actor isolation preserved across suspension | Retain foreign mutable borrow |

Plan SMT checks for arithmetic and admission, state-machine exploration for cancellation/retry/streaming, and implementation refinement checks against portable decoder and runtime. For each property record explicit assumptions, bounds, solver version, exact model hash, reproducible command and counterexample controls. Liveness requires stated fairness/provider assumptions; external exactly-once effects require transactional or idempotent cooperation, otherwise report uncertain outcome. UNKNOWN or timeout is not proof. Statistical model accuracy and factual truth are outside these safety theorems.

Status: PLANNED; no UNSAT/SAT, machine-checked theorem or backend conformance evidence yet.