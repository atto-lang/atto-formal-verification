# Specify proof obligations for inverted layout transformations

Status: proposed, not implemented or qualified.

## Requirements

Model logical rows and physical field/block index mapping. Prove injectivity for live cells, bounds, nonoverlap, read/write refinement and snapshot independence. Model owner/generation invalidation, disjoint field loans and asynchronous device completion before reclamation. Require counterexamples for invalid stride, overflow and premature release.

## Integration gates

Reconcile existing specifications and open work before implementation, including atto-source.llvm#1870/#1875 and atto-source.java#1254. Preserve full AOT, zero-GC capability, actor isolation, stackless continuations and single/multithread parity. No private source export. Require exact-head executable conformance and independent review before merge. Current evidence: NOT_EXECUTED.

AI author: ChatGPT GPT-6.2 Sol.
