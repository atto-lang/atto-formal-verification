#ifndef ATTO_OWNER_GATE_H
#define ATTO_OWNER_GATE_H
#include <stdbool.h>
#include <stdint.h>
#include <stdatomic.h>
/* Trusted host reference. Gate storage must outlive all concurrent users.
 * No memcpy, reinitialization while in use, or fabrication/copy-use of live
 * authority tokens. Identity is process-local, not a secret or capability MAC. */
enum gate_phase { G_OPEN, G_FENCED, G_RECLAIMING, G_RECLAIMED, G_INITIALIZING };
#define G_MAX ((UINT64_C(1)<<45)-1)
typedef struct { _Atomic uint64_t state; uint64_t domain; } OwnerGate;
typedef struct { uint64_t domain, generation; } OwnerEpoch;
typedef struct { uint64_t domain, generation; unsigned slot; } OwnerLease;
typedef struct { uint64_t domain, generation; enum gate_phase phase; } OwnerClaim;
bool gate_init(OwnerGate *, OwnerClaim *);
bool gate_acquire(OwnerGate *, OwnerEpoch, unsigned, OwnerLease *);
bool gate_release(OwnerGate *, OwnerLease);
bool gate_fence(OwnerGate *, OwnerEpoch);
bool gate_claim_reclaim(OwnerGate *, OwnerEpoch, OwnerClaim *);
bool gate_finish_reclaim(OwnerGate *, OwnerClaim);
bool gate_claim_reopen(OwnerGate *, OwnerEpoch, OwnerClaim *);
bool gate_publish(OwnerGate *, OwnerClaim);
uint64_t gate_state(OwnerGate *);
/* Internal allocator seam: caller owns its counter. Not gate issuance authority. */
bool gate_reserve_domain(_Atomic uint64_t *, uint64_t *);
#endif
