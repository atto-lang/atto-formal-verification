import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

// HOST_REFERENCE_ONLY: one incarnation, one live continuation, four operations.
// A single atomic word contains phase, live-pin flag, settlements and publications.
// No claim about production AttoLang lowering or weak-memory refinement.
const START = 16;
const pack = (phase, live, settlements, publications) =>
  (phase << 5) | (live << 4) | (settlements << 2) | publications;
const unpack = s => [s >>> 5, (s >>> 4) & 1, (s >>> 2) & 3, s & 3];

// Specification: intentionally expressed using explicit state transitions.
function spec(s, op) {
  let [phase, live, settlements, publications] = unpack(s);
  if (op === 0 && phase === 0) return [1, pack(1, live, settlements, publications)];
  if ((op === 1 || op === 2) && phase !== 2 && live === 1) {
    return [phase === 0 ? 2 : 1, pack(phase, 0, settlements + 1, publications + (phase === 0 ? 1 : 0))];
  }
  if (op === 3 && phase === 1 && live === 0) return [1, pack(2, 0, settlements, publications)];
  return [0, s];
}

// Independent implementation: operate on the bit fields without calling spec.
function execute(a, op, mode) {
  for (let attempts = 0; attempts < 128; attempts++) {
    const before = Atomics.load(a, 0);
    const phase = before & 96, live = before & 16;
    let next = before, result = 0;
    switch (op) {
      case 0:
        if (phase === 0) { next = before | 32; result = 1; }
        break;
      case 1: case 2:
        if (phase !== 64 && (live || mode === 1)) {
          next = (before & ~16) + 4;
          result = 1;
          if (phase === 0 || mode === 2) { next += 1; result = 2; }
        }
        break;
      case 3:
        if (phase === 32 && (!live || mode === 3)) {
          next = (before & ~96) | 64; result = 1;
        }
        break;
      default: throw Error('invalid operation');
    }
    if (!result) return 0;
    if (Atomics.compareExchange(a, 0, before, next) === before) return result;
  }
  throw Error('bounded CAS attempts exhausted');
}

function permutations(xs) {
  if (!xs.length) return [[]];
  return xs.flatMap((x, i) => permutations(xs.filter((_, j) => i !== j)).map(p => [x, ...p]));
}
const ORDERS = permutations([0, 1, 2, 3]);
function legal(history, final) {
  assert.equal(history.length, 4, 'complete operation inventory');
  assert.ok(Number.isInteger(final) && final >= 0 && final <= 127, 'state encoding');
  const by = new Map(history.map(r => [r.op, r]));
  assert.equal(by.size, 4, 'duplicate operations');
  const events = new Set();
  for (const op of [0,1,2,3]) {
    const r = by.get(op);
    assert.ok(r && Number.isInteger(r.start) && Number.isInteger(r.end) && r.start >= 0 && r.end < 8 && r.start < r.end);
    assert.ok([0,1,2].includes(r.result), 'result encoding');
    assert.ok(!events.has(r.start) && !events.has(r.end), 'duplicate events');
    events.add(r.start); events.add(r.end);
  }
  assert.equal(events.size, 8);
  return ORDERS.some(order => {
    const pos = new Map(order.map((op,i)=>[op,i]));
    for (const a of history) for (const b of history)
      if (a.end < b.start && pos.get(a.op) > pos.get(b.op)) return false;
    let state = START;
    for (const op of order) {
      const [result, next] = spec(state, op);
      if (result !== by.get(op).result) return false;
      state = next;
    }
    return state === final;
  });
}

if (!isMainThread) {
  const {shared, op} = workerData;
  const a = new Int32Array(shared);
  parentPort.on('message', ({id, mode, parallel}) => {
    const start = Atomics.add(a, 1, 1);
    if (parallel) {
      // All invocations are recorded before any contender executes.
      if (Atomics.add(a, 2, 1) === 3) Atomics.notify(a, 2, 4);
      else for (;;) {
        const arrived = Atomics.load(a, 2);
        if (arrived === 4) break;
        if (Atomics.wait(a, 2, arrived, 10000) === 'timed-out') throw Error('worker barrier timeout');
      }
    }
    const result = execute(a, op, mode);
    const end = Atomics.add(a, 1, 1);
    parentPort.postMessage({id, op, start, end, result});
  });
} else {
  const shared = new SharedArrayBuffer(12), a = new Int32Array(shared);
  const workers = [0,1,2,3].map(op=>new Worker(new URL(import.meta.url),{workerData:{shared,op}}));
  let id = 0;
  const invoke = (op, mode, parallel=false) => new Promise((resolve, reject) => {
    const w=workers[op], expected=++id;
    const timer=setTimeout(()=>{cleanup();reject(Error('worker response timeout'));},10000);
    function cleanup(){clearTimeout(timer);w.off('message',onMessage);w.off('error',onError);w.off('exit',onExit);}
    function onMessage(r){cleanup();if(r.id!==expected||r.op!==op)reject(Error('wrong worker response'));else resolve(r);}
    function onError(e){cleanup();reject(e);}
    function onExit(code){cleanup();reject(Error('worker exited '+code));}
    w.once('message',onMessage);w.once('error',onError);w.once('exit',onExit);w.postMessage({id:expected,mode,parallel});
  });
  const reset=()=>{Atomics.store(a,0,START);Atomics.store(a,1,0);Atomics.store(a,2,0);};
  const reports=[];
  try {
    for(let mode=0;mode<4;mode++){
      let serialBad=0, concurrentBad=0, overlap=0;
      for(const order of ORDERS){
        reset();const h=[];
        for(const op of order)h.push(await invoke(op,mode));
        if(!legal(h,Atomics.load(a,0)))serialBad++;
      }
      for(let k=0;k<512;k++){
        reset();const order=ORDERS[k%24];
        const h=await Promise.all(order.map(op=>invoke(op,mode,true)));
        if(h.some(x=>h.some(y=>x.op!==y.op&&x.start<y.end&&y.start<x.end)))overlap++;
        if(!legal(h,Atomics.load(a,0)))concurrentBad++;
      }
      assert.equal(overlap,512,'all concurrent rounds must overlap');
      if(mode===0)assert.equal(serialBad+concurrentBad,0);
      else assert.ok(serialBad>0,'deterministic mutation not detected');
      reports.push({mode,serial:24,concurrent:512,serialBad,concurrentBad,overlap});
    }
    console.log(JSON.stringify({scope:'HOST_REFERENCE_ONLY',operations:4,reports}));
  } finally { await Promise.all(workers.map(w=>w.terminate())); }
}
