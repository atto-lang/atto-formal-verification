; Two slot generations consumed only by reclaim; fresh actor IDs only by spawn.
; Trusted ownership, exact receipts, physical reclamation, atomic transitions.
; These are arithmetic refinement obligations, not a scheduler liveness proof.
(set-logic QF_BV)
(define-fun U () (_ BitVec 64) #xffffffffffffffff)
(define-fun z () (_ BitVec 64) (_ bv0 64))
(define-fun o () (_ BitVec 64) (_ bv1 64))
(define-fun w ((a (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) a))
(declare-const g (_ BitVec 64))
(declare-const h (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const cap (_ BitVec 64))
(declare-const req (_ BitVec 64))
(declare-const ticket (_ BitVec 64))
(declare-const minted (_ BitVec 64))
(declare-const action (_ BitVec 2))
(define-fun total () (_ BitVec 64) (bvadd a b))
(define-fun inv ((gen (_ BitVec 64)) (charge (_ BitVec 64)) (othergen (_ BitVec 64)) (othercharge (_ BitVec 64))) Bool
 (and (distinct gen z) (distinct othergen z)
      (=> (= gen U) (= charge z)) (=> (= othergen U) (= othercharge z))
      (bvule (bvadd (w charge) (w othercharge)) (w cap))))
(assert (inv g a h b))
; Slot admission requires an available generation and enough quota.
(define-fun reserve () Bool (and (= action #b01) (= a z) (distinct g U) (distinct req z) (bvule req (bvsub cap total))))
; Refund consumes the slot's last generation, not the global identity counter.
(define-fun refund () Bool (and (= action #b10) (distinct a z) (= ticket g)))
(define-fun gn () (_ BitVec 64) (ite refund (bvadd g o) g))
(define-fun an () (_ BitVec 64) (ite reserve req (ite refund z a)))
; Any selected-slot transition preserves both slots' quota and retirement invariant.
(push 1)(assert (not (inv gn an h b)))(check-sat)(pop 1)
; Any active matched receipt can refund without wrap, even if global ID is exhausted.
(push 1)(assert (= action #b10))(assert (distinct a z))(assert (= ticket g))(assert (= minted U))(assert (or (not refund) (bvule gn g) (distinct an z)))(check-sat)(pop 1)
; The last usable slot generation refunds exactly and becomes retired.
(push 1)(assert refund)(assert (= g (bvsub U o)))(assert (or (distinct gn U) (distinct an z)))(check-sat)(pop 1)
; Once retired the slot cannot be admitted again.
(push 1)(assert (= g U))(assert reserve)(check-sat)(pop 1)
; A stale receipt leaves identity and charge unchanged.
(push 1)(assert (= action #b10))(assert (distinct ticket g))(assert (or (distinct gn g) (distinct an a)))(check-sat)(pop 1)
; Checked global ID mint advances strictly; refund does not mint.
(push 1)(assert (distinct minted U))(assert (bvule (bvadd minted o) minted))(check-sat)(pop 1)
; Mutant: allowing admission into a retired slot violates the invariant.
(push 1)(assert (= g U))(assert (= a z))(assert (distinct req z))(assert (bvule req (bvsub cap total)))(assert (not (inv g req h b)))(check-sat)(pop 1)
; Mutant: requiring a fresh global actor ID to refund strands a live charge.
(push 1)(assert (= minted U))(assert refund)(assert (distinct a z))(check-sat)(pop 1)
; Nonvacuity: both siblings charged, final slot and global ID at boundary, valid refund.
(push 1)(assert (= minted U))(assert (= g (bvsub U o)))(assert refund)(assert (distinct b z))(assert (= gn U))(assert (= an z))(check-sat)(pop 1)
(exit)
