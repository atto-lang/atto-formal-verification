from pathlib import Path
import tempfile,subprocess,resource
resource.setrlimit(resource.RLIMIT_CORE,(0,0))
root=Path(__file__).resolve().parents[1]; source=(root/'src/owner_gate.c').read_text()
mutants={
'foreign_lease':('l.domain!=g->domain || ',''),
'foreign_finish':('c.domain==g->domain && c.phase==G_RECLAIMING','c.phase==G_RECLAIMING'),
'foreign_publish':('c.domain==g->domain && c.phase==G_INITIALIZING','c.phase==G_INITIALIZING'),
'wrong_kind':('c.phase==G_RECLAIMING && ',''),
'foreign_fence':('e.domain==g->domain && change(g,e.generation','change(g,e.generation'),
'domain_wrap':('!n || n==UINT64_MAX','!n'),
}
for name,(old,new) in mutants.items():
    assert source.count(old)==1,name
    with tempfile.TemporaryDirectory() as d:
        p=Path(d); (p/'mutant.c').write_text(source.replace(old,new)); exe=p/'test'
        subprocess.run(['gcc','-std=c11','-O2','-pthread','-I',str(root/'src'),str(p/'mutant.c'),str(root/'tests/stress.c'),'-o',str(exe)],check=True)
        r=subprocess.run([str(exe)],capture_output=True,text=True,timeout=30)
        assert r.returncode!=0 and 'FAIL line' in r.stderr,(name,r.returncode,r.stderr)
        print(name,r.stderr.strip().splitlines()[0])
print('PASS mutants=6')
