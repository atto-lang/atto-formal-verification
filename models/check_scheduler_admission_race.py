#!/usr/bin/env python3
"""Fail-closed libz3 checker for the scheduler admission race SMT model."""
import ctypes
import ctypes.util
from pathlib import Path

lib = ctypes.CDLL(ctypes.util.find_library("z3") or "libz3.so.4")
lib.Z3_mk_config.restype = ctypes.c_void_p
lib.Z3_mk_context.argtypes = [ctypes.c_void_p]
lib.Z3_mk_context.restype = ctypes.c_void_p
lib.Z3_del_config.argtypes = [ctypes.c_void_p]
lib.Z3_eval_smtlib2_string.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
lib.Z3_eval_smtlib2_string.restype = ctypes.c_char_p
lib.Z3_del_context.argtypes = [ctypes.c_void_p]

cfg = lib.Z3_mk_config()
ctx = lib.Z3_mk_context(cfg)
lib.Z3_del_config(cfg)
try:
    model = Path(__file__).with_name("scheduler-admission-race-v1.smt2").read_bytes()
    output = lib.Z3_eval_smtlib2_string(ctx, model).decode("utf-8")
    actual = output.split()
    expected = ["unsat"] * 8 + ["sat"] * 6
    if actual != expected:
        raise SystemExit(f"unexpected solver result: {actual!r}\\n{output}")
    print(output.strip())
    print("SCHEDULER_ADMISSION_RACE_PROOF_PASS unsat=8 sat=6 unknown=0")
finally:
    lib.Z3_del_context(ctx)
