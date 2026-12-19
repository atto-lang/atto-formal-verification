// Bounded independent host model: two actors, two generations, one turn per generation.
// No compiler, actual provider, hardware, memory layout, or liveness claim.
import assert from 'node:assert/strict';
const initial = { lost: false, slots: Array.from({length: 2}, () => ({
  gen: 0, phase: 'ready', closed: false, cancelled: false, commits: 0
})) };
const live = s => ['unknown', 'pending', 'fenced'].includes(s.phase);
const actions = [{kind:'loss'}];
for (let actor = 0; actor < 2; actor++) {
  for (const kind of ['submit', 'ambiguous', 'reconcile', 'cancel', 'close', 'cpu', 'migrate'])
    actions.push({kind, actor});
  for (let owner = 0; owner < 2; owner++) for (let gen = 0; gen < 2; gen++)
    for (const kind of ['fence', 'ok', 'failed']) actions.push({kind, actor, owner, gen});
}
function step(s, a, fault) {
  if (a.kind === 'loss') return s.lost ? null : {lost:true, slots:s.slots.map(x=>({...x,closed:true}))};
  const x = s.slots[a.actor];
  const patch = p => ({...s, slots:s.slots.map((v,i)=>i===a.actor ? {...v,...p} : v)});
  const auth = a.owner === a.actor && a.gen === x.gen;
  const eligible = !s.lost && !x.closed && !x.cancelled;
  const bit = 1 << x.gen;
  switch (a.kind) {
    case 'submit': case 'ambiguous':
      return eligible && x.phase === 'ready' ? patch({phase:a.kind==='submit'?'pending':'unknown'}) : null;
    case 'reconcile': return x.phase==='unknown' ? patch({phase:'pending'}) : null;
    case 'cancel': return live(x) && !x.cancelled ? patch({cancelled:true}) : null;
    case 'close': return !x.closed ? patch({closed:true}) : null;
    case 'cpu': return eligible && (x.phase==='ready' || fault==='fallback' && x.phase==='unknown') ? patch({phase:'done',commits:x.commits|bit}) : null;
    case 'fence': return auth && (x.phase==='pending'||x.phase==='unknown') ? patch({phase:'fenced'}) : null;
    case 'ok': case 'failed': {
      const admitted = (auth || fault==='identity') && (x.phase==='fenced' || fault==='fence' && x.phase==='pending');
      if (!admitted) return null;
      const commit = a.kind==='ok' && (eligible || fault==='loss' && s.lost && !x.cancelled);
      return patch({phase:'done',commits:commit ? x.commits|bit : x.commits});
    }
    case 'migrate': return x.closed && !s.lost && (!live(x) || fault==='migration') && x.gen===0 ? patch({gen:1,phase:'ready',closed:false,cancelled:false}) : null;
    default: throw new Error('unknown event');
  }
}
function verify(s, a, t) {
  if (s.lost) assert.equal(t.lost,true);
  if (a.kind==='loss') {
    assert.equal(t.lost,true);
    for (let i=0;i<2;i++) assert.deepEqual(t.slots[i],{...s.slots[i],closed:true});
    return;
  }
  const x=s.slots[a.actor], y=t.slots[a.actor];
  assert.deepEqual(s.slots[1-a.actor],t.slots[1-a.actor]);
  assert.equal(s.lost,t.lost);
  if (a.kind==='fence'||a.kind==='ok'||a.kind==='failed') {
    assert.equal(a.owner,a.actor,'completion actor identity');
    assert.equal(a.gen,x.gen,'completion generation identity');
  }
  if (a.kind==='ok'||a.kind==='failed') assert.equal(x.phase,'fenced','terminal completion before quiescence');
  if (a.kind==='cpu') assert.equal(x.phase,'ready','CPU replay after possible enqueue');
  if (a.kind==='migrate') {
    assert.ok(x.closed&&!s.lost&&!live(x),'migration with live device ownership');
    assert.equal(y.gen,x.gen+1);
    assert.equal(y.commits,x.commits);
  } else assert.equal(y.gen,x.gen);
  if (y.commits!==x.commits) {
    assert.ok(!s.lost&&!x.closed&&!x.cancelled,'publication after cancellation, close or loss');
    assert.ok(a.kind==='ok'||a.kind==='cpu');
    assert.equal(x.commits&(1<<x.gen),0,'duplicate state commit');
    assert.equal(y.commits,x.commits|(1<<x.gen));
  }
}
function explore(fault) {
  const queue=[initial], seen=new Set([JSON.stringify(initial)]);
  const counts={states:0,transitions:0,rejected:0,commits:0,migrations:0};
  for (let cursor=0;cursor<queue.length;cursor++) {
    const s=queue[cursor]; counts.states++;
    for (const a of actions) {
      const t=step(s,a,fault);
      if (!t) {counts.rejected++; continue;}
      try {verify(s,a,t);} catch(e) {return {counterexample:e.message,event:a,state:s};}
      counts.transitions++;
      if (a.kind==='migrate') counts.migrations++;
      if (t.slots.some((x,i)=>x.commits!==s.slots[i].commits)) counts.commits++;
      const key=JSON.stringify(t);
      if (!seen.has(key)) {seen.add(key);queue.push(t);}
    }
  }
  return counts;
}
const baseline=explore(null);
assert.ok(!baseline.counterexample && baseline.commits>0 && baseline.migrations>0);
const controls={};
for (const fault of ['identity','fence','fallback','migration','loss']) {
  const result=explore(fault);
  assert.ok(result.counterexample,`mutation escaped: ${fault}`);
  controls[fault]=result.counterexample.split('\n')[0];
}
console.log(JSON.stringify({kind:'bounded-host-model',...baseline,controls,physicalGpu:'NOT_EXECUTED',compilerGuest:'NOT_EXECUTED'}));
