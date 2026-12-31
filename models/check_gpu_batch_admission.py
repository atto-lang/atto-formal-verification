import ctypes as c, ctypes.util
from pathlib import Path

lib = c.CDLL(ctypes.util.find_library("z3") or "libz3.so.4")
lib.Z3_mk_config.restype = c.c_void_p
lib.Z3_mk_context.argtypes = [c.c_void_p]
lib.Z3_mk_context.restype = c.c_void_p
lib.Z3_del_config.argtypes = [c.c_void_p]
lib.Z3_eval_smtlib2_string.argtypes = [c.c_void_p, c.c_char_p]
lib.Z3_eval_smtlib2_string.restype = c.c_char_p
lib.Z3_del_context.argtypes = [c.c_void_p]

cfg = lib.Z3_mk_config()
ctx = lib.Z3_mk_context(cfg)
lib.Z3_del_config(cfg)
try:
    source = Path(__file__).with_name("gpu-batch-admission-v1.smt2").read_bytes()
    output = lib.Z3_eval_smtlib2_string(ctx, source).decode()
    actual = output.split()
    expected = ["unsat"] * 12 + ["sat"] * 4
    if actual != expected:
        raise SystemExit(f"Unexpected Z3 results: {actual!r}\n{output}")
    print(output.strip())
    print("GPU_BATCH_ADMISSION_PROOF_PASS unsat=12 sat=4 unknown=0")
finally:
    lib.Z3_del_context(ctx)
