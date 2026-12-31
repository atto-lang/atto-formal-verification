#include "../src/owner_gate.h"
#include <stdio.h>
#include <stdlib.h>
#include <pthread.h>
#include <sched.h>
#define CHECK(x) do { if (!(x)) { fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x); abort(); } } while(0)
#define N 8
#define ROUNDS 256
typedef struct { OwnerGate *gate; OwnerGate *foreign; unsigned slot; uint64_t gen; int *payload; _Atomic unsigned *ready,*drain; } Worker;
static void *worker(void *arg) {
    Worker *w=arg; OwnerLease l;
    CHECK(gate_acquire(w->gate,(OwnerEpoch){w->gate->domain,w->gen},w->slot,&l));
    CHECK(!gate_release(w->foreign,l));
    CHECK(w->payload[w->slot]==42);
    w->payload[w->slot]=(int)w->slot+100;
    atomic_fetch_add_explicit(w->ready,1,memory_order_release);
    while (!atomic_load_explicit(w->drain,memory_order_acquire)) sched_yield();
    CHECK(gate_release(w->gate,l)); CHECK(!gate_release(w->gate,l));
    return NULL;
}
static void domain_boundary(void) {
    _Atomic uint64_t n=UINT64_MAX-1; uint64_t x=0;
    CHECK(gate_reserve_domain(&n,&x)); CHECK(x==UINT64_MAX-1);
    for (unsigned i=0;i<100;i++){x=42; CHECK(!gate_reserve_domain(&n,&x)); CHECK(x==42 && atomic_load(&n)==UINT64_MAX);}
    atomic_store(&n,0); CHECK(!gate_reserve_domain(&n,&x)); CHECK(atomic_load(&n)==0);
}
int main(void) {
    domain_boundary();
    OwnerGate a,b; OwnerClaim ac,bc,ar,br;
    CHECK(gate_init(&a,&ac)); CHECK(gate_init(&b,&bc)); CHECK(ac.domain!=bc.domain);
    CHECK(atomic_is_lock_free(&a.state));
    OwnerLease stale={0}; OwnerClaim stale_init=ac,stale_reclaim={0};
    unsigned foreign_rejections=0;
    for (uint64_t gen=1;gen<=ROUNDS;gen++) {
        OwnerEpoch ae={a.domain,gen},be={b.domain,gen};
        uint64_t s=gate_state(&a); CHECK(!gate_publish(&a,bc)); CHECK(gate_state(&a)==s); foreign_rejections++;
        CHECK(gate_publish(&a,ac)); CHECK(gate_publish(&b,bc)); CHECK(!gate_publish(&a,ac));
        OwnerLease out={99,99,99}; s=gate_state(&a); CHECK(!gate_acquire(&a,be,0,&out)); CHECK(out.domain==99 && out.generation==99 && out.slot==99); CHECK(!gate_fence(&a,be)); CHECK(gate_state(&a)==s);
        if(gen>1){ CHECK(!gate_release(&a,stale)); CHECK(!gate_publish(&a,stale_init)); CHECK(!gate_finish_reclaim(&a,stale_reclaim)); }
        OwnerLease foreign[N]; for(unsigned i=0;i<N;i++)CHECK(gate_acquire(&b,be,i,&foreign[i]));
        int *payload=malloc(N*sizeof(int)); CHECK(payload); for(unsigned i=0;i<N;i++)payload[i]=42;
        _Atomic unsigned ready=0,drain=0; Worker w[N]; pthread_t th[N];
        for(unsigned i=0;i<N;i++){w[i]=(Worker){&a,&b,i,gen,payload,&ready,&drain};CHECK(!pthread_create(&th[i],NULL,worker,&w[i]));}
        while(atomic_load_explicit(&ready,memory_order_acquire)!=N)sched_yield();
        CHECK(gate_fence(&a,ae)); CHECK(gate_fence(&b,be));
        OwnerClaim untouched={99,99,G_OPEN}; s=gate_state(&a);
        CHECK(!gate_claim_reclaim(&a,ae,&untouched)); CHECK(untouched.domain==99 && untouched.generation==99 && untouched.phase==G_OPEN); CHECK(gate_state(&a)==s);
        for(unsigned i=0;i<N;i++){s=gate_state(&a); CHECK(!gate_release(&a,foreign[i])); CHECK(gate_state(&a)==s); foreign_rejections++; CHECK(gate_release(&b,foreign[i]));}
        CHECK(gate_claim_reclaim(&b,be,&br));
        CHECK(!gate_claim_reclaim(&a,be,&untouched));
        atomic_store_explicit(&drain,1,memory_order_release);
        while(gate_state(&a)&UINT64_C(255))sched_yield();
        s=gate_state(&a); CHECK(!gate_claim_reclaim(&a,be,&untouched)); CHECK(gate_state(&a)==s);
        CHECK(gate_claim_reclaim(&a,ae,&ar)); s=gate_state(&a);
        CHECK(!gate_finish_reclaim(&a,br)); CHECK(gate_state(&a)==s); foreign_rejections++;
        OwnerClaim wrong=ar; wrong.phase=G_INITIALIZING; CHECK(!gate_finish_reclaim(&a,wrong)); CHECK(gate_state(&a)==s);
        for(unsigned i=0;i<N;i++)CHECK(payload[i]==(int)i+100);
        free(payload); CHECK(gate_finish_reclaim(&a,ar)); CHECK(!gate_finish_reclaim(&a,ar)); CHECK(gate_finish_reclaim(&b,br));
        for(unsigned i=0;i<N;i++)CHECK(!pthread_join(th[i],NULL));
        stale=(OwnerLease){a.domain,gen,0}; stale_init=ac; stale_reclaim=ar;
        if(gen<ROUNDS){CHECK(!gate_claim_reopen(&a,be,&untouched)); CHECK(gate_claim_reopen(&a,ae,&ac)); CHECK(gate_claim_reopen(&b,be,&bc)); s=gate_state(&a); CHECK(!gate_publish(&a,stale_init)); CHECK(gate_state(&a)==s);}
    }
    /* Safe reinitialization at the same address, after all users joined. */
    OwnerClaim previous=ac; uint64_t old_domain=a.domain;
    CHECK(gate_init(&a,&ac)); CHECK(a.domain!=old_domain); CHECK(!gate_publish(&a,previous));
    CHECK(!gate_release(&a,stale)); CHECK(gate_publish(&a,ac));
    OwnerEpoch old_epoch={old_domain,1}; OwnerLease rejected={0}; CHECK(!gate_acquire(&a,old_epoch,0,&rejected)); CHECK(!gate_fence(&a,old_epoch));
    /* Generation boundary seam, no live users. */
    atomic_store(&a.state,(G_MAX<<19)|((uint64_t)G_RECLAIMED<<16)); uint64_t s=gate_state(&a);
    CHECK(!gate_claim_reopen(&a,(OwnerEpoch){a.domain,G_MAX},&ac)); CHECK(gate_state(&a)==s);
    printf("PASS rounds=%d workers=%d foreign_rejections=%u worker_foreign_rejections=%d domain_exhaustion_retries=100\n",ROUNDS,ROUNDS*N,foreign_rejections,ROUNDS*N);
}
