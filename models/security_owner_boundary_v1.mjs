// Bounded independent transition model; not compiler implementation evidence.
function runSecurityModel() {
  const actions=[];
  for(let a=0;a<2;a++){
    actions.push({k:"alloc",a});
    for(let g=0;g<=2;g++){
      for(const k of ["free","raw"]) actions.push({k,a,g});
      for(let i=0;i<2;i++) for(const k of ["read","write","load","store","release"]) actions.push({k,a,g,i});
    }
  }
  const initial={owner:-1,g:0,l:[null,null]};
  const key=s=>JSON.stringify(s);
  function step(s,x,m){
    const t={owner:s.owner,g:s.g,l:s.l.slice()};
    const valid=s.owner!==-1 && (s.owner===x.a || m==="foreign-acquire" && ["read","write"].includes(x.k)) && (s.g===x.g || m==="stale-acquire" && ["read","write"].includes(x.k));
    const count=s.l.filter(Boolean).length;
    const loan=s.l[x.i];
    let ok=false;
    switch(x.k){
      case "alloc": if(s.owner===-1 && s.g<2){t.owner=x.a;t.g++;ok=true;}break;
      case "free": if(valid && (!count || m==="free-live")){t.owner=-1;ok=true;}break;
      case "raw": ok=valid && (x.a===0 || m==="untrusted-raw") && !count;break;
      case "read": case "write":
        if(valid && !loan && (x.k==="read" ? !s.l.some(l=>l?.m==="write") : !count || m==="writer-with-reader")){
          t.l[x.i]={a:x.a,g:x.g,m:x.k};ok=true;
        }break;
      case "load": case "store": case "release":
        if(valid && loan && loan.g===x.g && (loan.a===x.a || m==="foreign-release" && x.k==="release") && (x.k!=="store" || loan.m==="write" || m==="store-read")){
          ok=true;if(x.k==="release")t.l[x.i]=null;
        }break;
    }
    return {t,ok};
  }
  function violation(s,x,r){
    const {t,ok}=r;
    if(!ok && key(s)!==key(t))return "denial changes state";
    const live=t.l.filter(Boolean);
    if(live.some(l=>t.owner<0||l.a!==t.owner||l.g!==t.g))return "loan outlives allocation or crosses authority/generation";
    if(live.some(l=>l.m==="write") && live.length!==1)return "writer aliases another loan";
    if(ok && x.k==="raw" && x.a!==0)return "untrusted raw access";
    if(ok && x.k==="store" && s.l[x.i]?.m!=="write")return "write through read loan";
    if(ok && x.k==="release" && s.l[x.i]?.a!==x.a)return "foreign release";
    if(ok && x.k==="free" && s.l.some(Boolean))return "free while borrowed";
    if(ok && x.k!=="alloc" && (s.owner!==x.a || s.g!==x.g))return "foreign or stale authority";
    if(t.g<s.g || t.g>2)return "generation wrap";
    return null;
  }
  function explore(m){
    const seen=new Set([key(initial)]), q=[{s:initial,trace:[]}], allowed={},denied={};let transitions=0;
    for(let cursor=0;cursor<q.length;cursor++){
      const {s,trace}=q[cursor];
      for(const x of actions){
        transitions++;const r=step(s,x,m),error=violation(s,x,r);
        const counts=r.ok?allowed:denied;counts[x.k]=(counts[x.k]||0)+1;
        if(error)return {error,trace:[...trace,x],states:seen.size,transitions};
        const k=key(r.t);if(!seen.has(k)){seen.add(k);q.push({s:r.t,trace:[...trace,x]});}
      }
    }
    return {states:seen.size,transitions,allowed,denied};
  }
  const baseline=explore("");
  if(baseline.error)throw Error(JSON.stringify(baseline));
  for(const k of ["alloc","free","raw","read","write","load","store","release"])if(!baseline.allowed[k]||!baseline.denied[k])throw Error("vacuous "+k);
  const mutants={};for(const m of ["foreign-acquire","stale-acquire","free-live","untrusted-raw","writer-with-reader","store-read"]){const r=explore(m);if(!r.error)throw Error("surviving mutant "+m);mutants[m]=r;}
  return {baseline,mutants};
}
console.log(JSON.stringify(runSecurityModel(), null, 2));
