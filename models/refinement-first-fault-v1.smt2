; MODEL_ONLY: proposed ordered refinement diagnostics, not normative language semantics.
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(declare-const a (_ BitVec 32))
(declare-const b (_ BitVec 32))
(declare-const c (_ BitVec 32))
(declare-const d (_ BitVec 32))
(define-fun n () (_ BitVec 32) ((_ extract 31 0) x))
(define-fun fit () Bool (= x ((_ sign_extend 32) n)))
(define-fun av () Bool (bvsle a b))
(define-fun bv () Bool (bvsle c d))
(define-fun am () Bool (and (bvsle a n) (bvsle n b)))
(define-fun bm () Bool (and (bvsle c n) (bvsle n d)))
(define-fun aw () Bool (and (bvsle ((_ sign_extend 32) a) x) (bvsle x ((_ sign_extend 32) b))))
(define-fun bw () Bool (and (bvsle ((_ sign_extend 32) c) x) (bvsle x ((_ sign_extend 32) d))))
; 0 success, 1 malformed A, 2 narrowing overflow, 3 outside A,
; 4 malformed B, 5 outside B. A's errors precede B's errors.
(define-fun spec () (_ BitVec 3)
  (ite (not av) #b001 (ite (not fit) #b010 (ite (not am) #b011
    (ite (not bv) #b100 (ite (not bm) #b101 #b000))))))
(define-fun impl () (_ BitVec 3)
  (ite (not av) #b001 (ite (not fit) #b010 (ite (not aw) #b011
    (ite (not bv) #b100 (ite (not bw) #b101 #b000))))))
; Equivalence of independently expressed narrow and wide comparisons.
(push)
(assert (distinct spec impl))
(check-sat)
(pop)
; A's rejection takes precedence over malformed B.
(push)
(assert (and av fit (not am) (not bv) (distinct impl #b011)))
(check-sat)
(pop)
; A valid admission and B malformed yields precisely B's malformed error.
(push)
(assert (and av fit am (not bv) (distinct impl #b100)))
(check-sat)
(pop)
; Mutant: hoist B's malformed check ahead of A's checks.
(push)
(assert (distinct spec (ite (not bv) #b100 impl)))
(check-sat)
(pop)
; Mutant: skip signed narrowing overflow test.
(push)
(assert (distinct spec (ite (not av) #b001 (ite (not am) #b011 (ite (not bv) #b100 (ite (not bm) #b101 #b000))))))
(check-sat)
(pop)
; Positive control: A rejects while B is malformed.
(push)
(assert (and av fit (not am) (not bv) (= spec #b011)))
(check-sat)
(pop)
; Positive control: overlapping negative intervals admit the input.
(push)
(assert (and (= x #xffffffffffffffff) (= a #xfffffffe) (= b #xffffffff) (= c #xffffffff) (= d #x00000001) (= spec #b000)))
(check-sat)
(pop)
