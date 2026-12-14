# Affine resource calculus v1

The model makes the post-consumption transition unavailable and models a single exclusive loan. It is deliberately not a complete type-safety calculus. Obligations: consume requires owned state; loan must be released before consume; consumed is terminal even for arbitrary nonempty continuations. The examples are positive and negative reduction controls.

Acceptance: execute Lean 4 on the exact candidate source with no sorry, record version and exit status; add proof mutation controls before elevating the evidence. Next: resource maps, linear disposition on exceptional exits, scoped lifetimes and preservation/progress. No claim of proof execution until the kernel has checked this file. Do not export private source.
