; One selected reservation and unchanged aggregate sibling backing/charge.
; Trusted atomic allocator observations; does not prove a concrete allocator.
(set-logic QF_LIA)
(define-fun U () Int 18446744073709551615)
(declare-const cap Int)
(declare-const charge Int)
(declare-const backing Int)
(declare-const other-charge Int)
(declare-const other-backing Int)
(declare-const phase Int)
(declare-const req Int)
(declare-const op Int)
(declare-const matched Bool)
; Phase 0 empty, 1 reserved, 2 active, 3 cancelling, 4 quiescent.
(define-fun inv ((c Int)(b Int)(p Int)) Bool
 (and (<= 0 cap) (<= cap U) (<= 0 other-backing) (<= other-backing other-charge)
      (<= 0 b) (<= b c) (<= (+ c other-charge) cap)
      (<= 0 p) (<= p 4) (= (= p 0) (= c 0))
      (=> (or (= p 0) (= p 4)) (= b 0))))
(assert (inv charge backing phase))
(define-fun reserve () Bool (and (= op 0) (= phase 0) (> req 0) (<= req (- cap other-charge))))
(define-fun allocate () Bool (and (= op 1) matched (or (= phase 1) (= phase 2)) (> req 0) (<= req (- charge backing))))
(define-fun cancel () Bool (and (= op 2) matched (or (= phase 1) (= phase 2))))
(define-fun drop-bytes () Bool (and (= op 3) matched (or (= phase 1) (= phase 2) (= phase 3)) (> req 0) (<= req backing)))
(define-fun quiet () Bool (and (= op 4) matched (or (= phase 1) (= phase 2) (= phase 3)) (= backing 0)))
(define-fun refund () Bool (and (= op 5) matched (= phase 4)))
(define-fun cn () Int (ite reserve req (ite refund 0 charge)))
(define-fun bn () Int (ite allocate (+ backing req) (ite drop-bytes (- backing req) backing)))
(define-fun pn () Int (ite reserve 1 (ite allocate 2 (ite cancel 3 (ite quiet 4 (ite refund 0 phase))))))
; Inductive coverage of real backing by reservation accounting.
(push)(assert (not (inv cn bn pn)))(check-sat)(pop)
(push)(assert (> (+ bn other-backing) (+ cn other-charge)))(check-sat)(pop)
; Refund cannot reduce accounting with nonzero physical backing.
(push)(assert refund)(assert (distinct backing 0))(check-sat)(pop)
; Cancellation never changes charge or backing, and cancels new allocation authority.
(push)(assert cancel)(assert (or (distinct cn charge) (distinct bn backing) (distinct pn 3)))(check-sat)(pop)
(push)(assert (or (= phase 3) (= phase 4)))(assert allocate)(check-sat)(pop)
; Partial physical drop never automatically refunds the reservation.
(push)(assert drop-bytes)(assert (distinct cn charge))(check-sat)(pop)
; Invalid or stale receipt cannot change anything except trusted new admission.
(push)(assert (distinct op 0))(assert (not matched))(assert (or (distinct cn charge) (distinct bn backing) (distinct pn phase)))(check-sat)(pop)
; Mutant: refund while physical bytes remain, sibling fully charged.
(push)(assert (> backing 0))(assert (= other-backing other-charge))(assert (> (+ backing other-backing) other-charge))(check-sat)(pop)
; Mutant: uncharged allocation exceeds reserved bytes.
(push)(assert (= backing charge))(assert (> req 0))(assert (> (+ backing req) charge))(check-sat)(pop)
; Mutant: allow fresh allocation after quiescence, breaking zero-backing fence.
(push)(assert (= phase 4))(assert (> charge 0))(assert (> req 0))(assert (<= req charge))(assert (not (inv charge req phase)))(check-sat)(pop)
; Nonvacuity: valid quiescent refund while sibling remains physically live.
(push)(assert refund)(assert (> other-backing 0))(assert (= cn 0))(check-sat)(pop)
(exit)
