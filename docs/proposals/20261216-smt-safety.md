# SMT safety

Tracks #121. Proposed implementation contract, NOT_EXECUTED.

Encode linear obligation conservation, join soundness, loop inductiveness, atomic transfer, effect containment, uniqueness and physical completion. Each safety query asserts negation; expect UNSAT with stated assumptions. Weaken each relevant guard and require SAT witness. Distinguish bounded transition proofs from whole-program guarantees.

Coordinate https://github.com/atto-lang/atto-spec/pull/883, https://github.com/atto-lang/atto-spec/pull/885 and https://github.com/atto-lang/atto-spec/pull/886 plus earlier #866–869 in atto-spec. Audit existing implementation before changing it. Require executable positive/negative tests and exact-head receipts. No implementation claim.
