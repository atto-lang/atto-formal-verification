; Two serialized physical receipt refunds, one atomic ledger per tenant.
; Positive charge, exact trusted receipt, no proof of the underlying allocator.
(set-logic QF_BV)
(define-fun U () (_ BitVec 64) #xffffffffffffffff)
(define-fun Z () (_ BitVec 64) (_ bv0 64))
(define-fun O () (_ BitVec 64) (_ bv1 64))
(define-fun W ((x (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) x))
(declare-const cap (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const ga (_ BitVec 64))
(declare-const gb (_ BitVec 64))
(declare-const ta (_ BitVec 64))
(declare-const tb (_ BitVec 64))
(declare-const req (_ BitVec 64))
(declare-const owner-a Bool)
(declare-const owner-b Bool)
(assert (and (distinct ga Z) (distinct gb Z)
  (=> (= ga U) (= a Z)) (=> (= gb U) (= b Z))
  (bvule (bvadd (W a) (W b)) (W cap))))
(define-fun used () (_ BitVec 64) (bvadd a b))
(define-fun valid ((owner Bool) (g (_ BitVec 64)) (t (_ BitVec 64)) (c (_ BitVec 64))) Bool
  (and owner (= g t) (distinct c Z)))
(define-fun ra () Bool (valid owner-a ga ta a))
(define-fun rb () Bool (valid owner-b gb tb b))
(define-fun ca () (_ BitVec 64) (ite ra a Z))
(define-fun cb () (_ BitVec 64) (ite rb b Z))
(define-fun an () (_ BitVec 64) (ite ra Z a))
(define-fun bn () (_ BitVec 64) (ite rb Z b))
(define-fun gan () (_ BitVec 64) (ite ra (bvadd ga O) ga))
(define-fun gbn () (_ BitVec 64) (ite rb (bvadd gb O) gb))
; Reclaim order cannot alter the exact final aggregate.
(push 1)(assert (distinct (bvsub (bvsub used ca) cb) (bvsub (bvsub used cb) ca)))(check-sat)(pop 1)
; Each order is exact widened arithmetic and cannot underflow.
(push 1)(assert (or (bvugt ca used) (bvugt cb (bvsub used ca)) (bvugt cb used) (bvugt ca (bvsub used cb))))(check-sat)(pop 1)
(push 1)(assert (distinct (W (bvsub (bvsub used ca) cb)) (bvadd (W an) (W bn))))(check-sat)(pop 1)
; Concurrent duplicate requests serialized: second matched receipt cannot refund again.
(push 1)(assert ra)(assert (valid owner-a gan ta an))(check-sat)(pop 1)
; Same receipt remains stale after successful re-admission into nonretired slot.
(push 1)(assert ra)(assert (distinct gan U))(assert (distinct req Z))(assert (valid owner-a gan ta req))(check-sat)(pop 1)
; Foreign receipt cannot change either its own charge or slot identity.
(push 1)(assert (not owner-a))(assert (or (distinct an a) (distinct gan ga)))(check-sat)(pop 1)
; Both final-generation refunds retire slots and settle full balance.
(push 1)(assert ra)(assert rb)(assert (= ga (bvsub U O)))(assert (= gb (bvsub U O)))
(assert (or (distinct gan U) (distinct gbn U) (distinct (bvsub (bvsub used ca) cb) Z)))(check-sat)(pop 1)
; Mutant: second debit of same receipt would underflow when no sibling charge remains.
(push 1)(assert ra)(assert (= b Z))(assert (bvugt a (bvsub used ca)))(check-sat)(pop 1)
; Mutant: checking just positive charge admits stale receipt after reuse.
(push 1)(assert ra)(assert (distinct gan U))(assert (distinct req Z))(assert (distinct gan ta))(check-sat)(pop 1)
; Nonvacuity: both final-generation reservations can consume the full U64 quota and settle.
(push 1)(assert ra)(assert rb)(assert (= ga (bvsub U O)))(assert (= gb (bvsub U O)))(assert (= cap U))(assert (= used U))(check-sat)(pop 1)
(exit)
