; Two tenants, two slots each. Serialized Store removal and accounting.
; Trusted exact handle and observed Store destruction, not allocator internals.
(set-logic QF_LIA)
(define-fun U () Int 18446744073709551615)
(declare-const capA Int)
(declare-const capB Int)
(declare-const a Int)
(declare-const peer Int)
(declare-const other Int)
(declare-const other2 Int)
(declare-const gen Int)
(declare-const next Int)
(declare-const ticket Int)
(declare-const owner Bool)
(declare-const dropped Bool)
(declare-const terminal Bool)
(declare-const op Int)
(declare-const req Int)
(define-fun inv ((x Int)(g Int)(n Int)) Bool
 (and (<= 0 capA) (<= capA U) (<= 0 capB) (<= capB U)
      (<= 0 x) (<= 0 peer) (<= (+ x peer) capA)
      (<= 0 other) (<= 0 other2) (<= (+ other other2) capB)
      (<= 0 g) (<= g n) (<= n U) (=> (> x 0) (> g 0))))
(assert (inv a gen next))
; op 0 terminal trap, 1 explicit close, 2 admission.
(define-fun reclaim () Bool (and (or (and (= op 0) terminal) (= op 1)) owner (= ticket gen) (> a 0) dropped))
(define-fun admit () Bool (and (= op 2) (= a 0) (< next U) (> req 0) (<= req (- capA peer))))
(define-fun an () Int (ite reclaim 0 (ite admit req a)))
(define-fun nn () Int (ite admit (+ next 1) next))
(define-fun gn () Int (ite admit nn gen))
(define-fun usedA () Int (+ a peer))
(define-fun usedAn () Int (+ an peer))
(define-fun usedB () Int (+ other other2))
; All selected-slot transitions preserve both tenants' capacity and identities.
(push)(assert (not (inv an gn nn)))(check-sat)(pop)
; Terminal trap returns precisely one charge, preserving the peer charge.
(push)(assert reclaim)(assert (= op 0))(assert (distinct usedAn (- usedA a)))(check-sat)(pop)
; Nonterminal error never reaps a live slot.
(push)(assert (= op 0))(assert (not terminal))(assert (distinct an a))(check-sat)(pop)
; No refund before physical drop observation.
(push)(assert (or (= op 0) (= op 1)))(assert (not dropped))(assert (distinct an a))(check-sat)(pop)
; Wrong owner or stale ticket cannot debit A.
(push)(assert (or (= op 0) (= op 1)))(assert (or (not owner) (distinct ticket gen)))(assert (distinct an a))(check-sat)(pop)
; After a terminal refund a duplicate close has no live charge to debit.
(push)(assert reclaim)(assert (> an 0))(check-sat)(pop)
; A new admission never reuses the stale identity or wraps, even after trap.
(push)(assert admit)(assert (or (<= gn gen) (<= nn next) (> nn U)))(check-sat)(pop)
; Last identity still permits dropping and refunding a live Store.
(push)(assert (= next U))(assert (= op 0))(assert terminal)(assert owner)(assert (= ticket gen))(assert (> a 0))(assert dropped)(assert (not reclaim))(check-sat)(pop)
; Mutant: refunding the complete tenant rather than one slot loses a live peer.
(push)(assert reclaim)(assert (> peer 0))(assert (distinct 0 usedAn))(check-sat)(pop)
; Mutant: classifying a nonterminal error as a terminal trap would debit live capacity.
(push)(assert (= op 0))(assert (not terminal))(assert owner)(assert (= ticket gen))(assert (> a 0))(assert dropped)(assert (not reclaim))(check-sat)(pop)
; Positive control: full tenant, live peer and live other tenant, exact trap refund.
(push)(assert reclaim)(assert (= op 0))(assert (= usedA capA))(assert (> peer 0))(assert (> usedB 0))(assert (= usedAn peer))(check-sat)(pop)
(exit)
