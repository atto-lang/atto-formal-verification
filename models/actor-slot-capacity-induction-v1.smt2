; MODEL_ONLY: parametric capacity and one-step preservation, not runtime refinement.
; One focal actor and aggregate count of all other occupied slots. All integers
; mathematical, transitions atomic, no assumption of finite capacity bound.
(set-logic QF_LIA)
(declare-const capacity Int)
(declare-const others Int)
(declare-const phase Int) ; 0 fresh, 1 reserved, 2 running, 3 terminal, 4 released
(declare-const slot Int)
(declare-const notice Int)
(declare-const joined Int)
(declare-const p Int)
(declare-const s Int)
(declare-const n Int)
(declare-const j Int)
(define-fun valid ((ph Int) (sl Int) (no Int) (jo Int)) Bool
  (and (> capacity 0) (>= others 0) (<= (+ others sl) capacity)
       (<= 0 ph) (<= ph 4) (<= 0 sl) (<= sl 1)
       (<= 0 no) (<= no 1) (<= 0 jo) (<= jo 1)
       (= sl (ite (and (>= ph 1) (<= ph 3)) 1 0))
       (= no (ite (= ph 4) 1 0)) (=> (= jo 1) (= no 1))))
(assert (valid phase slot notice joined))
; Six atomic transition relations: reserve, publish, rollback, terminal, deliver, join.
(define-fun reserve () Bool (and (= phase 0) (< others capacity) (= p 1) (= s 1) (= n 0) (= j 0)))
(define-fun publish () Bool (and (= phase 1) (= p 2) (= s slot) (= n notice) (= j joined)))
(define-fun rollback () Bool (and (= phase 1) (= p 0) (= s 0) (= n 0) (= j 0)))
(define-fun terminal () Bool (and (= phase 2) (= p 3) (= s slot) (= n notice) (= j joined)))
(define-fun deliver () Bool (and (= phase 3) (= p 4) (= s 0) (= n 1) (= j 0)))
(define-fun join () Bool (and (= phase 4) (= joined 0) (= p phase) (= s slot) (= n notice) (= j 1)))
; Each UNSAT query checks arbitrary valid prestate and no invalid poststate.
(push) (assert reserve) (assert (not (valid p s n j))) (check-sat) (pop)
(push) (assert publish) (assert (not (valid p s n j))) (check-sat) (pop)
(push) (assert rollback) (assert (not (valid p s n j))) (check-sat) (pop)
(push) (assert terminal) (assert (not (valid p s n j))) (check-sat) (pop)
(push) (assert deliver) (assert (not (valid p s n j))) (check-sat) (pop)
(push) (assert join) (assert (not (valid p s n j))) (check-sat) (pop)
; Nonvacuity: each action has at least one enabled valid pre/post pair.
(push) (assert reserve) (assert (valid p s n j)) (check-sat) (pop)
(push) (assert publish) (assert (valid p s n j)) (check-sat) (pop)
(push) (assert rollback) (assert (valid p s n j)) (check-sat) (pop)
(push) (assert terminal) (assert (valid p s n j)) (check-sat) (pop)
(push) (assert deliver) (assert (valid p s n j)) (check-sat) (pop)
(push) (assert join) (assert (valid p s n j)) (check-sat) (pop)
; Four SAT mutation witnesses: admission without capacity, early slot release,
; early join, and repeated terminal notification.
(push) (assert (= phase 0)) (assert (= p 1)) (assert (= s 1)) (assert (= n 0)) (assert (= j 0)) (assert (not (valid p s n j))) (check-sat) (pop)
(push) (assert (= phase 2)) (assert (= p 3)) (assert (= s 0)) (assert (= n 0)) (assert (= j 0)) (assert (not (valid p s n j))) (check-sat) (pop)
(push) (assert (= phase 2)) (assert (= p phase)) (assert (= s slot)) (assert (= n notice)) (assert (= j 1)) (assert (not (valid p s n j))) (check-sat) (pop)
(push) (assert (= phase 4)) (assert (= p phase)) (assert (= s slot)) (assert (= n (+ notice 1))) (assert (= j joined)) (assert (not (valid p s n j))) (check-sat) (pop)
