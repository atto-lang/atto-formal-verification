; Two pin slots, one current actor incarnation. Atomic ledger transitions.
; Actor identity and receipt authenticity are trusted. Carrier migration does
; not alter receipt identity. Slot serials are consumed on release, not mint.
(set-logic QF_BV)
(define-fun Z () (_ BitVec 64) (_ bv0 64))
(define-fun O () (_ BitVec 64) (_ bv1 64))
(define-fun U () (_ BitVec 64) #xffffffffffffffff)
(declare-const actor (_ BitVec 64))
(declare-const g (_ BitVec 64))
(declare-const h (_ BitVec 64))
(declare-const a Bool)
(declare-const b Bool)
(declare-const debt (_ BitVec 64))
(declare-const cancelled Bool)
(declare-const carrier_quiet Bool)
(declare-const backing Bool)
(declare-const receipt_actor (_ BitVec 64))
(declare-const receipt_serial (_ BitVec 64))
(declare-const receipt_slot Bool)
(declare-const op (_ BitVec 2))
(define-fun count ((x Bool)(y Bool)) (_ BitVec 64) (bvadd (ite x O Z) (ite y O Z)))
(define-fun inv ((ga (_ BitVec 64))(gb (_ BitVec 64))(pa Bool)(pb Bool)(n (_ BitVec 64))(mem Bool)) Bool
 (and (distinct actor Z) (distinct ga Z) (distinct gb Z)
      (=> (= ga U) (not pa)) (=> (= gb U) (not pb))
      (= n (count pa pb)) (=> (distinct n Z) mem)))
(assert (inv g h a b debt backing))
; op 0 pins selected slot A; op 1 releases A; op 2 drops backing.
(define-fun pin () Bool (and (= op #b00) (not cancelled) (not carrier_quiet) backing (not a) (distinct g U)))
(define-fun release () Bool (and (= op #b01) a (= receipt_actor actor) (not receipt_slot) (= receipt_serial g)))
(define-fun drop () Bool (and (= op #b10) cancelled carrier_quiet (= debt Z)))
(define-fun gn () (_ BitVec 64) (ite release (bvadd g O) g))
(define-fun an () Bool (ite pin true (ite release false a)))
(define-fun dn () (_ BitVec 64) (ite pin (bvadd debt O) (ite release (bvsub debt O) debt)))
(define-fun mn () Bool (and backing (not drop)))
; 1. Induction (symmetry covers selected B).
(push 1)(assert (not (inv gn h an b dn mn)))(check-sat)(pop 1)
; 2. A release cannot affect another pin or underflow debt.
(push 1)(assert release)(assert (or (= debt Z) (not (bvult dn debt)) (distinct dn (count false b))))(check-sat)(pop 1)
; 3. Wrong actor, slot or serial cannot release.
(push 1)(assert (= op #b01))(assert (or (distinct receipt_actor actor) receipt_slot (distinct receipt_serial g)))(assert (or (distinct gn g) (distinct an a) (distinct dn debt)))(check-sat)(pop 1)
; 4. Replay cannot release an inactive slot; nor after remint at the next serial.
(push 1)(assert release)(assert (and an (= receipt_serial gn)))(check-sat)(pop 1)
(push 1)(assert release)(assert (distinct gn U))(assert (= receipt_serial gn))(check-sat)(pop 1)
; 6. Last usable serial releases without wrapping; retired slot cannot pin.
(push 1)(assert release)(assert (= g (bvsub U O)))(assert (or (distinct gn U) an))(check-sat)(pop 1)
(push 1)(assert (= g U))(assert pin)(check-sat)(pop 1)
; 8. Cancellation closes admission but cannot block a matching pin release.
(push 1)(assert cancelled)(assert pin)(check-sat)(pop 1)
(push 1)(assert cancelled)(assert (= op #b01))(assert a)(assert (= receipt_actor actor))(assert (not receipt_slot))(assert (= receipt_serial g))(assert (not release))(check-sat)(pop 1)
; 10. Physical drop cannot precede zero debt and carrier quiescence.
(push 1)(assert drop)(assert (or a b (not carrier_quiet)))(check-sat)(pop 1)
; Controls: wrong-slot receipt, stale serial after reuse, and premature drop.
(push 1)(assert (= op #b01))(assert a)(assert (= receipt_actor actor))(assert receipt_slot)(assert (= receipt_serial g))(assert (not release))(check-sat)(pop 1)
(push 1)(assert (= op #b01))(assert a)(assert (= receipt_actor actor))(assert (not receipt_slot))(assert (bvugt g O))(assert (= receipt_serial (bvsub g O)))(assert (not release))(check-sat)(pop 1)
(push 1)(assert cancelled)(assert carrier_quiet)(assert a)(assert (not (inv g h a b debt false)))(check-sat)(pop 1)
; Nonvacuity: matching final pin release after cancellation, carrier quiet.
(push 1)(assert release)(assert cancelled)(assert carrier_quiet)(assert (= g (bvsub U O)))(assert (not b))(assert (= dn Z))(check-sat)(pop 1)
(exit)
