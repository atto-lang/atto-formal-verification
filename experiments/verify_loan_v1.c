/* AI-assisted OpenAI Codex. Standalone C11 source-to-loan projection.
 * stdin = big-endian u32 source length, source bytes, wire bytes to EOF.
 * Exit 0 only for exact evidence. No Wasm, package or arithmetic claim.
 * Canonical ASCII only. One fixed class, fresh owners, shared aliases,
 * then one return summing field reads. Every alias must be used there. */
#include <stdio.h>
#include <string.h>
#include <stdint.h>

enum { LIMIT = 4096, SLOTS = 26, TERMS = 64 };
static unsigned char src[LIMIT], wire[LIMIT];
static size_t pos, len;
static char expected[LIMIT];
static size_t used;

static int take(const char *s) {
    size_t n = strlen(s);
    if (n > len - pos || memcmp(src + pos, s, n)) return 0;
    pos += n;
    return 1;
}
static unsigned name(void) {
    if (pos == len || src[pos] < 'a' || src[pos] > 'z') return 0;
    return 1u + src[pos++] - 'a';
}
#define ADD(...) do { \
    int nbytes = snprintf(expected + used, LIMIT - used, __VA_ARGS__); \
    if (nbytes < 0 || (size_t)nbytes >= LIMIT - used) return 0; \
    used += (size_t)nbytes; \
} while (0)

static int project(void) {
    unsigned slot[SLOTS+1] = {0}, owner[SLOTS+1] = {0}, seen[SLOTS+1] = {0};
    unsigned loans[TERMS], direct[TERMS], nl = 0, nd = 0, count = 0, owners = 0;
    if (!take("define class C as pub let int x = ")) return 0;
    /* Decimal 0..9999, keeping even 64 terms inside signed i32. */
    size_t start = pos;
    while (pos < len && src[pos] >= '0' && src[pos] <= '9') ++pos;
    if (pos == start || pos-start > 4 || (pos-start > 1 && src[start]=='0')) return 0;
    if (!take("; end pub fnc main(): int { ")) return 0;
    while (take("val ")) {
        unsigned id = name();
        if (!id || slot[id] || count == SLOTS) return 0;
        if (take(" = new C(); ")) {
            if (owners != count) return 0;
            ++owners;
        } else {
            if (!take(" = borrow! ")) return 0;
            unsigned target = slot[name()];
            if (!target || target > owners || !take("; ")) return 0;
            owner[count+1] = target;
        }
        slot[id] = ++count;
    }
    if (owners == count || !take("return ")) return 0;
    do {
        unsigned id = slot[name()];
        if (!id || nl+nd >= TERMS || !take(".x")) return 0;
        if (id <= owners) direct[nd++] = id;
        else { loans[nl++] = id; seen[id] = 1; }
    } while (take(" + "));
    if (!take("; }")) return 0;
    (void)take("\n");
    if (pos != len) return 0;

    unsigned rows = count + 2 + (count-owners);
    ADD("ATTO_LOAN_CFG_V1\nF|main|1|%u\n", rows);
    for (unsigned i=1; i<=owners; ++i)
        ADD("P|%u|S|0|%u|0|0|%u|-|-|0|0\n", i,i,i+1);
    for (unsigned i=owners+1; i<=count; ++i) {
        if (!seen[i]) return 0;
        ADD("P|%u|I|%u|%u|0|0|%u|-|-|0|0\n", i,i,owner[i],i+1);
    }
    unsigned row = count+1;
    ADD("P|%u|V|0|0|0|0|%u|", row,row+1);
    for (unsigned i=0; i<nl; ++i)
        ADD("%s%u:%u", i ? "," : "", loans[i],owner[loans[i]]);
    ADD("%s", nd ? "|" : "|-");
    for (unsigned i=0; i<nd; ++i) ADD("%s%u", i ? "," : "",direct[i]);
    ADD("|0|0\n");
    for (unsigned i=owners+1; i<=count; ++i) {
        ++row;
        ADD("P|%u|E|%u|%u|0|0|%u|-|-|0|0\n", row,i,owner[i],row+1);
    }
    ADD("P|%u|R|0|0|0|0|-|-|-|0|0\nEND\n", rows);
    return 1;
}
int main(void) {
    uint32_t size = 0;
    for (unsigned i=0; i<4; ++i) {
        int c = getchar();
        if (c == EOF) return 1;
        size = (size << 8) | (unsigned)c;
    }
    if (!size || size > LIMIT) return 1;
    len = size;
    if (fread(src,1,len,stdin) != len || !project()) return 1;
    if (fread(wire,1,used,stdin) != used || memcmp(expected,wire,used)) return 1;
    if (getchar() != EOF || ferror(stdin)) return 1;
    return puts("ATTO_LOAN_PROJECTION_V1") < 0 || fflush(stdout) ? 1 : 0;
}
