// Conservative one-slot signer continuity reference, not a rotation protocol.
function verifyRotation(){
 const initial={generation:1,decisions:[0,0,0],keys:[1,1,1]};
 const key=s=>JSON.stringify(s);
 function explore(reset){
  const q=[{s:initial,trace:[]}],seen=new Set([key(initial)]);
  let edges=0,rotations=0;
  for(let i=0;i<q.length;i++){
   const {s,trace}=q[i];
   function step(t,a){edges++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,a]});}}
   // Decisions are bit masks of previously released bindings, retained by recipients.
   if(s.decisions.filter(x=>x&1).length>=2&&s.decisions.filter(x=>x&2).length>=2)return {safe:false,states:seen.size,edges,witness:trace};
   for(let m=0;m<3;m++)for(const b of [1,2]){
    const old=s.keys[m]===s.generation?s.decisions[m]:0;
    // Correct rule: persistent member/index lock survives key generation changes.
    const locked=reset?old:s.decisions[m];
    if(locked!==0&&locked!==b)continue;
    const decisions=s.decisions.slice(),keys=s.keys.slice();decisions[m]|=b;keys[m]=s.generation;
    step({...s,decisions,keys},["sign",m,b,s.generation]);
   }
   if(s.generation<3){step({...s,generation:s.generation+1},["rotate",s.generation+1]);rotations++;}
  }
  return {safe:true,states:seen.size,edges,rotations};
 }
 const correct=explore(false),mutant=explore(true);
 if(!correct.safe||mutant.safe)throw Error("unexpected verification result");
 return {status:"PASS",correct,mutant,scope:"one log slot, three fixed logical voters, three trusted key generations; old signatures retained; no rotation authorization, cryptographic or distributed proof"};
}
console.log(JSON.stringify(verifyRotation()));
