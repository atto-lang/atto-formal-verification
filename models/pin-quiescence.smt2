; One actor incarnation with outstanding pin debt and charged backing.
; Atomic trusted transitions; physical drop and pin release are observed, not proved.
(set-logic QF_LIA)
(define-fun U () Int 18446744073709551615)
(declare-const phase Int)
(declare-const pins Int)
(declare-const charge Int)
(declare-const backing Int)
(declare-const op Int)
(declare-const matched Bool)
(define-fun inv ((p Int)(n Int)(c Int)(b Int)) Bool
 (and (<= 0 p) (<= p 4) (<= 0 n) (<= n U)
      (<= 0 b) (<= b c) (<= c U)
      (= (= p 0) (= c 0))
      (=> (or (= p 0) (= p 4)) (and (= n 0) (= b 0)))
      (=> (> n 0) (> b 0))))
(assert (inv phase pins charge backing))
; 1 live, 2 cancelling, 3 dropped, 4 quiescent, 0 empty.
; No new pins once cancelling; last pin can release without new admission.
(define-fun pin () Bool (and (= op 0) matched (= phase 1) (> backing 0) (< pins U)))
(define-fun unpin () Bool (and (= op 1) matched (or (= phase 1) (= phase 2)) (> pins 0)))
(define-fun cancel () Bool (and (= op 2) matched (= phase 1)))
(define-fun drop () Bool (and (= op 3) matched (= phase 2) (= pins 0)))
(define-fun quiet () Bool (and (= op 4) matched (= phase 3) (= pins 0) (= backing 0)))
(define-fun refund () Bool (and (= op 5) matched (= phase 4)))
(define-fun pn () Int (ite cancel 2 (ite drop 3 (ite quiet 4 (ite refund 0 phase)))))
(define-fun nn () Int (+ pins (ite pin 1 0) (- (ite unpin 1 0))))
(define-fun cn () Int (ite refund 0 charge))
(define-fun bn () Int (ite drop 0 backing))
; Inductive safety across all selected operations.
(push)(assert (not (inv pn nn cn bn)))(check-sat)(pop)
; A live pin forbids physical drop and refund.
(push)(assert (> pins 0))(assert (or drop refund))(check-sat)(pop)
; Cancellation never adds a pin or reduces backing/charge.
(push)(assert cancel)(assert (or (distinct nn pins) (distinct bn backing) (distinct cn charge)))(check-sat)(pop)
(push)(assert (>= phase 2))(assert pin)(check-sat)(pop)
; A stale or wrong-owner event is a no-op.
(push)(assert (not matched))(assert (or (distinct pn phase) (distinct nn pins) (distinct cn charge) (distinct bn backing)))(check-sat)(pop)
; Exhausted pin counter does not prevent release while cancelling.
(push)(assert (= op 1))(assert matched)(assert (= phase 2))(assert (= pins U))(assert (or (not unpin) (distinct nn (- U 1))))(check-sat)(pop)
; Refund has zero pins and backing and releases the full charge.
(push)(assert refund)(assert (or (distinct pins 0) (distinct backing 0) (distinct cn 0)))(check-sat)(pop)
; Mutant: drop while a pin remains violates coverage.
(push)(assert (= phase 2))(assert (> pins 0))(assert (not (inv 3 pins charge 0)))(check-sat)(pop)
; Mutant: new pin after cancellation keeps debt from draining.
(push)(assert (= phase 2))(assert (> backing 0))(assert (< pins U))(assert (> (+ pins 1) pins))(check-sat)(pop)
; Positive control: final unpin during cancellation is possible.
(push)(assert unpin)(assert (= phase 2))(assert (= pins 1))(assert (= nn 0))(check-sat)(pop)
(exit)
