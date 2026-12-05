; Two charged slots, one tenant, atomic selected-slot transitions.
; Trusted slot selection and physical quiescence; no concurrent implementation proof.
(set-logic QF_LIA)
(define-fun U () Int 18446744073709551615)
(declare-const cap Int)
(declare-const g Int)(declare-const p Int)(declare-const a Int)
(declare-const h Int)(declare-const q Int)(declare-const b Int)
(declare-const ledger Int)
(declare-const event Int)(declare-const ticket Int)(declare-const req Int)
(define-fun slot ((gen Int)(phase Int)(charge Int)) Bool
 (and (<= 0 gen) (<= gen U) (<= 0 phase) (<= phase 4)
      (<= 0 charge) (<= charge U) (= (= phase 0) (= charge 0))
      (=> (= gen 0) (= phase 0))))
(define-fun inv ((gen Int)(phase Int)(charge Int)(othergen Int)(otherphase Int)(othercharge Int)(total Int)) Bool
 (and (<= 0 cap) (<= cap U) (slot gen phase charge) (slot othergen otherphase othercharge)
      (= total (+ charge othercharge)) (<= 0 total) (<= total cap)))
(assert (inv g p a h q b ledger))
; 0 reserve, 1 init, 2 cancel, 3 physical quiescence, 4 refund.
(define-fun matched () Bool (and (> ticket 0) (= ticket g)))
(define-fun reserve () Bool (and (= event 0) (= p 0) (< g U) (> req 0) (<= req (- cap ledger))))
(define-fun init () Bool (and (= event 1) matched (= p 1)))
(define-fun cancel () Bool (and (= event 2) matched (or (= p 1) (= p 2))))
(define-fun quiet () Bool (and (= event 3) matched (or (= p 1) (= p 2) (= p 3))))
(define-fun refund () Bool (and (= event 4) matched (= p 4)))
(define-fun gn () Int (ite reserve (+ g 1) g))
(define-fun pn () Int (ite reserve 1 (ite init 2 (ite cancel 3 (ite quiet 4 (ite refund 0 p))))))
(define-fun an () Int (ite reserve req (ite refund 0 a)))
(define-fun ln () Int (+ ledger (ite reserve req 0) (- (ite refund a 0))))
; Symmetry gives the other selected slot; no claim about non-atomic interleavings.
(push)(assert (not (inv gn pn an h q b ln)))(check-sat)(pop)
; Delayed generation events do not change accounting or incarnation.
(push)(assert (distinct event 0))(assert (not matched))(assert (or (distinct gn g) (distinct pn p) (distinct an a) (distinct ln ledger)))(check-sat)(pop)
; Any accepted reserve increases the exact aggregate, even with a charged sibling.
(push)(assert reserve)(assert (or (distinct ln (+ ledger req)) (<= ln ledger) (> ln cap)))(check-sat)(pop)
; Refund preserves sibling charge and cannot create negative aggregate.
(push)(assert refund)(assert (or (distinct ln b) (< ln 0) (distinct an 0)))(check-sat)(pop)
; No logical cancellation may decrease the ledger.
(push)(assert cancel)(assert (distinct ln ledger))(check-sat)(pop)
; An exhausted empty slot cannot receive a new reservation.
(push)(assert (= g U))(assert reserve)(check-sat)(pop)
; Incorrect missing generation guard admits a stale refund on a charged slot.
(push)(assert (= event 4))(assert (= p 4))(assert (> ticket 0))(assert (< ticket g))(assert (> a 0))(assert (< (- ledger a) ledger))(check-sat)(pop)
; Incorrect reservation using only selected charge can exceed shared cap.
(push)(assert (= event 0))(assert (= p 0))(assert (< g U))(assert (> req 0))(assert (<= req (- cap a)))(assert (> (+ ledger req) cap))(check-sat)(pop)
; Positive: both charged slots, valid refund, sibling remains charged.
(push)(assert refund)(assert (> b 0))(assert (= ln b))(check-sat)(pop)
(exit)
