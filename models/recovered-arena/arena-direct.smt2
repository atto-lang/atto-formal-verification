; Abstract fixed-capacity bump allocation with an already validated LIFO mark.
; No concurrency, pointer validity, reclamation, or implementation refinement claim.
(set-logic QF_BV)
(set-option :timeout 5000)
(define-fun z () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(declare-const cap (_ BitVec 64))
(declare-const cur (_ BitVec 64))
(declare-const size (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const mark (_ BitVec 64))
(declare-const p (_ BitVec 64))
(define-fun inv () Bool (and (bvule cur cap) (bvule cap #x0000000100000000)))
(define-fun align-ok () Bool (and (distinct a z) (bvule a #x0000000000001000) (= (bvand a (bvsub a one)) z)))
(define-fun pad () (_ BitVec 64) (bvand (bvneg cur) (bvsub a one)))
(define-fun rem () (_ BitVec 64) (bvsub cap cur))
(define-fun ok () Bool (and inv align-ok (distinct size z) (bvule pad rem) (bvule size (bvsub rem pad))))
(define-fun start () (_ BitVec 64) (bvadd cur pad))
(define-fun next () (_ BitVec 64) (ite ok (bvadd start size) cur))
(define-fun rollback () (_ BitVec 64) (ite (bvule mark cur) mark cur))
; 1. Remaining space subtraction exact.
(push) (assert (and inv (distinct ((_ zero_extend 1) rem) (bvsub ((_ zero_extend 1) cap) ((_ zero_extend 1) cur))))) (check-sat) (pop)
; 2. Padding bounded by alignment.
(push) (assert (and align-ok (bvuge pad a))) (check-sat) (pop)
; 3. Allocated range starts at or after old cursor.
(push) (assert (and ok (bvult start cur))) (check-sat) (pop)
; 4. General capacity lemma for ANY admitted padding p; substitute pad.
(push) (assert (and inv (bvule p rem) (distinct size z) (bvule size (bvsub rem p)) (or (bvugt (bvadd (bvadd cur p) size) cap) (bvule (bvadd (bvadd cur p) size) (bvadd cur p))))) (check-sat) (pop)
; 5. End equals exact widened sum, no unsigned wrapping.
(push) (assert (and ok (distinct ((_ zero_extend 2) next) (bvadd (bvadd ((_ zero_extend 2) cur) ((_ zero_extend 2) pad)) ((_ zero_extend 2) size))))) (check-sat) (pop)
; 6. Rejection changes no cursor state.
(push) (assert (and inv (not ok) (distinct next cur))) (check-sat) (pop)
; 7. Validated rollback preserves bounds.
(push) (assert (and inv (bvule mark cur) (or (distinct rollback mark) (bvugt rollback cap)))) (check-sat) (pop)
; 8. Reject out-of-range marks without mutation (not a proof of mark authenticity).
(push) (assert (and inv (bvugt mark cur) (distinct rollback cur))) (check-sat) (pop)
; 9. Exact capacity success.
(push) (assert (and ok (= cap #x0000000000001000) (= cur one) (= a #x0000000000000008) (= next cap))) (check-sat) (pop)
; 10. Oversized input rejected even when unsigned addition would wrap.
(push) (assert (and inv (= cur one) (= cap #x0000000000001000) (= a one) (= size #xffffffffffffffff) (not ok))) (check-sat) (pop)
; 11. Nontrivial rollback witness.
(push) (assert (and inv (= cur #x0000000000000008) (= mark one) (= rollback one))) (check-sat) (pop)
