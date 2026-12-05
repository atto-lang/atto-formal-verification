# AttoLang Formal verification

Own independent verification-condition models, proof artifacts, solver adapters and certificate-checking interfaces. Canonical language semantics remain in [atto-spec](https://github.com/atto-lang/atto-spec); compiler lowering remains in each backend. Coordinate with [gradual verification #424](https://github.com/atto-lang/atto-spec/pull/424) and [trace semantics #523](https://github.com/atto-lang/atto-spec/pull/523).

## Governance and evidence

Follow [organization AGENTS.md](https://github.com/atto-lang/.github/blob/main/AGENTS.md), including exact-head tests, review lifecycle and private-source export restrictions. Experimental models are not normative specifications, machine-checked theorems, compiler support or guest execution receipts. Distinguish finite model checks, solver proof results, source checking and guest conformance; reject incomplete or unknown evidence rather than declaring a pass.

New development belongs on reviewed branches. No production feature is certified by this initial README.
