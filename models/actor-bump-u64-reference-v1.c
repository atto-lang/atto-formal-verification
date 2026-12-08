/* HOST_ONLY: offset admission, no actual heap ownership or scheduler integration. */
#include <stdint.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <assert.h>
static bool reserve(uint64_t cap, uint64_t *cursor, uint64_t size, uint64_t align, uint64_t *offset) {
    uint64_t cur=*cursor;
    if (cur>cap || !size || !align || (align & (align-1))) return false;
    uint64_t pad=(0-cur)&(align-1);
    if (pad>cap-cur || size>cap-cur-pad) return false;
    *offset=cur+pad; *cursor=*offset+size; return true;
}
static uint64_t rng=UINT64_C(0xd783297abc912efa);
static uint64_t next(void) {rng^=rng<<13; rng^=rng>>7; rng^=rng<<17; return rng;}
static void check(uint64_t cap,uint64_t cur,uint64_t size,uint64_t align) {
    uint64_t cursor=cur,offset=UINT64_MAX;
    bool actual=reserve(cap,&cursor,size,align,&offset);
    bool valid=cur<=cap && size && align && !(align&(align-1));
    __uint128_t start=0,end=0;
    if(valid){start=((__uint128_t)cur+align-1)/align*align;end=start+size;}
    bool expected=valid && end<=cap;
    if(actual!=expected || (actual && (cursor!=end || offset!=start)) || (!actual && (cursor!=cur || offset!=UINT64_MAX))) abort();
}
int main(void){
    static const uint64_t v[]={0,1,2,3,7,8,15,16,31,32,63,64,UINT32_MAX,UINT64_C(1)<<32,UINT64_C(1)<<63,UINT64_MAX-1,UINT64_MAX};
    unsigned cases=0;
    for(unsigned i=0;i<sizeof(v)/sizeof(v[0]);i++)for(unsigned j=0;j<sizeof(v)/sizeof(v[0]);j++)for(unsigned k=0;k<sizeof(v)/sizeof(v[0]);k++)for(unsigned l=0;l<sizeof(v)/sizeof(v[0]);l++){check(v[i],v[j],v[k],v[l]);cases++;}
    for(unsigned i=0;i<1000000;i++){uint64_t cap=next(),cur=next(),size=next(),a=UINT64_C(1)<<(next()%64);if(i%2==0)cur=cap?cur%cap:0; if(i%3==0)size&=UINT64_C(0xffff);check(cap,cur,size,a);cases++;}
    printf("PASS cases=%u\n",cases);return 0;
}
