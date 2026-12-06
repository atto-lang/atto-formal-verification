// One actor, two devices, up to two migrations and two turns per epoch.
// A destination reservation is not dispatch authority. Fences are trusted model inputs.
import assert from 'node:assert/strict';
const initial={owner:0,epoch:0,phase:'running',held:[true,false],lost:[false,false],issued:0,retired:0,flight:'none',published:0};
const events=[{kind:'freeze'},{kind:'reserve'},{kind:'copy'},{kind:'switch'},{kind:'retire'},{kind:'abort'},{kind:'lose',device:0},{kind:'lose',device:1}];
for(let device=0;device<2;device++)for(let epoch=0;epoch<3;epoch++)for(let seq=1;seq<=2;seq++)for(const kind of ['dispatch','fence','finish'])events.push({kind,device,epoch,seq});
function step(s,e,mut){
  const other=1-s.owner;
  const id=e.device===s.owner&&e.epoch===s.epoch;
  const ticket=id&&e.seq===s.issued;
  const hold=(d,value)=>s.held.map((x,i)=>i===d?value:x);
  switch(e.kind){
    case 'lose': return s.lost[e.device]?null:{...s,lost:s.lost.map((x,i)=>x||i===e.device)};
    case 'dispatch':return id&&e.seq===s.issued+1&&s.issued<2&&(s.phase==='running'||mut==='early-dispatch'&&s.phase==='switched')&&!s.lost[s.owner]&&s.flight==='none'?{...s,issued:e.seq,flight:'live'}:null;
    case 'fence':return ticket&&s.flight==='live'?{...s,flight:'fenced'}:null;
    case 'finish':return (ticket||mut==='epoch-aba'&&e.device===s.owner&&e.seq===s.issued||mut==='sequence-aba'&&id)&& (s.flight==='fenced'||mut==='unfenced'&&s.flight==='live')?{...s,flight:'none',retired:s.issued,published:s.published+Number(!s.lost[s.owner]||mut==='lost-publish')}:null;
    case 'freeze':return s.phase==='running'&&s.epoch<2&&!s.lost[s.owner]?{...s,phase:'frozen'}:null;
    case 'reserve':return s.phase==='frozen'&&(s.flight==='none'||mut==='live-reserve')&&!s.lost[s.owner]&&!s.lost[other]?{...s,phase:'reserved',held:hold(other,true)}:null;
    case 'copy':return s.phase==='reserved'&&!s.lost[s.owner]&&!s.lost[other]?{...s,phase:'copied'}:null;
    case 'switch':return s.phase==='copied'&&!s.lost[s.owner]&&(!s.lost[other]||mut==='lost-target')?{...s,phase:'switched',owner:other,epoch:s.epoch+1,issued:0,retired:0}:null;
    case 'retire':return s.phase==='switched'?{...s,phase:'running',held:hold(other,false)}:null;
    case 'abort':return ['frozen','reserved','copied'].includes(s.phase)?{...s,phase:'running',held:hold(other,false)}:null;
    default:throw Error(e.kind);
  }
}
function verify(s,e,t){
  assert.ok(t.held[t.owner],'owner lacks reservation');
  assert.equal(t.owner,t.epoch%2,'owner/epoch relationship');
  assert.ok(t.epoch<=2&&t.epoch>=s.epoch,'epoch bounds');
  assert.ok(t.retired<=t.issued&&t.issued<=2,'turn counters');
  assert.equal(t.issued-t.retired,Number(t.flight!=='none'),'one in-flight turn');
  assert.equal(t.held[1-t.owner],['reserved','copied','switched'].includes(t.phase),'reservation phase');
  if(t.flight!=='none')assert.ok(['running','frozen'].includes(t.phase),'loan during migration');
  if(e.kind==='switch'){assert.equal(s.flight,'none');assert.equal(t.epoch,s.epoch+1);assert.ok(s.held.every(Boolean)&&s.lost.every(x=>!x),'switch to lost device');}
  else{assert.equal(t.owner,s.owner);assert.equal(t.epoch,s.epoch);}
  if(e.kind==='dispatch'){assert.equal(s.phase,'running','dispatch before old reservation retired');assert.equal(e.seq,s.issued+1);}
  if(['dispatch','fence','finish'].includes(e.kind)){assert.equal(e.device,s.owner,'wrong device');assert.equal(e.epoch,s.epoch,'stale epoch');}
  if(['fence','finish'].includes(e.kind))assert.equal(e.seq,s.issued,'stale sequence');
  if(e.kind==='finish')assert.equal(s.flight,'fenced','terminal without fence');
  if(t.published!==s.published){assert.equal(e.kind,'finish');assert.ok(!s.lost[s.owner],'publication after loss');assert.equal(t.published,s.published+1);}
  if(e.kind==='lose'){assert.deepEqual(t.held,s.held,'loss releases reservation');assert.equal(t.flight,s.flight);}
  if(e.kind==='retire')assert.equal(s.phase,'switched');
}
function explore(mut){const q=[initial],seen=new Set([JSON.stringify(initial)]);let transitions=0,rejected=0,secondMigrations=0,publishes=0;
  for(let i=0;i<q.length;i++)for(const e of events){const s=q[i],t=step(s,e,mut);if(!t){rejected++;continue;}
    try{verify(s,e,t);}catch(err){return {counterexample:err.message.split('\n')[0],event:e,state:s};}
    transitions++;if(e.kind==='switch'&&t.epoch===2)secondMigrations++;if(t.published>s.published)publishes++;
    const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push(t);}
  }return {states:q.length,transitions,rejected,secondMigrations,publishes};}
const base=explore(null);assert.ok(!base.counterexample&&base.secondMigrations&&base.publishes);
const controls={};for(const m of ['epoch-aba','sequence-aba','unfenced','lost-publish','early-dispatch','live-reserve','lost-target']){const r=explore(m);assert.ok(r.counterexample,`mutation escaped: ${m}`);controls[m]=r.counterexample;}
console.log(JSON.stringify({scope:'BOUNDED_ABSTRACT_MODEL_ONLY',base,controls},null,2));
