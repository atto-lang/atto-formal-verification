-- AI-assisted OpenAI ChatGPT.
-- Abstract finite-range CNF semantics, not a proof of the Rust or C parser.
import Lean
set_option warningAsError true
namespace AttoReceipt
def InBoth (alo ahi blo bhi x : Nat) : Prop :=
  alo ≤ x ∧ x < ahi ∧ blo ≤ x ∧ x < bhi
def Overlap (n alo ahi blo bhi : Nat) : Prop :=
  ∃ x : Nat, x < n ∧ InBoth alo ahi blo bhi x
-- One positive clause requires a selected byte; negative unit clauses forbid
-- selection outside the intersection. Assignment indices are zero-based here.
def EncodedSat (n alo ahi blo bhi : Nat) : Prop :=
  ∃ a : Nat → Prop,
    (∃ x : Nat, x < n ∧ a x) ∧
    (∀ x : Nat, x < n → a x → InBoth alo ahi blo bhi x)
theorem sat_iff_overlap (n alo ahi blo bhi : Nat) :
    EncodedSat n alo ahi blo bhi ↔ Overlap n alo ahi blo bhi := by
  constructor
  · intro h
    obtain ⟨a, hSome, hOnly⟩ := h
    obtain ⟨x, hx, hax⟩ := hSome
    exact ⟨x, hx, hOnly x hx hax⟩
  · intro h
    obtain ⟨x, hx, hRange⟩ := h
    refine ⟨(fun y => y = x), ⟨x, hx, rfl⟩, ?_⟩
    intro y _hyBound hy
    cases hy
    exact hRange
theorem unsat_excludes_overlap (n alo ahi blo bhi : Nat)
    (h : ¬ EncodedSat n alo ahi blo bhi) :
    ¬ Overlap n alo ahi blo bhi := by
  intro hOverlap
  exact h ((sat_iff_overlap n alo ahi blo bhi).mpr hOverlap)
#print axioms sat_iff_overlap
#print axioms unsat_excludes_overlap
end AttoReceipt
