; Two Store slots under one tenant quota. Atomic abstract transitions only.
; Phases 0 empty, 1 reserved, 2 live, 3 cancelling, 4 physically quiescent.
; Exact charge and slot identity assumed trusted; not runtime/engine refinement.
(set-logic QF_LIA)
(define-fun UMAX () Int 18446744073709551615)
(declare-const cap Int)
(declare-const p Int)(declare-const q Int)
(declare-const a Int)(declare-const b Int)
(declare-const req Int)(declare-const event Int)
(define-fun slot ((phase Int)(charge Int)) Bool
 (and (<= 0 phase) (<= phase 4) (<= 0 charge) (<= charge UMAX)
      (= (= phase 0) (= charge 0))))
(define-fun inv ((p0 Int)(a0 Int)(p1 Int)(a1 Int)) Bool
 (and (<= 0 cap) (<= cap UMAX) (slot p0 a0) (slot p1 a1) (<= (+ a0 a1) cap)))
(assert (inv p a q b))
; Symmetry: select slot A, leave B unchanged. 0 reserve, 1 init, 2 cancel,
; 3 attest physical quiescence (including failed initialization cleanup), 4 refund.
(define-fun admit () Bool (and (= event 0) (= p 0) (> req 0) (<= req (- cap a b))))
(define-fun init () Bool (and (= event 1) (= p 1)))
(define-fun cancel () Bool (and (= event 2) (or (= p 1) (= p 2))))
(define-fun quiesce () Bool (and (= event 3) (or (= p 1) (= p 2) (= p 3))))
(define-fun refund () Bool (and (= event 4) (= p 4)))
(define-fun enabled () Bool (or admit init cancel quiesce refund))
(define-fun pn () Int (ite admit 1 (ite init 2 (ite cancel 3 (ite quiesce 4 (ite refund 0 p))))))
(define-fun an () Int (ite admit req (ite refund 0 a)))
; Initial state is valid for every legal cap.
(push)(assert (not (inv 0 0 0 0)))(check-sat)(pop)
; Inductive preservation, including aggregate quota and charge/phase consistency.
(push)(assert (not (inv pn an q b)))(check-sat)(pop)
; Cancellation and init retain the full charge.
(push)(assert (or init cancel))(assert (distinct an a))(check-sat)(pop)
; Charge can decrease only at a physically quiescent slot.
(push)(assert (< an a))(assert (not refund))(check-sat)(pop)
; Refund is exact and idempotent on a repeated event at the now empty slot.
(push)(assert refund)(assert (or (distinct an 0) (distinct pn 0) (and (= event 4) (= pn 4))))(check-sat)(pop)
; A rejected event leaves the selected slot unchanged.
(push)(assert (not enabled))(assert (or (distinct pn p) (distinct an a)))(check-sat)(pop)
; Accounting equation: aggregate changes by admitted charge minus issued refund.
(push)(assert (distinct (+ an b) (+ a b (ite admit req 0) (- (ite refund a 0)))))(check-sat)(pop)
; Mutant: reserve ignoring sibling charge can overcommit.
(push)(assert (= event 0))(assert (= p 0))(assert (> req 0))(assert (<= req (- cap a)))(assert (> (+ req b) cap))(check-sat)(pop)
; Mutant: refund at logical cancellation instead of quiescence.
(push)(assert cancel)(assert (> a 0))(assert (distinct p 4))(check-sat)(pop)
; Positive control: both slots can have valid charged Stores at the same time.
(push)(assert (= p 2))(assert (= q 2))(assert (> a 0))(assert (> b 0))(check-sat)(pop)
