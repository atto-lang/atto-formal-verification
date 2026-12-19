; Atomic ledger version-space accounting, unsigned 64-bit counters.
; Each outstanding reservation requires exactly one future versioned refund.
; Refund identity/quiescence, fair execution and atomicity are assumptions.
(set-logic QF_BV)
(declare-const v (_ BitVec 64))
(declare-const n (_ BitVec 64))
(define-fun U () (_ BitVec 64) #xffffffffffffffff)
(define-fun one () (_ BitVec 64) (_ bv1 64))
(define-fun zero () (_ BitVec 64) (_ bv0 64))
(define-fun w ((x (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) x))
(define-fun headroom () (_ BitVec 64) (bvsub U v))
(define-fun invariant ((ver (_ BitVec 64)) (live (_ BitVec 64))) Bool (bvule live (bvsub U ver)))
(assert (invariant v n))
; Reserve must budget its own increment plus the new refund increment.
(define-fun admit () Bool (bvuge (w headroom) (bvadd (w n) (_ bv2 65))))
(define-fun refund () Bool (distinct n zero))
(define-fun av () (_ BitVec 64) (bvadd v one))
(define-fun an () (_ BitVec 64) (bvadd n one))
(define-fun rn () (_ BitVec 64) (bvsub n one))
; Initial state: no pending refunds at any version.
(push 1)(assert (not (invariant v zero)))(check-sat)(pop 1)
; Admission preserves drain credits and neither increment wraps.
(push 1)(assert admit)(assert (or (not (invariant av an)) (bvule av v) (bvule an n)))(check-sat)(pop 1)
; Every pending refund has sufficient version space and decrements debt.
(push 1)(assert refund)(assert (or (not (invariant av rn)) (bvule av v) (bvuge rn n)))(check-sat)(pop 1)
; At exhausted version, all reservations must already be drained.
(push 1)(assert (= v U))(assert refund)(check-sat)(pop 1)
; Draining all current debt without new admissions cannot wrap the version.
(push 1)(assert (bvugt (bvadd (w v) (w n)) (w U)))(check-sat)(pop 1)
; Exact guard equals the widened post-admission debt plus version budget.
(push 1)(assert (distinct admit (bvule (bvadd (bvadd (w v) (w n)) (_ bv2 65)) (w U))))(check-sat)(pop 1)
; Mutant: budgeting only one new increment can strand an outstanding refund.
(push 1)(assert (bvuge (w headroom) (bvadd (w n) (_ bv1 65))))(assert (not (invariant av an)))(check-sat)(pop 1)
; Mutant: checking n+2 in 64 bits can wrap the required budget.
(push 1)(assert (bvuge headroom (bvadd n (_ bv2 64))))(assert (not admit))(check-sat)(pop 1)
; Nonvacuity: reserve exactly enough for a final matched refund at U.
(push 1)(assert (= v (bvsub U (_ bv2 64))))(assert (= n zero))(assert admit)(assert (= (bvadd av one) U))(check-sat)(pop 1)
(exit)
