// MODEL_ONLY: two lease tokens per generation, three non-recycling generations.
// Abstract atomic transitions; no physical memory or runtime adapter.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const MAX=3, initial={g:1,p:'open',used:0,active:0};
const events=[{op:'fence'},{op:'reclaim'},{op:'reopen'}];
for(let g=1;g<=MAX;g++)for(let id=0;id<2;id++)for(const op of ['acquire','release'])events.push({op,g,id});
const key=s=>`${s.g}/${s.p}/${s.used}/${s.active}`;
function step(s,e,mutant=0){
 const n={...s}, bit=1<<e.id;
 switch(e.op){
 case 'acquire': if((s.p==='open'||mutant===1)&&(s.g===e.g||mutant===2)&&!(s.used&bit)){n.used|=bit;n.active|=bit;return [true,n]} break;
 case 'release': if((s.g===e.g||mutant===3)&&(s.active&bit)){n.active&=~bit;if(mutant===4)n.used&=~bit;return [true,n]} break;
 case 'fence': if(s.p==='open'){n.p='fenced';return [true,n]} break;
 case 'reclaim': if(s.p==='fenced'&&(!s.active||mutant===5)){n.p='reclaimed';return [true,n]} break;
 case 'reopen': if(s.p==='reclaimed'&&(s.g<MAX||mutant===6)){n.g=s.g===MAX?1:s.g+1;n.p='open';n.used=0;n.active=0;return [true,n]} break;
 } return [false,n];
}
// Independent set-based oracle; computes each transition without bit arithmetic.
function oracle(s,e){
 const used=new Set([0,1].filter(i=>s.used&(1<<i))), active=new Set([0,1].filter(i=>s.active&(1<<i)));
 let g=s.g,p=s.p,ok=false;
 if(e.op==='acquire'&&p==='open'&&e.g===g&&!used.has(e.id)){used.add(e.id);active.add(e.id);ok=true}
 else if(e.op==='release'&&e.g===g&&active.delete(e.id)){ok=true}
 else if(e.op==='fence'&&p==='open'){p='fenced';ok=true}
 else if(e.op==='reclaim'&&p==='fenced'&&active.size===0){p='reclaimed';ok=true}
 else if(e.op==='reopen'&&p==='reclaimed'&&g<MAX){g++;p='open';used.clear();active.clear();ok=true}
 const encode=x=>[...x].reduce((a,i)=>a+2**i,0);
 return [ok,{g,p,used:encode(used),active:encode(active)}];
}
const states=new Map([[key(initial),{s:initial,path:[]}]]), queue=[initial], witnesses=Array(6).fill(null), mismatches=Array(6).fill(0);
let transitions=0,accepted=0;
const vectors=[],outputs=[];
const phases=['open','fenced','reclaimed'],ops=['acquire','release','fence','reclaim','reopen'];
while(queue.length){const s=queue.shift(),path=states.get(key(s)).path;
 for(const e of events){const [ok,n]=step(s,e),expected=oracle(s,e);assert.deepEqual([ok,n],expected);transitions++;accepted+=Number(ok);
 vectors.push([s.g,phases.indexOf(s.p),s.used,s.active,ops.indexOf(e.op),e.g??0,e.id??0].join(" "));
 outputs.push([Number(ok),n.g,phases.indexOf(n.p),n.used,n.active].join(" "));
 assert((n.active&~n.used)===0);assert(n.g>=s.g&&n.g<=MAX);
 if(!ok)assert.deepEqual(n,s);
 if(n.p==='reclaimed')assert.equal(n.active,0);
 if(ok&&e.op==='acquire'){assert.equal(s.p,'open');assert.equal(s.g,e.g)}
 if(ok&&e.op==='release')assert.equal(s.g,e.g);
 for(let m=1;m<=6;m++){const [mok,mn]=step(s,e,m);if(mok!==ok||key(mn)!==key(n)){mismatches[m-1]++;witnesses[m-1]??=[...path,e]}}
 if(!states.has(key(n))){states.set(key(n),{s:n,path:[...path,e]});queue.push(n)}
 }}
assert(witnesses.every(Boolean));
// Replay every minimal witness against the mutant from initial state; must diverge.
for(let m=1;m<=6;m++){let a=initial,b=initial,diff=false;for(const e of witnesses[m-1]){const [ao,an]=step(a,e),[bo,bn]=step(b,e,m);if(ao!==bo||key(an)!==key(bn))diff=true;a=an;b=bn}assert(diff)}
if(process.argv.length===4){fs.writeFileSync(process.argv[2],vectors.join("\n")+"\n");fs.writeFileSync(process.argv[3],outputs.join("\n")+"\n")}
console.log(JSON.stringify({scope:'MODEL_ONLY',states:states.size,events:events.length,transitions,accepted,rejected:transitions-accepted,mutationComparisons:transitions*6,mismatches,witnesses},null,2));
