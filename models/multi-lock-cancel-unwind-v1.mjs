// MODEL_ONLY: two tasks, two ordered exclusive locks, two generations per task.
// Atomic transitions; conditional cleanup progress only, not scheduler fairness or runtime proof.
function exploreLocks(mutant="none"){
 const init=()=>({tasks:[{g:1,phase:0,stack:[]},{g:1,phase:0,stack:[]}],owners:[-1,-1]});
 const actions=[];for(let t=0;t<2;t++)for(let g=1;g<=2;g++){for(let lock=0;lock<2;lock++)for(const kind of ["acquire","release"])actions.push({t,g,kind,lock});for(const kind of ["cancel","cleanup","finish","restart"])actions.push({t,g,kind});}
 const key=s=>JSON.stringify(s);
 const copy=s=>JSON.parse(key(s));
 const top=a=>a[a.length-1];
 function step(s,a){
  const n=copy(s),t=n.tasks[a.t],before=s.tasks[a.t];
  if(a.g!==t.g&&mutant!=="stale-ticket")return n;
  switch(a.kind){
   case "acquire":
    if((t.phase===0||(mutant==="late-acquire"&&t.phase===1))&&n.owners[a.lock]===-1&&(mutant==="reverse-order"||!t.stack.length||top(t.stack)<a.lock)){t.stack.push(a.lock);n.owners[a.lock]=a.t;}break;
   case "release":
    if(t.phase!==2&&t.stack.length&&top(t.stack)===a.lock){t.stack.pop();n.owners[a.lock]=-1;}
    else if(mutant==="peer-release"&&n.owners[a.lock]===1-a.t)n.owners[a.lock]=-1;
    break;
   case "cancel":if(t.phase===0)t.phase=1;break;
   case "cleanup":
    if(t.phase===1){
     if(mutant==="early-terminal"){t.phase=2;break;}
     if(t.stack.length){const v=mutant==="wrong-unwind"?t.stack.shift():t.stack.pop();n.owners[v]=-1;}
     else if(mutant!=="stalled-cleanup")t.phase=2;
    }break;
   case "finish":if(t.phase===0&&t.stack.length===0)t.phase=2;break;
   case "restart":if(t.phase===2&&t.g<2)n.tasks[a.t]={g:t.g+1,phase:0,stack:[]};break;
  }
  return n;
 }
 function check(s,a,n){
  const before=s.tasks[a.t],after=n.tasks[a.t],peer=1-a.t;
  const changed=key(s)!==key(n);
  if(a.g!==before.g&&changed)return "stale-ticket";
  if(key(s.tasks[peer])!==key(n.tasks[peer]))return "peer-state";
  if(s.owners.some((v,i)=>v===peer&&n.owners[i]!==peer))return "peer-lock";
  for(let t=0;t<2;t++){
   const q=n.tasks[t];
   if(q.phase===2&&q.stack.length)return "terminal-debt";
   if(q.stack.some((v,i)=>i>0&&q.stack[i-1]>=v))return "lock-order";
   for(let i=0;i<2;i++)if(q.stack.includes(i)!==(n.owners[i]===t))return "ownership-accounting";
  }
  if(before.phase!==0&&a.kind==="acquire"&&changed)return "late-acquire";
  if(before.g===after.g&&after.phase<before.phase)return "phase-regression";
  if(before.g!==after.g&&(before.phase!==2||after.g!==before.g+1||after.phase!==0||after.stack.length))return "restart-fence";
  if(a.kind==="cancel"&&changed&&key(before.stack)!==key(after.stack))return "cancel-retains";
  if(a.kind==="cleanup"&&a.g===before.g&&before.phase===1){
   if(before.stack.length){if(after.phase!==1||key(after.stack)!==key(before.stack.slice(0,-1)))return "unwind-order";}
   else if(after.phase!==2)return "cleanup-progress";
   const rank=q=>q.phase===1?q.stack.length+1:0;
   if(rank(after)>=rank(before))return "cleanup-rank";
  }
  return null;
 }
 const first=init(),q=[{s:first,trace:[]}],seen=new Set([key(first)]);let transitions=0,changes=0;const phases=new Set();
 for(let i=0;i<q.length;i++){
  const {s,trace}=q[i];phases.add(s.tasks.map(t=>t.g+":"+t.phase).join("|"));
  for(const a of actions){
   const n=step(s,a);transitions++;const v=check(s,a,n);
   if(v)return {mutant,violation:v,trace:[...trace,a],states:seen.size,transitions};
   const nk=key(n);if(nk!==key(s))changes++;if(!seen.has(nk)){seen.add(nk);q.push({s:n,trace:[...trace,a]});}
  }
 }
 return {mutant,states:seen.size,transitions,changes,phasePairs:phases.size,violation:null};
}
const modes=["stale-ticket","late-acquire","reverse-order","peer-release","early-terminal","wrong-unwind","stalled-cleanup"],baseline=exploreLocks(),controls=modes.map(exploreLocks);
const expected=["stale-ticket","late-acquire","lock-order","peer-lock","terminal-debt","unwind-order","cleanup-progress"];
if(baseline.violation||baseline.states!==212||baseline.transitions!==6784||baseline.changes!==772||baseline.phasePairs!==36||controls.some((x,i)=>x.violation!==expected[i]))throw Error("multi-lock model expectation failed");
console.log(JSON.stringify({tier:"MODEL_ONLY",baseline,controls}));
