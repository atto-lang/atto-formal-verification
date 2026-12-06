// Independent finite-state model: one actor, two devices, one migration.
// Source and destination each have capacity for one actor reservation.
// A destination reservation is not execution authority. No provider/hardware proof.
import assert from 'node:assert/strict';
const initial={owner:0,epoch:0,phase:'running',held:[true,false],lost:[false,false],flight:false,fenced:false,cancel:false,commits:0};
const events=['dispatch','fence','complete','freeze','reserve','copy','switch','abort','retire','lose0','lose1','stale'];
function step(s,event,fault){
 const dest=1-s.owner; const put=p=>({...s,...p});
 const hold=(d,v)=>s.held.map((x,i)=>i===d?v:x);
 switch(event){
 case 'dispatch': return (s.phase==='running'||fault==='early-dispatch'&&s.phase==='copy')&&!s.flight&&!s.lost[s.owner]?put({flight:true,fenced:false}):null;
 case 'fence': return s.flight&&!s.fenced?put({fenced:true}):null;
 case 'complete': return s.flight&&(s.fenced||fault==='early-complete')?put({flight:false,fenced:false,commits:s.commits+Number(!s.lost[s.owner]&&!s.cancel)}):null;
 case 'freeze': return s.phase==='running'&&s.epoch===0&&!s.lost[s.owner]?put({phase:'frozen'}):null;
 case 'reserve': return s.phase==='frozen'&&(!s.flight||fault==='live-migrate')&&!s.lost[dest]&&!s.lost[s.owner]?put({phase:'reserved',held:hold(dest,true)}):null;
 case 'copy': return s.phase==='reserved'&&!s.lost[dest]&&!s.lost[s.owner]?put({phase:'copy'}):null;
 case 'switch': return s.phase==='copy'&&(!s.lost[dest]||fault==='lost-dest')&&!s.lost[s.owner]?put({phase:'switched',owner:dest,epoch:s.epoch+1}):null;
 case 'abort': return ['frozen','reserved','copy'].includes(s.phase)?put({phase:'running',held:hold(dest,false)}):null;
 case 'retire': return s.phase==='switched'?put({phase:'running',held:hold(dest,false)}):null;
 case 'lose0': case 'lose1': {const d=event==='lose0'?0:1;return !s.lost[d]?put({lost:s.lost.map((v,i)=>v||i===d),cancel:s.cancel||d===s.owner&&s.flight}):null;}
 case 'stale': return s.epoch===1&&fault==='stale'?put({commits:s.commits+1}):null;
 default: throw Error(event);
 }
}
function verify(s,e,t){
 assert.ok(t.held[t.owner],'owner without reservation');
 assert.ok(t.epoch===0&&t.owner===0||t.epoch===1&&t.owner===1,'owner/epoch identity');
 if(t.flight)assert.ok(t.held[t.owner]);
 if(e==='dispatch'){assert.equal(s.phase,'running','dispatch during migration');assert.ok(!s.lost[s.owner]);}
 if(e==='reserve')assert.ok(!s.flight,'migration while turn live');
 if(e==='switch'){assert.ok(!s.flight&&!s.lost[0]&&!s.lost[1]&&s.held.every(Boolean),'unsafe switch');assert.equal(t.epoch,s.epoch+1);}
 else {assert.equal(t.owner,s.owner);assert.equal(t.epoch,s.epoch);}
 if(e==='complete')assert.ok(s.flight&&s.fenced,'completion without fence');
 if(t.commits!==s.commits){assert.equal(e,'complete','stale callback publication');assert.ok(!s.lost[s.owner]&&!s.cancel);assert.equal(t.commits,s.commits+1);}
 if(e.startsWith('lose')){assert.deepEqual(t.held,s.held,'loss releases reservation');assert.equal(t.owner,s.owner);}
 if(e==='retire')assert.ok(!s.flight&&s.phase==='switched'&&s.owner!==0,'source retire before switch');
 if(e==='abort')assert.equal(t.held[s.owner],true,'abort releases source');
}
function explore(fault){const q=[initial],seen=new Set([JSON.stringify(initial)]);let transitions=0,switches=0,commits=0;
 for(let n=0;n<q.length;n++){const s=q[n];for(const e of events){const t=step(s,e,fault);if(!t)continue;
  // Bound successful publications, not time or failed turns.
  if(t.commits>2)continue;
  try{verify(s,e,t);}catch(err){return {counterexample:err.message.split('\n')[0],event:e,state:s};}
  transitions++;if(e==='switch')switches++;if(t.commits>s.commits)commits++;
  const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t);}
 }}return {states:q.length,transitions,switches,commits};}
const base=explore(null);assert.ok(!base.counterexample&&base.switches>0&&base.commits>0);
const mutations={};for(const f of ['early-dispatch','early-complete','live-migrate','lost-dest','stale']){const r=explore(f);assert.ok(r.counterexample,`mutation escaped: ${f}`);mutations[f]=r.counterexample;}
console.log(JSON.stringify({scope:'BOUNDED_HOST_MODEL_ONLY',...base,mutations,physicalGpu:'NOT_EXECUTED',compilerGuest:'NOT_EXECUTED'}));
