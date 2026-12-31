// Independent finite-state specification. Not production runtime or hardware evidence.
// Two actors, three admitted messages each, capacity two, one device slot.
// CPU and GPU paths retire the head; device ownership lasts through terminal fence.
import assert from 'node:assert/strict';
const LIMIT=3, CAPACITY=2, DEVICE_SLOTS=1;
const initial={lost:false, cursor:0, slots:Array.from({length:2},()=>({issued:0,retired:0,commits:0,phase:0,cancelled:false,closed:false}))};
// phase 0=idle, 1=ambiguous, 2=pending, 3=fenced. In-flight sequence = retired+1.
const events=[{kind:'loss'}];
for(let actor=0;actor<2;actor++) {
  for(const kind of ['admit','dispatch','ambiguous','reconcile','cancel','close','cpu','discard']) events.push({kind,actor});
  for(let owner=0;owner<2;owner++) for(let sequence=1;sequence<=LIMIT;sequence++)
    for(const kind of ['fence','complete','fail']) events.push({kind,actor,owner,sequence});
}
const busy=s=>s.slots.reduce((n,x)=>n+Number(x.phase!==0),0);
const backlog=x=>x.issued-x.retired;
const eligible=(s,x)=>!s.lost&&!x.closed&&x.phase===0&&backlog(x)>0;
function selected(s){for(let k=0;k<2;k++){let i=(s.cursor+k)%2;if(eligible(s,s.slots[i]))return i;}return -1;}
function step(s,e,fault){
  if(e.kind==='loss') return s.lost?null:{...s,lost:true,slots:s.slots.map(x=>({...x,closed:true}))};
  const i=e.actor,x=s.slots[i]; const put=(p,move=false)=>({...s,cursor:move?(i+1)%2:s.cursor,slots:s.slots.map((v,j)=>i===j?{...v,...p}:v)});
  const bit=1<<x.retired, identity=e.owner===i&&e.sequence===x.retired+1;
  switch(e.kind){
    case 'admit': return !s.lost&&!x.closed&&x.issued<LIMIT&&(backlog(x)<CAPACITY||fault==='capacity')?put({issued:x.issued+1}):null;
    case 'dispatch': case 'ambiguous': return eligible(s,x)&&(busy(s)<DEVICE_SLOTS||fault==='overbook')&&(selected(s)===i||fault==='fairness')?put({phase:e.kind==='dispatch'?2:1,cancelled:false},true):null;
    case 'reconcile': return x.phase===1?put({phase:2}):null;
    case 'cancel': return x.phase!==0&&!x.cancelled?put({cancelled:true}):null;
    case 'close': return !x.closed?put({closed:true}):null;
    case 'cpu': return (eligible(s,x)||fault==='replay'&&x.phase===1&&!x.closed&&!s.lost)&&backlog(x)>0?put({retired:x.retired+1,commits:x.commits|bit,phase:0,cancelled:false}):null;
    case 'discard': return x.closed&&x.phase===0&&backlog(x)>0?put({retired:x.retired+1}):null;
    case 'fence': return identity&&(x.phase===1||x.phase===2)?put({phase:3}):null;
    case 'complete': case 'fail': {
      if(!(identity||fault==='identity')||!(x.phase===3||fault==='early'&&x.phase===2))return null;
      const commit=e.kind==='complete'&&(!x.cancelled&&!x.closed&&!s.lost||fault==='cancel'&&x.cancelled);
      return put({retired:x.retired+1,commits:commit?x.commits|bit:x.commits,phase:0,cancelled:false});
    }
    default: throw Error('unknown event');
  }
}
function invariant(s,e,t){
  assert.ok(busy(t)<=DEVICE_SLOTS,'device capacity');
  for(const x of t.slots){assert.ok(0<=x.retired&&x.retired<=x.issued&&x.issued<=LIMIT,'sequence bounds');assert.ok(backlog(x)<=CAPACITY,'mailbox capacity');assert.ok(x.phase===0||backlog(x)>0,'live head');assert.equal(x.commits&~((1<<x.retired)-1),0,'publication before retirement');}
  if(e.kind==='loss'){assert.ok(t.lost&&t.slots.every(x=>x.closed));assert.equal(busy(t),busy(s));return;}
  const x=s.slots[e.actor],y=t.slots[e.actor];
  assert.deepEqual(s.slots[1-e.actor],t.slots[1-e.actor],'actor isolation');
  assert.equal(s.lost,t.lost);
  if(['dispatch','ambiguous'].includes(e.kind)){assert.equal(e.actor,selected(s),'round-robin selection');assert.equal(t.cursor,1-e.actor);}
  if(['fence','complete','fail'].includes(e.kind)){assert.equal(e.owner,e.actor,'event actor');assert.equal(e.sequence,x.retired+1,'stale event sequence');}
  if(['complete','fail'].includes(e.kind))assert.equal(x.phase,3,'terminal before fence');
  if(e.kind==='cpu')assert.equal(x.phase,0,'CPU replay after enqueue');
  if(x.phase!==0&&y.phase===0)assert.equal(x.phase,3,'release before fence');
  if(y.retired!==x.retired){assert.equal(y.retired,x.retired+1,'FIFO retirement');assert.ok(['complete','fail','cpu','discard'].includes(e.kind));}
  if(y.commits!==x.commits){assert.ok(!s.lost&&!x.closed&&!x.cancelled,'publication after cancellation/close/loss');assert.ok(['complete','cpu'].includes(e.kind));assert.equal(x.commits&(1<<x.retired),0,'duplicate commit');assert.equal(y.commits,x.commits|(1<<x.retired));}
}
function explore(fault){const q=[initial],seen=new Set([JSON.stringify(initial)]);let transitions=0,rejected=0,commits=0,twoQueued=0;
  for(let n=0;n<q.length;n++){const s=q[n];if(s.slots.some(x=>backlog(x)===2))twoQueued++;
    for(const e of events){const t=step(s,e,fault);if(!t){rejected++;continue;}
      try{invariant(s,e,t);}catch(err){return {counterexample:err.message.split('\n')[0],event:e,state:s};}
      transitions++;if(t.slots.some((x,i)=>x.commits!==s.slots[i].commits))commits++;
      const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t);}
    }
  }return{states:q.length,transitions,rejected,commits,twoQueued};}
const result=explore(null);assert.ok(!result.counterexample&&result.commits>0&&result.twoQueued>0);
const mutations={};for(const f of ['capacity','overbook','fairness','replay','identity','early','cancel']){const r=explore(f);assert.ok(r.counterexample,`mutation escaped ${f}`);mutations[f]=r.counterexample;}
console.log(JSON.stringify({result,mutations,scope:'BOUNDED_HOST_MODEL_ONLY',guest:'NOT_EXECUTED',physicalGPU:'NOT_EXECUTED'},null,2));
