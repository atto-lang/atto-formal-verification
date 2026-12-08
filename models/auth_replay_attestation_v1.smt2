(set-logic QF_AUFBV)
(define-sort U () (_ BitVec 64))
(define-sort M () (Array U (_ BitVec 65)))
(declare-const left M)
(declare-const right M)
(declare-const k U)
(declare-const j U)
(declare-const v U)
(declare-const w U)
(declare-const put Bool)
(define-fun cell ((x U)) (_ BitVec 65) (concat #b1 x))
(define-fun empty () (_ BitVec 65) (_ bv0 65))
(define-fun step ((m M)) M (store m k (ite put (cell v) empty)))
; Inductive determinism for two replicas with equal prior states and operation.
(push) (assert (= left right)) (assert (distinct (step left) (step right))) (check-sat) (pop)
; Mutation: different payload can create different state.
(push) (assert (= left right)) (assert (distinct v w)) (assert (distinct (store left k (cell v)) (store right k (cell w)))) (check-sat) (pop)
; Updating a distinct key preserves the other cell.
(push) (assert (distinct j k)) (assert (distinct (select (step left) j) (select left j))) (check-sat) (pop)
; PUT and DELETE have distinct representations even for value zero.
(push) (assert (= (cell (_ bv0 64)) empty)) (check-sat) (pop)
; Repeating the same operation is idempotent for this map projection.
(push) (assert (distinct (step (step left)) (step left))) (check-sat) (pop)
; Reordering two different PUTs on the same key is observable.
(push) (assert (distinct v w)) (assert (distinct (store (store left k (cell v)) k (cell w)) (store (store left k (cell w)) k (cell v)))) (check-sat) (pop)
