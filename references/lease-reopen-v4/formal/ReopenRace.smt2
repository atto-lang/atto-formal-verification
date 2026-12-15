; MODEL_ONLY: serialized publication after independent allocation; arbitrary u64 generation.
(set-logic QF_BV)
(define-fun max () (_ BitVec 64) #xffffffffffffffff)
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(declare-const g (_ BitVec 64))
(declare-const d (_ BitVec 64))
(declare-const p (_ BitVec 2)) ; 0 open, 1 fenced, 2 reclaimed
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const ad (_ BitVec 64))
(declare-const bd (_ BitVec 64))
(declare-const allocated-a Bool)
(declare-const allocated-b Bool)
(assert (and (distinct g zero) (distinct d zero) (bvule p #b10)))
(define-fun eligible ((gen (_ BitVec 64)) (phase (_ BitVec 2)) (req (_ BitVec 64)) (owner (_ BitVec 64))) Bool
 (and (= gen req) (= d owner) (= phase #b10) (distinct gen max)))
(define-fun win-a () Bool (and allocated-a (eligible g p a ad)))
(define-fun g1 () (_ BitVec 64) (ite win-a (bvadd g one) g))
(define-fun p1 () (_ BitVec 2) (ite win-a #b00 p))
(define-fun win-b () Bool (and allocated-b (eligible g1 p1 b bd)))
(define-fun g2 () (_ BitVec 64) (ite win-b (bvadd g1 one) g1))
(define-fun p2 () (_ BitVec 2) (ite win-b #b00 p1))
; two attempts cannot both publish; failure preserves state; no wrap;
; stale/foreign/failed preparation cannot publish; no publication outside reclaimed phase.
(push)(assert (and win-a win-b))(check-sat)(pop)
(push)(assert (and (not win-a) (or (distinct g1 g) (distinct p1 p))))(check-sat)(pop)
(push)(assert (and (not win-b) (or (distinct g2 g1) (distinct p2 p1))))(check-sat)(pop)
(push)(assert (or (bvult g2 g) (= g2 zero)))(check-sat)(pop)
(push)(assert (and win-a (or (distinct a g) (distinct ad d))))(check-sat)(pop)
(push)(assert (and win-b (or (distinct b g1) (distinct bd d))))(check-sat)(pop)
(push)(assert (or (and win-a (not allocated-a)) (and win-b (not allocated-b))))(check-sat)(pop)
(push)(assert (or (and win-a (distinct p #b10)) (and win-b (distinct p1 #b10))))(check-sat)(pop)
(push)(assert (= g max))(assert (or win-a win-b))(check-sat)(pop)
; Even after a subsequent full lifecycle returns to reclaimed, stale old epoch denied.
(push)(assert win-a)(assert (eligible g1 #b10 a ad))(check-sat)(pop)
; mutation witnesses: no revalidation, no allocation success guard, no exhaustion guard.
(push)(assert (and win-a allocated-b (eligible g p b bd) (not win-b)))(check-sat)(pop)
(push)(assert (and (not allocated-a) (eligible g p a ad) (not win-a)))(check-sat)(pop)
(push)(assert (and (= g max) (= p #b10) (= a g) (= ad d) allocated-a (not win-a)))(check-sat)(pop)
; positive controls: either contender can win, last valid generation transition.
(push)(assert win-a)(check-sat)(pop)
(push)(assert (and (not win-a) win-b))(check-sat)(pop)
(push)(assert (and win-a (= g1 max)))(check-sat)(pop)
