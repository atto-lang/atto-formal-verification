from pathlib import Path
import resource, subprocess, tempfile
resource.setrlimit(resource.RLIMIT_CORE,(0,0))
root=Path(__file__).resolve().parents[1]
source=(root/'src/lease.hpp').read_text()
mutations={
 'missing_single_flight': ('!eligible() || s.reopening || stop.stop_requested()', '!eligible() || stop.stop_requested()'),
 'missing_pre_cancel': ('!eligible() || s.reopening || stop.stop_requested()', '!eligible() || s.reopening'),
 'missing_commit_cancel': ('if (!eligible() || stop.stop_requested()) return false;', 'if (!eligible()) return false;'),
 'early_reservation_release': ('if (!eligible() || stop.stop_requested()) return false;', 'if (!eligible() || stop.stop_requested()) { s.reopening=false; return false; }'),
}
for name,(old,new) in mutations.items():
    assert source.count(old)==1,name
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp); (p/'src').mkdir(); (p/'tests').mkdir()
        (p/'src/lease.hpp').write_text(source.replace(old,new)); (p/'tests/single-flight.cpp').write_bytes((root/'tests/single-flight.cpp').read_bytes())
        exe=p/'test'
        subprocess.run(['g++','-std=c++20','-O1','-pthread',str(p/'tests/single-flight.cpp'),'-o',str(exe)],check=True)
        run=subprocess.run([str(exe)],capture_output=True,text=True,timeout=30)
        assert run.returncode!=0 and 'FAIL ' in run.stderr,(name,run.returncode,run.stderr)
        print(name,run.stderr.strip().splitlines()[0])
print('PASS mutants=4')
