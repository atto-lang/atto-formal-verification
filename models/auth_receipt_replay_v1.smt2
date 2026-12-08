(set-logic QF_LIA)
(declare-const expiry Int)
(declare-const acceptedAt Int)
(declare-const purgeAt Int)
(declare-const replayAt Int)
(declare-const trusted Bool)
(declare-const durableHighWater Bool)
(declare-const sameReceipt Bool)
(assert (and (<= 0 acceptedAt) (< acceptedAt expiry) (<= expiry 18446744073709551615)))
(define-fun purge () Bool (and trusted durableHighWater (>= purgeAt expiry)))
(define-fun replayEligible () Bool (and sameReceipt (< replayAt expiry)))
; A durable time high-water mark prevents replay of an expired consumed receipt.
(push) (assert (and purge (>= replayAt purgeAt) replayEligible)) (check-sat) (pop)
; Removing monotonic recovery allows old time to make the receipt eligible.
(push) (assert (and purge replayEligible (< replayAt purgeAt))) (check-sat) (pop)
; Early receipt deletion is unsafe even with monotonic time.
(push) (assert (and trusted durableHighWater (>= purgeAt acceptedAt) (>= replayAt purgeAt) replayEligible)) (check-sat) (pop)
; Untrusted or non-durable time cannot authorize purge.
(push) (assert (and purge (or (not trusted) (not durableHighWater)))) (check-sat) (pop)
; Legitimate purge is reachable.
(push) (assert purge) (check-sat) (pop)
