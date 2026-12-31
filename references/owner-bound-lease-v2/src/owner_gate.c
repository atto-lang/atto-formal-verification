#include "owner_gate.h"
static _Atomic uint64_t next_domain = 1;
#define ACTIVE UINT64_C(255)
#define PHASE (UINT64_C(7)<<16)
static uint64_t pack(uint64_t gen, enum gate_phase p) { return (gen<<19)|((uint64_t)p<<16); }
static uint64_t gen_of(uint64_t s) { return s>>19; }
static enum gate_phase phase_of(uint64_t s) { return (enum gate_phase)((s>>16)&7); }
uint64_t gate_state(OwnerGate *g) { return atomic_load_explicit(&g->state,memory_order_acquire); }
static bool cas(OwnerGate *g,uint64_t *s,uint64_t n) { return atomic_compare_exchange_weak_explicit(&g->state,s,n,memory_order_acq_rel,memory_order_acquire); }
bool gate_reserve_domain(_Atomic uint64_t *counter,uint64_t *out) {
    if (!out) return false;
    uint64_t n=atomic_load_explicit(counter,memory_order_relaxed);
    do { if (!n || n==UINT64_MAX) return false; }
    while (!atomic_compare_exchange_weak_explicit(counter,&n,n+1,memory_order_relaxed,memory_order_relaxed));
    *out=n; return true;
}
bool gate_init(OwnerGate *g,OwnerClaim *out) {
    uint64_t domain;
    if (!out || !gate_reserve_domain(&next_domain,&domain)) return false;
    g->domain=domain;
    atomic_init(&g->state,pack(1,G_INITIALIZING));
    *out=(OwnerClaim){domain,1,G_INITIALIZING}; return true;
}
bool gate_acquire(OwnerGate *g,OwnerEpoch e,unsigned slot,OwnerLease *out) {
    uint64_t gen=e.generation;
    if (e.domain!=g->domain) return false;
    if (!out || !gen || gen>G_MAX || slot>=8) return false;
    uint64_t s=gate_state(g),b=UINT64_C(1)<<slot;
    do { if (gen_of(s)!=gen || phase_of(s)!=G_OPEN || (s&(b<<8))) return false; }
    while (!cas(g,&s,s|b|(b<<8)));
    *out=(OwnerLease){g->domain,gen,slot}; return true;
}
bool gate_release(OwnerGate *g,OwnerLease l) {
    if (l.domain!=g->domain || !l.generation || l.generation>G_MAX || l.slot>=8) return false;
    uint64_t s=gate_state(g),b=UINT64_C(1)<<l.slot;
    do { if (gen_of(s)!=l.generation || (phase_of(s)!=G_OPEN && phase_of(s)!=G_FENCED) || !(s&b)) return false; }
    while (!cas(g,&s,s&~b)); return true;
}
static bool change(OwnerGate *g,uint64_t gen,enum gate_phase from,enum gate_phase to,bool empty) {
    if (!gen || gen>G_MAX) return false;
    uint64_t s=gate_state(g);
    do { if (gen_of(s)!=gen || phase_of(s)!=from || (empty&&(s&ACTIVE))) return false; }
    while (!cas(g,&s,(s&~PHASE)|((uint64_t)to<<16))); return true;
}
bool gate_fence(OwnerGate *g,OwnerEpoch e) { return e.domain==g->domain && change(g,e.generation,G_OPEN,G_FENCED,false); }
bool gate_claim_reclaim(OwnerGate *g,OwnerEpoch e,OwnerClaim *out) {
    uint64_t gen=e.generation;
    if (e.domain!=g->domain) return false;
    if (!out || !change(g,gen,G_FENCED,G_RECLAIMING,true)) return false;
    *out=(OwnerClaim){g->domain,gen,G_RECLAIMING}; return true;
}
bool gate_finish_reclaim(OwnerGate *g,OwnerClaim c) {
    return c.domain==g->domain && c.phase==G_RECLAIMING && change(g,c.generation,G_RECLAIMING,G_RECLAIMED,true);
}
bool gate_claim_reopen(OwnerGate *g,OwnerEpoch e,OwnerClaim *out) {
    uint64_t gen=e.generation;
    if (e.domain!=g->domain) return false;
    if (!out || !gen || gen>=G_MAX) return false;
    uint64_t s=gate_state(g);
    do { if (gen_of(s)!=gen || phase_of(s)!=G_RECLAIMED || (s&ACTIVE)) return false; }
    while (!cas(g,&s,pack(gen+1,G_INITIALIZING)));
    *out=(OwnerClaim){g->domain,gen+1,G_INITIALIZING}; return true;
}
bool gate_publish(OwnerGate *g,OwnerClaim c) {
    return c.domain==g->domain && c.phase==G_INITIALIZING && change(g,c.generation,G_INITIALIZING,G_OPEN,true);
}
