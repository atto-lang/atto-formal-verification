; Atomic reservation/refund ledger identity: two intervening successful updates.
; Trusted exact refund, single ledger, no weak-memory or CAS implementation proof.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const req (_ BitVec 64))
(declare-const version (_ BitVec 64))
(define-fun zero () (_ BitVec 64) (_ bv0 64))
(define-fun one () (_ BitVec 64) (_ bv1 64))
(define-fun maxword () (_ BitVec 64) #xffffffffffffffff)
(define-fun admit () Bool (and (bvule used cap) (distinct req zero) (bvule req (bvsub cap used)) (distinct version maxword)))
(define-fun charged () (_ BitVec 64) (ite admit (bvadd used req) used))
(define-fun v1 () (_ BitVec 64) (ite admit (bvadd version one) version))
; Refund is allowed only after exact matched quiescence and version admission.
; At exhaustion the ledger does NOT mutate; recovery policy is outside this model.
(define-fun refund () Bool (and admit (distinct v1 maxword) (bvule req charged)))
(define-fun final-used () (_ BitVec 64) (ite refund (bvsub charged req) charged))
(define-fun v2 () (_ BitVec 64) (ite refund (bvadd v1 one) v1))
; A full reserve/refund returns the amount, but not the identity.
(push 1)(assert refund)(assert (distinct final-used used))(check-sat)(pop 1)
(push 1)(assert refund)(assert (not (bvugt v2 version)))(check-sat)(pop 1)
(push 1)(assert refund)(assert (= v2 version))(check-sat)(pop 1)
; A stale compare on (version, used) cannot succeed despite equal amount.
(push 1)(assert refund)(assert (and (= final-used used) (= v2 version)))(check-sat)(pop 1)
; No update after version exhaustion, even with matched charge.
(push 1)(assert (= v1 maxword))(assert refund)(check-sat)(pop 1)
; Failed reserve is an identity-preserving no-op.
(push 1)(assert (not admit))(assert (or (distinct charged used) (distinct v1 version)))(check-sat)(pop 1)
; Mutant: compare only balance, accepts stale snapshot after successful ABA cycle.
(push 1)(assert refund)(assert (= final-used used))(assert (distinct v2 version))(check-sat)(pop 1)
; Mutant: successful refund at exhausted version wraps identity to zero.
(push 1)(assert admit)(assert (= v1 maxword))(assert (= (bvadd v1 one) zero))(check-sat)(pop 1)
; Nonvacuity at exact maximum quota: full roundtrip is possible.
(push 1)(assert refund)(assert (= cap maxword))(assert (= charged cap))(check-sat)(pop 1)
(exit)
