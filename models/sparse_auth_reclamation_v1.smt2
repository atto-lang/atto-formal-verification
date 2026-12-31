(set-logic QF_LIA)
(declare-const revoked Int)
(declare-const delay Int)
(declare-const lifetime Int)
(declare-const skew Int)
(declare-const issued Int)
(declare-const expires Int)
(declare-const now Int)
(declare-const verified Bool)
(declare-const clockTrusted Bool)
(declare-const issuanceFenced Bool)
(declare-const watermarkCurrent Bool)
(define-fun maxU64 () Int 18446744073709551615)
(define-fun deadline () Int (+ revoked delay lifetime skew))
(define-fun domain () Bool (and (<= 0 revoked maxU64) (<= 0 delay maxU64) (<= 0 lifetime maxU64) (<= 0 skew maxU64) (<= 0 now maxU64) (<= 0 issued) (<= issued (+ revoked delay)) (<= issued expires) (<= expires (+ issued lifetime))))
(define-fun reclaim () Bool (and verified clockTrusted issuanceFenced watermarkCurrent (<= deadline maxU64) (>= now deadline)))
(define-fun live () Bool (< now (+ expires skew)))
; Safe reclaim cannot leave a still-acceptable stale token.
(push) (assert (and domain reclaim live)) (check-sat) (pop)
; Removing issuance delay gives a counterexample.
(push) (assert (and domain verified clockTrusted issuanceFenced watermarkCurrent (<= deadline maxU64) (>= now (+ revoked lifetime skew)) live)) (check-sat) (pop)
; Removing skew gives a counterexample.
(push) (assert (and domain verified clockTrusted issuanceFenced watermarkCurrent (<= deadline maxU64) (>= now (+ revoked delay lifetime)) live)) (check-sat) (pop)
; Overflow and all four provenance failures deny reclamation.
(push) (assert (and domain reclaim (> deadline maxU64))) (check-sat) (pop)
(push) (assert (and domain reclaim (or (not verified) (not clockTrusted) (not issuanceFenced) (not watermarkCurrent)))) (check-sat) (pop)
; Nonvacuous valid reclamation.
(push) (assert (and domain reclaim)) (check-sat) (pop)
