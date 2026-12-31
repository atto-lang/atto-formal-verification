"""Run installed Z3 shared library against the SMT-LIB obligations, fail closed."""
import ctypes as c
import ctypes.util
from pathlib import Path
lib=c.CDLL(ctypes.util.find_library('z3') or 'libz3.so.4')
lib.Z3_mk_config.restype=c.c_void_p
lib.Z3_mk_context.argtypes=[c.c_void_p];lib.Z3_mk_context.restype=c.c_void_p
lib.Z3_del_config.argtypes=[c.c_void_p]
lib.Z3_eval_smtlib2_string.argtypes=[c.c_void_p,c.c_char_p];lib.Z3_eval_smtlib2_string.restype=c.c_char_p
lib.Z3_del_context.argtypes=[c.c_void_p]
config=lib.Z3_mk_config(); ctx=lib.Z3_mk_context(config);lib.Z3_del_config(config)
try:
    source=Path(__file__).with_name('gpu-round-robin-ranking-v1.smt2').read_bytes()
    out=lib.Z3_eval_smtlib2_string(ctx,source).decode()
    actual=out.split()
    expected=['unsat']*7+['sat']*4
    if actual!=expected: raise SystemExit(f'Unexpected solver response: {actual!r}')
    print(out.strip());print('PASS: 7 UNSAT obligations, 4 SAT controls, 0 UNKNOWN')
finally:
    lib.Z3_del_context(ctx)
