; Atomic abstract cancellation and lock cleanup for one task and one peer.
; phase: 0 active, 1 cancelling, 2 terminal; owner: 0 free, 1 task, 2 peer.
; Events: 0 acquire, 1 release, 2 cancel, 3 cleanup, 4 finish.
; Non-reused positive generation identities; no fairness or memory-order claim.
(set-logic QF_LIA)
(declare-const phase Int)
(declare-const owner Int)
(declare-const generation Int)
(declare-const ticket Int)
(declare-const event Int)
(define-fun inv ((p Int) (o Int)) Bool
 (and (<= 0 p) (<= p 2) (<= 0 o) (<= o 2) (=> (= p 2) (distinct o 1))))
(assert (inv phase owner))
(assert (> generation 0))
(define-fun matched () Bool (= ticket generation))
(define-fun acquire () Bool (and matched (= event 0) (= phase 0) (= owner 0)))
(define-fun release () Bool (and matched (= event 1) (= owner 1) (distinct phase 2)))
(define-fun cancel () Bool (and matched (= event 2) (= phase 0)))
(define-fun cleanup () Bool (and matched (= event 3) (= phase 1)))
(define-fun finish () Bool (and matched (= event 4) (= phase 0) (distinct owner 1)))
(define-fun next-phase () Int (ite (or cleanup finish) 2 (ite cancel 1 phase)))
(define-fun next-owner () Int (ite acquire 1 (ite (or release (and cleanup (= owner 1))) 0 owner)))
; Inductive safety, peer isolation, stale receipt rejection, monotonic phase.
(push)(assert (not (inv next-phase next-owner)))(check-sat)(pop)
(push)(assert (= owner 2))(assert (distinct next-owner 2))(check-sat)(pop)
(push)(assert (not matched))(assert (or (distinct next-phase phase) (distinct next-owner owner)))(check-sat)(pop)
(push)(assert (< next-phase phase))(check-sat)(pop)
; Cancellation forbids reacquisition and retains lock until explicit cleanup/release.
(push)(assert (= phase 1))(assert acquire)(check-sat)(pop)
(push)(assert cancel)(assert (distinct next-owner owner))(check-sat)(pop)
; Scheduled, matched cleanup always terminates without a task-owned lock.
(push)(assert (= phase 1))(assert (= event 3))(assert matched)
 (assert (or (distinct next-phase 2) (= next-owner 1)))(check-sat)(pop)
; Mutants: terminal before release; clearing peer lock; stale release; reacquisition.
(push)(assert (= phase 1))(assert (= owner 1))(assert (not (inv 2 owner)))(check-sat)(pop)
(push)(assert cleanup)(assert (= owner 2))(assert (distinct 0 owner))(check-sat)(pop)
(push)(assert (= event 1))(assert (= owner 1))(assert (not matched))(assert (distinct 0 owner))(check-sat)(pop)
(push)(assert (= phase 1))(assert (= event 0))(assert matched)(assert (= owner 0))(check-sat)(pop)
; Nonvacuity: cleanup releases a held lock; cleanup preserves peer lock.
(push)(assert cleanup)(assert (= owner 1))(assert (= next-phase 2))(assert (= next-owner 0))(check-sat)(pop)
(push)(assert cleanup)(assert (= owner 2))(assert (= next-phase 2))(assert (= next-owner 2))(check-sat)(pop)
