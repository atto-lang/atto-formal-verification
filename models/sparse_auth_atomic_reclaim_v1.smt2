(set-logic QF_BV)
(declare-const floor (_ BitVec 64))
(declare-const recordFloor (_ BitVec 64))
(declare-const generation (_ BitVec 64))
(declare-const recordGeneration (_ BitVec 64))
(declare-const cursor (_ BitVec 64))
(declare-const recordCursor (_ BitVec 64))
(declare-const binding Bool)
(declare-const policy Bool)
(declare-const certified Bool)
(declare-const present Bool)
(declare-const seen Bool)
(declare-const commit Bool)
(define-fun guard () Bool (and binding policy certified present (not seen) (= floor recordFloor) (= generation recordGeneration) (= cursor recordCursor)))
(define-fun removed () Bool (and guard commit))
(define-fun receipt () Bool (or seen removed))
(define-fun remaining () Bool (and present (not removed)))
; Concurrent higher floor cannot be removed by a previously valid record.
(push) (assert (and removed (bvugt floor recordFloor))) (check-sat) (pop)
(push) (assert (and binding policy certified present (not seen) commit (= generation recordGeneration) (= cursor recordCursor) (bvugt floor recordFloor))) (check-sat) (pop)
; An equal-version reinsert at a different cursor cannot be removed by replay.
(push) (assert (and removed (not (= cursor recordCursor)))) (check-sat) (pop)
(push) (assert (and binding policy certified present (not seen) commit (= generation recordGeneration) (= floor recordFloor) (not (= cursor recordCursor)))) (check-sat) (pop)
; Abort cannot remove the floor or publish a new receipt.
(push) (assert (and guard (not commit) (or (not remaining) receipt))) (check-sat) (pop)
; Receipt and deletion publish together in the abstract transaction.
(push) (assert (and present (not seen) (not (= (not remaining) receipt)))) (check-sat) (pop)
; Removal must bind generation, partition/scope and policy.
(push) (assert (and removed (or (not binding) (not policy) (not (= generation recordGeneration))))) (check-sat) (pop)
; Nonvacuous successful reclamation.
(push) (assert removed) (check-sat) (pop)
