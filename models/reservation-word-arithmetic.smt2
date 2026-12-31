; Full-width machine-word arithmetic for the reservation CAS model.
; A single atomic update of a trusted ledger; no memory-order or CAS refinement proof.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const req (_ BitVec 64))
(declare-const version (_ BitVec 64))
(define-fun zero () (_ BitVec 64) (_ bv0 64))
(define-fun one () (_ BitVec 64) (_ bv1 64))
(define-fun maxword () (_ BitVec 64) #xffffffffffffffff)
(define-fun w ((x (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) x))
(define-fun sum () (_ BitVec 65) (bvadd (w used) (w req)))
(define-fun next () (_ BitVec 64) (bvadd used req))
(define-fun room () Bool (bvule req (bvsub cap used)))
(define-fun eligible () Bool (and (distinct req zero) room (distinct version maxword)))
(assert (bvule used cap))
; Subtraction guard is equivalent to exact widened sum fitting capacity.
(push 1)(assert (distinct room (bvule sum (w cap))))(check-sat)(pop 1)
; Admitted update does not wrap or exceed capacity.
(push 1)(assert eligible)(assert (or (distinct (w next) sum) (bvugt next cap)))(check-sat)(pop 1)
; Positive reservation increases the ledger strictly.
(push 1)(assert eligible)(assert (not (bvugt next used)))(check-sat)(pop 1)
; Version increment is strictly monotone under the exhaustion guard.
(push 1)(assert eligible)(assert (not (bvugt (bvadd version one) version)))(check-sat)(pop 1)
; Refund with charge <= ledger is exact and never increases ledger.
(push 1)(assert (bvule req used))(assert (or (distinct (w (bvsub used req)) (bvsub (w used) (w req))) (bvugt (bvsub used req) used)))(check-sat)(pop 1)
; Reserve then refund the identical charge restores the original word.
(push 1)(assert eligible)(assert (distinct (bvsub next req) used))(check-sat)(pop 1)
; Exhausted version cannot admit even if there is space.
(push 1)(assert (= version maxword))(assert eligible)(check-sat)(pop 1)
; Mutant: checking a wrapped sum against capacity permits overcommit.
(push 1)(assert (distinct req zero))(assert (bvule next cap))(assert (bvugt sum (w cap)))(check-sat)(pop 1)
; Mutant: increment without exhaustion guard reuses zero.
(push 1)(assert (= version maxword))(assert (= (bvadd version one) zero))(check-sat)(pop 1)
; Positive control: exact full-capacity admission is possible.
(push 1)(assert eligible)(assert (= next cap))(assert (= cap maxword))(check-sat)(pop 1)
(exit)
