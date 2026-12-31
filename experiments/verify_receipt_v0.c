/* AI-assisted OpenAI ChatGPT. Independent C11, no heap allocation.
 * APR0/APB0 proof replay, NOT a second package hash/lock graph verifier.
 * The expected contexts, manifest IDs and ranges must be supplied by a trusted
 * consumer; the receipt is not an authority. No shared Rust implementation.
 */
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#define MAX_NODES 32u
#define MAX_VARS 256u
#define MAX_CLAUSES 4096u
#define MAX_LITS 65536u
#define MAX_CERT (1024u*1024u)
#define MAX_BUNDLE (16u*1024u*1024u)
#define MAX_FUEL 1000000u
#define APR_HEADER 264u

struct atto_expected {
    uint8_t manifest[32], context[256];
    uint32_t size, a_start, a_end, b_start, b_end;
};
struct reader { const uint8_t *p; size_t n; };
static const uint8_t *take(struct reader *r, size_t n) {
    if (n > r->n) return NULL;
    const uint8_t *p = r->p;
    r->p += n; r->n -= n; return p;
}
static int word(struct reader *r, uint32_t *v) {
    const uint8_t *p = take(r,4);
    if (!p) return 0;
    *v = ((uint32_t)p[0]<<24)|((uint32_t)p[1]<<16)|((uint32_t)p[2]<<8)|p[3];
    return 1;
}
struct clause { uint32_t off, len; };
struct workspace {
    struct clause cs[MAX_CLAUSES];
    int16_t literals[MAX_LITS];
    uint32_t clauses, used;
};
static int lit_index(int16_t l) { return l < 0 ? -l : l; }
static int open_clause(struct workspace *w, uint32_t count) {
    if (w->clauses >= MAX_CLAUSES || count > MAX_LITS-w->used) return 0;
    w->cs[w->clauses++] = (struct clause){w->used,count};
    return 1;
}
static int spend(uint32_t *fuel) {
    if (!*fuel) return 0;
    --*fuel; return 1;
}
/* RUP of clause k against all previously admitted clauses. Distinct literal
 * tracking handles duplicates without falsely declaring a non-unit clause. */
static int rup(const struct workspace *w, uint32_t k, uint32_t *fuel) {
    int8_t a[MAX_VARS+1] = {0};
    struct clause goal=w->cs[k];
    for (uint32_t j=0;j<goal.len;++j) {
        int16_t l=w->literals[goal.off+j];
        int ix=lit_index(l), v=l>0?-1:1;
        if (a[ix]==-v) return 1; /* negation of tautology conflicts */
        a[ix]=(int8_t)v;
    }
    for (;;) {
        int changed=0;
        for (uint32_t i=0;i<k;++i) {
            if (!spend(fuel)) return 0;
            struct clause c=w->cs[i];
            int16_t unit=0;
            int multiple=0, satisfied=0;
            for (uint32_t j=0;j<c.len;++j) {
                if (!spend(fuel)) return 0;
                int16_t l=w->literals[c.off+j];
                int v=a[lit_index(l)], sign=l>0?1:-1;
                if (v==sign) { satisfied=1; break; }
                if (v==0) {
                    if (!unit) unit=l;
                    else if (unit!=l) multiple=1;
                }
            }
            if (satisfied) continue;
            if (!unit) return 1;
            if (!multiple) {
                a[lit_index(unit)]=(int8_t)(unit>0?1:-1);
                changed=1;
            }
        }
        if (!changed) return 0;
    }
}
static int verify_apr0(const uint8_t *bytes, size_t len,
                       const struct atto_expected *e, uint32_t fuel) {
    if (!bytes || !e || len<APR_HEADER || len>APR_HEADER+MAX_CERT
        || memcmp(bytes,"APR0",4) || memcmp(bytes+4,e->context,256)
        || !fuel || fuel>MAX_FUEL) return 0;
    if (e->size>MAX_VARS || e->a_start>e->a_end || e->a_end>e->size
        || e->b_start>e->b_end || e->b_end>e->size) return 0;
    struct reader r={bytes+260,len-260};
    uint32_t cert_len, additions;
    if (!word(&r,&cert_len) || !cert_len || cert_len>MAX_CERT
        || cert_len!=r.n || !word(&r,&additions) || !additions
        || additions>MAX_CLAUSES) return 0;
    /* Reconstruct the range counterexample CNF independently. */
    struct workspace w;
    w.clauses=0; w.used=0;
    if (!open_clause(&w,e->size)) return 0;
    for (uint32_t x=1;x<=e->size;++x) w.literals[w.used++]=(int16_t)x;
    for (uint32_t x=0;x<e->size;++x) {
        if (!(e->a_start<=x && x<e->a_end && e->b_start<=x && x<e->b_end)) {
            if (!open_clause(&w,1)) return 0;
            w.literals[w.used++]=(int16_t)(-(int)(x+1));
        }
    }
    const uint32_t base=w.clauses;
    if (additions>MAX_CLAUSES-base) return 0;
    /* Parse and validate *all* additions before accepting any proof. */
    for (uint32_t i=0;i<additions;++i) {
        uint32_t count;
        if (!word(&r,&count) || !open_clause(&w,count)) return 0;
        for (uint32_t j=0;j<count;++j) {
            uint32_t raw, abs;
            if (!word(&r,&raw)) return 0;
            const int negative=raw>INT32_MAX;
            abs=negative?0u-raw:raw;
            if (!abs || abs>e->size) return 0;
            w.literals[w.used++]=(int16_t)(negative?-(int)abs:(int)abs);
        }
    }
    if (r.n || w.cs[w.clauses-1].len) return 0;
    for (uint32_t k=base;k<w.clauses;++k)
        if (!rup(&w,k,&fuel)) return 0;
    return 1;
}
/* The ordered vector is trusted, independently derived expected contexts.
 * APB0 does not establish that the vector is a complete dependency graph.
 * Fixed property ID 1 and exact epoch match; no producer-controlled policy. */
int atto_verify_apb0(const uint8_t *bytes, size_t len,
                     const struct atto_expected *expected, size_t count,
                     uint32_t epoch, uint32_t fuel) {
    if (!bytes || !expected || len>MAX_BUNDLE || !count || count>MAX_NODES
        || !epoch || !fuel || fuel>MAX_FUEL) return 0;
    struct reader r={bytes,len};
    uint32_t v;
    const uint8_t *magic=take(&r,4);
    if (!magic || memcmp(magic,"APB0",4) || !word(&r,&v) || v!=count
        || !word(&r,&v) || v!=epoch || !word(&r,&v) || v!=1) return 0;
    for (size_t i=0;i<count;++i) {
        const uint8_t *id=take(&r,32);
        if (!id || memcmp(id,expected[i].manifest,32) || !word(&r,&v)
            || v<APR_HEADER+1 || v>APR_HEADER+MAX_CERT) return 0;
        const uint8_t *receipt=take(&r,v);
        if (!receipt || !verify_apr0(receipt,v,&expected[i],fuel)) return 0;
    }
    return r.n==0;
}
#ifdef ATTO_TEST
#include <assert.h>
#include <stdio.h>
static void put(uint8_t *p,uint32_t v) {
    p[0]=(uint8_t)(v>>24);p[1]=(uint8_t)(v>>16);p[2]=(uint8_t)(v>>8);p[3]=(uint8_t)v;
}
static void fixture(uint8_t b[324], const struct atto_expected *e) {
    memset(b,0,324);
    memcpy(b,"APB0",4);put(b+4,1);put(b+8,7);put(b+12,1);
    memcpy(b+16,e->manifest,32);put(b+48,272);
    memcpy(b+52,"APR0",4);memcpy(b+56,e->context,256);
    put(b+312,8);put(b+316,1);put(b+320,0);
}
static void self_test(void) {
    struct atto_expected e={.size=8,.a_start=0,.a_end=4,.b_start=4,.b_end=8};
    uint8_t b[324];fixture(b,&e);
    assert(atto_verify_apb0(b,sizeof b,&e,1,7,10000));
    for (size_t n=0;n<sizeof b;++n) assert(!atto_verify_apb0(b,n,&e,1,7,10000));
    assert(!atto_verify_apb0(b,sizeof b,&e,1,8,10000));
    assert(!atto_verify_apb0(b,sizeof b,&e,1,7,0));
    b[16]^=1;assert(!atto_verify_apb0(b,sizeof b,&e,1,7,10000));b[16]^=1;
    b[56]^=1;assert(!atto_verify_apb0(b,sizeof b,&e,1,7,10000));b[56]^=1;
    /* Exhaustive independent interval oracle, includes empty and touching. */
    unsigned cases=0;
    for (uint32_t n=0;n<=6;++n)
        for (uint32_t a=0;a<=n;++a) for (uint32_t z=a;z<=n;++z)
            for (uint32_t c=0;c<=n;++c) for (uint32_t d=c;d<=n;++d) {
                e.size=n;e.a_start=a;e.a_end=z;e.b_start=c;e.b_end=d;
                int shared=0;
                for (uint32_t x=0;x<n;++x) if(a<=x&&x<z&&c<=x&&x<d) shared=1;
                assert(atto_verify_apb0(b,sizeof b,&e,1,7,10000)==!shared);
                ++cases;
            }
    assert(cases==1596);
    /* Literal zero, INT32_MIN, trailing bytes, missing final empty rejected. */
    e.size=8;e.a_start=0;e.a_end=4;e.b_start=4;e.b_end=8;
    uint8_t bad[328];memcpy(bad,b,sizeof b);put(bad+48,276);put(bad+312,12);
    put(bad+320,1);put(bad+324,0);
    assert(!atto_verify_apb0(bad,sizeof bad,&e,1,7,10000));
    put(bad+324,0x80000000u);
    assert(!atto_verify_apb0(bad,sizeof bad,&e,1,7,10000));
    put(bad+324,1);
    assert(!atto_verify_apb0(bad,sizeof bad,&e,1,7,10000));
    memcpy(bad,b,sizeof b);bad[324]=0;
    assert(!atto_verify_apb0(bad,325,&e,1,7,10000));
    puts("C11 self-test: 1596 range cases + malformed/context controls passed");
}
/* Fixture-only APX0 trusted expected vector reader. Never derive this from
 * the APB0 being checked; production callers must reconstruct independently. */
static int read_file(const char *path,uint8_t *out,size_t cap,size_t *len) {
    FILE *f=fopen(path,"rb"); if(!f)return 0;
    *len=fread(out,1,cap,f);
    int ok=!ferror(f) && fgetc(f)==EOF && !ferror(f);
    return fclose(f)==0 && ok;
}
static uint8_t wire[MAX_BUNDLE], expectations[16+MAX_NODES*308u];
static int interop(const char *bundle,const char *oracle) {
    struct atto_expected e[MAX_NODES];
    size_t ne,nb;
    if (!read_file(bundle,wire,sizeof wire,&nb)
        || !read_file(oracle,expectations,sizeof expectations,&ne)) return -1;
    struct reader r={expectations,ne};
    const uint8_t *m=take(&r,4);uint32_t count,epoch,prop;
    if (!m||memcmp(m,"APX0",4)||!word(&r,&count)||!count||count>MAX_NODES
        ||!word(&r,&epoch)||!word(&r,&prop)||prop!=1) return -1;
    for (uint32_t i=0;i<count;++i) {
        const uint8_t *id=take(&r,32),*ctx=take(&r,256);
        if (!id||!ctx) return -1;
        memcpy(e[i].manifest,id,32);memcpy(e[i].context,ctx,256);
        if (!word(&r,&e[i].size)||!word(&r,&e[i].a_start)||!word(&r,&e[i].a_end)
            ||!word(&r,&e[i].b_start)||!word(&r,&e[i].b_end)) return -1;
    }
    if (r.n) return -1;
    return atto_verify_apb0(wire,nb,e,count,epoch,10000);
}
int main(int argc,char **argv) {
    self_test();
    if (argc==5) {
        assert(interop(argv[1],argv[2])==1);
        assert(interop(argv[3],argv[4])==0);
        puts("C11/Rust APB0 shared fixture: accept diamond; reject overlapping leaf");
    } else if(argc!=1) return 2;
    return 0;
}
#endif

