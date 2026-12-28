from pathlib import Path
import ctypes, hashlib, random, json
p=Path(__file__).resolve().parent
b=(p/'arena.smt2').read_bytes()
z=ctypes.CDLL('libz3.so.4'); z.Z3_mk_config.restype=ctypes.c_void_p; z.Z3_mk_context.argtypes=[ctypes.c_void_p]; z.Z3_mk_context.restype=ctypes.c_void_p; z.Z3_del_config.argtypes=[ctypes.c_void_p]; z.Z3_eval_smtlib2_string.argtypes=[ctypes.c_void_p,ctypes.c_char_p]; z.Z3_eval_smtlib2_string.restype=ctypes.c_char_p; z.Z3_del_context.argtypes=[ctypes.c_void_p]
cfg=z.Z3_mk_config();ctx=z.Z3_mk_context(cfg);z.Z3_del_config(cfg);out=z.Z3_eval_smtlib2_string(ctx,b).decode().split();z.Z3_del_context(ctx)
assert out==['unsat']*7+['sat']*3,out
cfg=z.Z3_mk_config();ctx=z.Z3_mk_context(cfg);z.Z3_del_config(cfg);lemma=z.Z3_eval_smtlib2_string(ctx,(p/'arena-capacity.smt2').read_bytes()).decode().split();z.Z3_del_context(ctx);assert lemma==['unsat'],lemma;print('capacity integer lemma:',lemma[0]);
print('SMT:', ' '.join(out), 'sha256:', hashlib.sha256(b).hexdigest(), flush=True)
MASK=(1<<64)-1
# Abstract machine arithmetic; no host allocation of requested byte ranges.
def candidate(cap,cur,size,a):
    if not (0<a<=4096 and a&(a-1)==0 and size>0): return None,cur
    pad=(-cur&MASK)&(a-1);rem=cap-cur
    if pad>rem or size>rem-pad:return None,cur
    return cur+pad,cur+pad+size

def oracle(cap,cur,size,a):
    if a not in (1,2,4,8,16,32,64,128,256,512,1024,2048,4096) or size<=0:return None,cur
    start=((cur+a-1)//a)*a
    return (start,start+size) if start+size<=cap else (None,cur)
count=admitted=0
def check(cap,cur,size,a):
    global count,admitted
    got=candidate(cap,cur,size,a);want=oracle(cap,cur,size,a)
    assert got==want,(cap,cur,size,a,got,want)
    start,end=got
    if start is not None:
        assert cur<=start<end<=cap and start%a==0;admitted+=1
    else: assert end==cur
    count+=1
for cap in range(65):
    for cur in range(cap+1):
        for size in range(67):
            for a in (0,1,2,3,4,8,16,32,64,4096,8192):check(cap,cur,size,a)
r=random.Random(20261202)
for _ in range(100000):
    cap=r.randrange((1<<32)+1);cur=r.randrange(cap+1)
    a=r.choice((0,1,2,3,4,8,16,32,64,128,256,512,1024,2048,4096,8192,MASK))
    size=r.choice((0,1,cap-cur,max(0,cap-cur-1),cap-cur+1,MASK,r.getrandbits(64)))
    check(cap,cur,size,a)
# Negative controls: an exact-fill rejection and wrap-prone unchecked range.
assert candidate(8,0,8,1)==(0,8)
assert candidate(8,1,MASK,1)==(None,1) and ((1+MASK)&MASK)<=8
print(json.dumps(dict(cases=count,admitted=admitted,rejected=count-admitted,failures=0,negative_controls=2)))
