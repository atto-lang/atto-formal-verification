(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
; SQLite BLOB lexical order for exactly eight big-endian bytes.
(define-fun lex () Bool (or
  (bvult ((_ extract 63 56) a) ((_ extract 63 56) b))
  (and (= ((_ extract 63 56) a) ((_ extract 63 56) b)) (bvult ((_ extract 55 48) a) ((_ extract 55 48) b)))
  (and (= ((_ extract 63 48) a) ((_ extract 63 48) b)) (bvult ((_ extract 47 40) a) ((_ extract 47 40) b)))
  (and (= ((_ extract 63 40) a) ((_ extract 63 40) b)) (bvult ((_ extract 39 32) a) ((_ extract 39 32) b)))
  (and (= ((_ extract 63 32) a) ((_ extract 63 32) b)) (bvult ((_ extract 31 24) a) ((_ extract 31 24) b)))
  (and (= ((_ extract 63 24) a) ((_ extract 63 24) b)) (bvult ((_ extract 23 16) a) ((_ extract 23 16) b)))
  (and (= ((_ extract 63 16) a) ((_ extract 63 16) b)) (bvult ((_ extract 15 8) a) ((_ extract 15 8) b)))
  (and (= ((_ extract 63 8) a) ((_ extract 63 8) b)) (bvult ((_ extract 7 0) a) ((_ extract 7 0) b)))))
(push) (assert (not (= lex (bvult a b)))) (check-sat) (pop)
(push) (assert (and (= a b) lex)) (check-sat) (pop)
; Signed ordering is not a valid substitute for unsigned ordering.
(push) (assert (not (= (bvslt a b) lex))) (check-sat) (pop)
; Little-endian byte priority differs from unsigned numeric ordering.
(push) (assert (= a #x00000000000000ff)) (assert (= b #x0000000000000100))
(assert (and lex (bvugt ((_ extract 7 0) a) ((_ extract 7 0) b)))) (check-sat) (pop)
