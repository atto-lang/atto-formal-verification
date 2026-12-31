; Scheduler admission race model for one-shot CPU graph execution.
; The executor can start/finish a worker before its submit callback returns.
; A later rejection overrides the worker result. Finite-state safety abstraction,
; not a proof of C++ memory ordering, executor liveness, or production refinement.
(set-logic QF_LIA)
(declare-const admission Int)   ; 0=pending, 1=accepted, 2=rejected
(declare-const worker Int)      ; 0=not started, 1=running, 2=completed
(declare-const terminal Int)    ; 0=pending, 1=value, 2=exec error, 3=cancel, 4=admission error
(declare-const deliveries Int)
(declare-const claims Int)
(declare-const cancelled Bool)
(declare-const overflow Bool)
(assert (and (<= 0 admission 2) (<= 0 worker 2) (<= 0 terminal 4)
             (<= 0 deliveries 2) (<= 0 claims 1) (<= claims deliveries)))
(assert (=> (= worker 0) (= claims 0)))
(assert (=> (>= worker 1) (= claims 1)))
(assert (=> (= terminal 1) (and (= admission 1) (= worker 2) (= claims 1)
                               (not cancelled) (not overflow))))
(assert (=> (= terminal 2) (and (= admission 1) (= worker 2) overflow)))
(assert (=> (= terminal 3) cancelled))
(assert (=> (= terminal 4) (= admission 2)))
(assert (=> (= admission 2) (= terminal 4)))
(assert (=> (= admission 0) (= terminal 0)))
(assert (=> cancelled (not (= terminal 1))))
(assert (=> overflow (not (= terminal 1))))
(assert (=> (= worker 2) (>= deliveries 1)))
; Safety violations: every query must be UNSAT.
(push) (assert (and (= terminal 1) (not (= admission 1)))) (check-sat) (pop)
(push) (assert (and (= terminal 1) (= admission 2))) (check-sat) (pop)
(push) (assert (and (= terminal 1) (not (= worker 2)))) (check-sat) (pop)
(push) (assert (> claims 1)) (check-sat) (pop)
(push) (assert (and (= admission 2) (= worker 2) (= terminal 1))) (check-sat) (pop)
(push) (assert (and cancelled (= terminal 1))) (check-sat) (pop)
(push) (assert (and overflow (= terminal 1))) (check-sat) (pop)
(push) (assert (and (= admission 2) (not (= terminal 4)))) (check-sat) (pop)
; Non-vacuity witnesses: every valid scenario must be SAT.
(push) (assert (and (= admission 1) (= worker 2) (= terminal 1)
                    (= deliveries 1) (= claims 1) (not cancelled) (not overflow))) (check-sat) (pop)
(push) (assert (and (= admission 1) (= worker 2) (= terminal 1)
                    (= deliveries 2) (= claims 1))) (check-sat) (pop)
(push) (assert (and (= admission 0) (= worker 2) (= terminal 0)
                    (= deliveries 1) (= claims 1))) (check-sat) (pop)
(push) (assert (and (= admission 2) (= worker 2) (= terminal 4)
                    (= deliveries 1) (= claims 1) overflow)) (check-sat) (pop)
(push) (assert (and (= admission 1) (= worker 2) (= terminal 2)
                    overflow (= claims 1))) (check-sat) (pop)
(push) (assert (and (= admission 1) (= worker 1) (= terminal 3)
                    cancelled (= claims 1))) (check-sat) (pop)
