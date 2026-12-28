; MODEL_ONLY: compositional machine-width subtraction and allocation end bounds.
; The integer-lift lemma is not used by these bitvector obligations.
(set-logic QF_BV)
(set-option :timeout 10000)
(declare-const cap (_ BitVec 64))
(declare-const cur (_ BitVec 64))
(declare-const pad (_ BitVec 64))
(declare-const size (_ BitVec 64))
(define-fun wide ((x (_ BitVec 64))) (_ BitVec 66) ((_ zero_extend 2) x))
(define-fun rem () (_ BitVec 64) (bvsub cap cur))
(define-fun avail () (_ BitVec 64) (bvsub rem pad))
(define-fun initial () Bool (bvule cur cap))
(define-fun padding () Bool (bvule pad rem))
(define-fun payload () Bool (and (distinct size (_ bv0 64)) (bvule size avail)))
(define-fun rem-exact () Bool (= (wide rem) (bvsub (wide cap) (wide cur))))
(define-fun avail-exact () Bool (= (wide avail) (bvsub (wide rem) (wide pad))))
; A and B establish the bridge from guarded narrow to exact widened subtraction.
(push)(assert initial)(assert (not rem-exact))(check-sat)(pop)
(push)(assert padding)(assert (not avail-exact))(check-sat)(pop)
; C: exact remaining+cursor decomposition, no widening overflow.
(push)(assert initial)(assert rem-exact)(assert (distinct (bvadd (wide cur) (wide rem)) (wide cap)))(check-sat)(pop)
; D: exact padding+available decomposition.
(push)(assert padding)(assert avail-exact)(assert (distinct (bvadd (wide pad) (wide avail)) (wide rem)))(check-sat)(pop)
; E: separate equational conservation and unsigned monotonicity obligations.
(push)(assert (= (bvadd (wide cur) (wide rem)) (wide cap)))(assert (= (bvadd (wide pad) (wide avail)) (wide rem)))
(assert (distinct (bvadd (wide cur) (wide pad) (wide avail)) (wide cap)))(check-sat)(pop)
(push)(assert payload)(assert (bvugt (bvadd (wide cur) (wide pad) (wide size)) (bvadd (wide cur) (wide pad) (wide avail))))(check-sat)(pop)
; F: admitted nonzero payload strictly extends the start in the widened domain.
(push)(assert payload)(assert (bvule (bvadd (wide cur) (wide pad) (wide size)) (bvadd (wide cur) (wide pad))))(check-sat)(pop)
; Witness: exact fill, including full u64 capacity.
(push)(assert (= cap #xffffffffffffffff))(assert (= cur (_ bv1 64)))(assert (= pad (_ bv1 64)))(assert initial)(assert padding)(assert payload)(assert (= size avail))(check-sat)(pop)
; Negative control: omitting initial cursor guard permits an invalid wrapped remaining budget.
(push)(assert (= cap (_ bv0 64)))(assert (= cur (_ bv1 64)))(assert (= pad (_ bv0 64)))(assert (= size (_ bv1 64)))(assert padding)(assert payload)(assert (not initial))(check-sat)(pop)
