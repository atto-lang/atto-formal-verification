import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

// HOST_REFERENCE_ONLY: one provisional child (bit 2) and one existing sibling
// (bit 1), three independent registry words. No production runtime proof.
const LOCK=0, MAP=1, INDEX=2, REF=3, RESUME=4;
function acquire(a) {
  for(let tries=0;tries<128;tries++) {
    if(Atomics.compareExchange(a,LOCK,0,1)===0) return;
    if(Atomics.wait(a,LOCK,1,10000)==='timed-out') throw Error('lock timeout');
  }
  throw Error('lock retry budget');
}
function release(a) { assert.equal(Atomics.exchange(a,LOCK,0),1); Atomics.notify(a,LOCK); }
const snapshot=a=>[MAP,INDEX,REF].map(i=>Atomics.load(a,i));
if(!isMainThread) {
  const a=new Int32Array(workerData.shared);
  parentPort.on('message', ({id,stage,pause,mode})=>{
    if(workerData.role==='writer') {
      acquire(a);
      try {
        for(let i=1;i<=3;i++) {
          if(stage!==0 && i>stage) break;
          Atomics.or(a,i,2);
          if(i===pause) {
            parentPort.postMessage({id,kind:'partial',value:snapshot(a)});
            while(Atomics.load(a,RESUME)===0) {
              if(Atomics.wait(a,RESUME,0,10000)==='timed-out') throw Error('resume timeout');
            }
          }
        }
        if(stage!==0) {
          for(let i=3;i>=1;i--) {
            if(mode===2 && i===REF && stage===3) continue;
            Atomics.and(a,i,~2);
          }
          if(mode===3) Atomics.and(a,MAP,~1);
        }
      } finally { release(a); }
      parentPort.postMessage({id,kind:'done'});
    } else {
      if(mode===1) {
        parentPort.postMessage({id,kind:'attempt',blocked:false,value:snapshot(a)});
        return;
      }
      const split=mode===4 ? Atomics.load(a,MAP) : null;
      const blocked=Atomics.compareExchange(a,LOCK,0,1)!==0;
      parentPort.postMessage({id,kind:'attempt',blocked});
      if(blocked) acquire(a);
      try {
        const value=snapshot(a);
        if(mode===4) value[0]=split;
        parentPort.postMessage({id,kind:'snapshot',value});
      } finally { release(a); }
    }
  });
} else {
  const a=new Int32Array(new SharedArrayBuffer(20));
  const workers=['writer','reader'].map(role=>new Worker(new URL(import.meta.url),{workerData:{role,shared:a.buffer}}));
  const [writer,reader]=workers;
  let id=0;
  function next(w,id,kind) {
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{clean();reject(Error('response timeout '+kind));},15000);
      function clean(){clearTimeout(timer);w.off('message',msg);w.off('error',err);w.off('exit',exit);}
      function msg(x){clean();if(x.id!==id||x.kind!==kind)reject(Error('unexpected response '+JSON.stringify(x)));else resolve(x);}
      function err(e){clean();reject(e);}
      function exit(n){clean();reject(Error('worker exit '+n));}
      w.once('message',msg);w.once('error',err);w.once('exit',exit);
    });
  }
  const cases=[[0,1],[0,2],[0,3],[1,1],[2,2],[3,3]];
  const reports=[];
  try {
    for(let mode=0;mode<=4;mode++) {
      let total=0,blocked=0,incorrect=0,finalIncorrect=0;
      for(let repetition=0;repetition<32;repetition++) for(const [stage,pause] of cases) {
        const round=++id;
        for(let i=0;i<a.length;i++) Atomics.store(a,i,i>=1&&i<=3?1:0);
        const expected=stage===0?[3,3,3]:[1,1,1];
        const partialP=next(writer,round,'partial');
        writer.postMessage({id:round,stage,pause,mode});
        const partial=(await partialP).value;
        assert.deepEqual(partial,[1,2,3].map(i=>i<=pause?3:1));
        const attemptP=next(reader,round,'attempt');
        reader.postMessage({id:round,stage,pause,mode});
        const attempt=await attemptP;
        if(attempt.blocked) blocked++;
        if(mode!==1) assert.equal(attempt.blocked,true,'reader must contend while writer paused');
        const snapP=mode===1?Promise.resolve({value:attempt.value}):next(reader,round,'snapshot');
        const doneP=next(writer,round,'done');
        Atomics.store(a,RESUME,1); Atomics.notify(a,RESUME);
        const [snap]=await Promise.all([snapP,doneP]);
        // Reader sends its result before unlocking. Await the unlock by acquiring
        // the same lock before resetting memory for the next trial.
        acquire(a); let final; try {final=snapshot(a);} finally {release(a);}
        // The read was invoked while the publication was paused. A linearizable
        // result may be old or new for commit, but never provisional/torn;
        // failure requires the old state. For locked reads after a forced wait,
        // the stronger expected-final-state property also holds.
        const old=[1,1,1];
        const equal=(a,b)=>a.every((v,i)=>v===b[i]);
        if(!equal(snap.value,expected) && !(stage===0&&equal(snap.value,old))) incorrect++;
        if(!equal(final,expected)) finalIncorrect++;
        if(mode===0) assert.deepEqual(snap.value,expected);
        total++;
      }
      if(mode===0) assert.equal(incorrect+finalIncorrect,0);
      else assert.ok(incorrect+finalIncorrect>0,'mutation survived');
      reports.push({mode,total,blocked,incorrect,finalIncorrect});
    }
    console.log(JSON.stringify({scope:'HOST_REFERENCE_ONLY',reports},null,2));
  } finally {await Promise.all(workers.map(w=>w.terminate()));}
}
