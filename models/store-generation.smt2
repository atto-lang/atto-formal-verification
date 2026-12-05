; Abstract single-slot incarnation fence; generation and caller context are trusted.
; Compose with two-store-quota.smt2 at the atomic selected-slot transition.
; 0 empty, 1 reserved, 2 live, 3 cancelling, 4 physically quiescent.
(set-logic QF_LIA)
(define-fun maxgen () Int 18446744073709551615)
(declare-const g Int)
(declare-const p Int)
(declare-const charge Int)
(declare-const ticket Int)
(declare-const req Int)
(declare-const event Int)
(define-fun inv ((gen Int)(phase Int)(bytes Int)) Bool
 (and (<= 0 gen) (<= gen maxgen) (<= 0 phase) (<= phase 4)
      (<= 0 bytes) (<= bytes maxgen) (= (= phase 0) (= bytes 0))
      (=> (= gen 0) (= phase 0))))
(assert (inv g p charge))
; Reserve is an independent trusted admission operation, not a guest event.
(define-fun reserve () Bool (and (= event 0) (= p 0) (< g maxgen) (> req 0) (<= req maxgen)))
(define-fun matches () Bool (and (> ticket 0) (= ticket g)))
(define-fun init () Bool (and (= event 1) matches (= p 1)))
(define-fun cancel () Bool (and (= event 2) matches (or (= p 1) (= p 2))))
(define-fun quiesce () Bool (and (= event 3) matches (or (= p 1) (= p 2) (= p 3))))
(define-fun refund () Bool (and (= event 4) matches (= p 4)))
(define-fun gn () Int (ite reserve (+ g 1) g))
(define-fun pn () Int (ite reserve 1 (ite init 2 (ite cancel 3 (ite quiesce 4 (ite refund 0 p))))))
(define-fun cn () Int (ite reserve req (ite refund 0 charge)))
; Invariant preserved at every atomic transition.
(push)(assert (not (inv gn pn cn)))(check-sat)(pop)
; Delayed, foreign-generation or zero-ticket events cannot modify the slot.
(push)(assert (distinct event 0))(assert (not matches))(assert (or (distinct gn g) (distinct pn p) (distinct cn charge)))(check-sat)(pop)
; Generation exhaustion permanently blocks reuse, even when empty.
(push)(assert (= g maxgen))(assert reserve)(check-sat)(pop)
; Every admitted incarnation increments identity exactly once and excludes every old ticket.
(push)(assert reserve)(assert (<= ticket g))(assert (= ticket gn))(check-sat)(pop)
; Every refund is charged to the current quiescent incarnation only.
(push)(assert (< cn charge))(assert (not (and matches (= p 4) (= event 4))))(check-sat)(pop)
; A repeat refund to the same incarnation at its new empty state cannot debit again.
(push)(assert refund)(assert (and (= event 4) (= ticket gn) (= pn 4)))(check-sat)(pop)
; Mutant: matching only slot/phase permits an older event to refund a newer charge.
(push)(assert (= event 4))(assert (= p 4))(assert (> ticket 0))(assert (< ticket g))(assert (> charge 0))(check-sat)(pop)
; Mutant: a wrapping generation counter reuses zero at exhaustion.
(push)(assert (= p 0))(assert (= g maxgen))(assert (= event 0))(assert (= (mod (+ g 1) (+ maxgen 1)) 0))(check-sat)(pop)
; Nonvacuity: a current quiescent incarnation can actually refund its charge.
(push)(assert refund)(assert (> charge 0))(assert (= cn 0))(check-sat)(pop)
(exit)
