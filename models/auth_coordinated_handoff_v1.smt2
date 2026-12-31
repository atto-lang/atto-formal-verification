(set-logic QF_BV)
(define-sort U () (_ BitVec 64))
(declare-const s U)
(declare-const r U)
(declare-const t U)
(declare-const active Bool)
(declare-const op (_ BitVec 2))
; 0 pause, 1 fence receiver, 2 activate, 3 no-op.
(define-fun pause () Bool (and (= op #b00) active (bvugt t s)))
(define-fun fence () Bool (and (= op #b01) (not active) (bvugt s r)))
(define-fun activate () Bool (and (= op #b10) (not active) (= s r)))
(define-fun ns () U (ite pause t s))
(define-fun nr () U (ite fence s r))
(define-fun na () Bool (ite pause false (or active activate)))
(define-fun inv ((a Bool) (x U) (y U)) Bool (and (bvuge x y) (or (not a) (= x y))))
; One-step inductive invariant under a coordinated, monotonic controller.
(push) (assert (inv active s r)) (assert (not (inv na ns nr))) (check-sat) (pop)
(push) (assert (bvult ns s)) (check-sat) (pop)
(push) (assert (bvult nr r)) (check-sat) (pop)
(push) (assert (and activate (distinct s r))) (check-sat) (pop)
(push) (assert (and pause na)) (check-sat) (pop)
; Mutant activation ignores receiver fence.
(push) (assert (inv active s r)) (assert (not active)) (assert (distinct s r)) (assert (not (inv true s r))) (check-sat) (pop)
; Mutant pause does not clear active.
(push) (assert (inv active s r)) (assert pause) (assert (not (inv active ns nr))) (check-sat) (pop)
; Reachability of each productive transition.
(push) (assert (inv active s r)) (assert pause) (check-sat) (pop)
(push) (assert (inv active s r)) (assert fence) (check-sat) (pop)
(push) (assert (inv active s r)) (assert activate) (check-sat) (pop)
