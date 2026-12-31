// Bounded two-reserver CAS model, not a runtime/weak-memory proof.
// Independent sequential oracle checks completed histories and real-time order.
const MAX_VERSION=3;
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
function sequential(initial,requests,order){
 let ledger=initial.ledger,version=initial.version;
 const results=[null,null];
 for(const i of order){
  const ok=version<MAX_VERSION && requests[i]<=initial.cap-ledger;
  results[i]=ok?"admit":"deny";
  if(ok){ledger+=requests[i];version++;}
 }
 return {ledger,version,results};
}
function linearizable(initial,requests,state){
 for(const order of [[0,1],[1,0]]){
  if(state.ops[order[1]].end<state.ops[order[0]].start)continue;
  const s=sequential(initial,requests,order);
  if(s.ledger===state.ledger&&s.version===state.version&&s.results.every((v,i)=>v===state.ops[i].result))return true;
 }
 return false;
}
function explore(initial,requests,mutant="none"){
 let complete=0,steps=0,bad=0,retries=0;
 const start={...initial,ops:[{phase:"read"},{phase:"read"}]};
 function walk(state,time){
  check(time<16,"unexpected nontermination");
  if(state.ops.every(o=>o.phase==="done")){
   complete++;
   if(!linearizable(initial,requests,state))bad++;
   return;
  }
  for(let i=0;i<2;i++){
   const o=state.ops[i];if(o.phase==="done")continue;
   const s={...state,ops:state.ops.map(x=>({...x}))},n=s.ops[i],req=requests[i];
   steps++;
   if(o.phase==="read"){
    n.start=o.start??time;
    const noVersion=state.version===MAX_VERSION&&mutant!=="wrap";
    const noQuota=req>state.cap-state.ledger&&mutant!=="ignore-cap";
    if(noVersion||noQuota){n.phase="done";n.result="deny";n.end=time;}
    else{n.phase="cas";n.seen=state.version;n.charge=state.ledger;}
   }else{
    if(o.seen!==state.version&&mutant!=="ignore-version"){
     n.phase="read";retries++;
    }else{
     s.ledger=o.charge+req;s.version=(state.version+1)%(MAX_VERSION+1);
     n.phase="done";n.result="admit";n.end=time;
    }
   }
   if(mutant==="none")check(s.ledger>=0&&s.ledger<=s.cap&&s.version>=state.version&&s.version<=MAX_VERSION,"state invariant");
   walk(s,time+1);
  }
 }
 walk(start,0);return {complete,steps,bad,retries};
}
let cases=0,histories=0,transitions=0,retries=0;
const mutants={"ignore-version":0,"ignore-cap":0,"wrap":0};
for(let cap=0;cap<=4;cap++)for(let ledger=0;ledger<=cap;ledger++)for(let version=0;version<=MAX_VERSION;version++)for(let a=1;a<=5;a++)for(let b=1;b<=5;b++){
 const initial={cap,ledger,version},requests=[a,b];
 const x=explore(initial,requests);
 check(x.bad===0,"nonlinearizable correct history");
 cases++;histories+=x.complete;transitions+=x.steps;retries+=x.retries;
 for(const m of Object.keys(mutants))mutants[m]+=explore(initial,requests,m).bad;
}
check(cases===1500,"case census");
check(retries>0,"CAS retry not exercised");
for(const [m,n] of Object.entries(mutants))check(n>0,"undetected mutant "+m);
console.log(JSON.stringify({cases,histories,transitions,retries,mutants,scope:"two-reserver bounded sequential-consistency model only"}));
