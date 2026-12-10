; Mathematical integer capacity lemma for arbitrary admitted padding.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const cur Int)
(declare-const pad Int)
(declare-const size Int)
(assert (and (<= 0 cur cap) (<= cap 4294967296) (<= 0 pad) (<= pad (- cap cur)) (< 0 size) (<= size (- cap cur pad))))
(assert (or (> (+ cur pad size) cap) (<= (+ cur pad size) (+ cur pad))))
(check-sat)
