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

// Independent bounded lease-token freshness model.
function runLeaseFreshnessModel(){
  const maxToken=3,maxGeneration=2,actions=[];
  for(let a=0;a<2;a++){
    actions.push({k:"allocate",a});
    for(let g=0;g<=maxGeneration;g++){
      actions.push({k:"free",a,g});
      for(let scope=0;scope<2;scope++){
        for(const mode of ["r","w"])actions.push({k:"acquire",a,g,scope,mode});
        for(let token=1;token<=maxToken;token++)for(const k of ["release","load","store"])actions.push({k,a,g,scope,token});
      }
    }
  }
  const initial={owner:-1,g:0,issued:0,loans:[]};
  const key=s=>JSON.stringify(s);
  const sort=l=>l.sort((a,b)=>a.token-b.token);
  function step(s,x,mutant){
    const t={...s,loans:s.loans.slice()};
    let ok=false;
    const owner=s.owner===x.a&&s.g===x.g;
    if(x.k==="allocate"&&s.owner===-1&&s.g<maxGeneration){t.owner=x.a;t.g++;ok=true;}
    if(x.k==="free"&&owner&&s.loans.length===0){t.owner=-1;ok=true;}
    if(x.k==="acquire"&&owner&&s.loans.length<2&&
       (x.mode==="r"?!s.loans.some(l=>l.mode==="w"):s.loans.length===0)&&
       (s.issued<maxToken||mutant==="wrap-token")){
      const token=mutant==="reuse-released"?(s.loans.some(l=>l.token===1)?2:1):s.issued%maxToken+1;
      t.issued=token;
      t.loans=sort([...t.loans,{token,a:x.a,g:x.g,scope:x.scope,mode:x.mode}]);ok=true;
    }
    if(["release","load","store"].includes(x.k)){
      const i=s.loans.findIndex(l=>(l.token===x.token||mutant==="ignore-token")&&
        (l.a===x.a||mutant==="ignore-actor")&&(l.g===x.g||mutant==="ignore-generation")&&
        (l.scope===x.scope||mutant==="ignore-scope"));
      if(i>=0&&(x.k!=="store"||s.loans[i].mode==="w"||mutant==="read-store")){
        ok=true;if(x.k==="release")t.loans.splice(i,1);
      }
      if(mutant==="denial-mutates"&&!ok&&x.k==="release"&&t.loans.length)t.loans.pop();
    }
    return {t,ok};
  }
  function check(s,x,{t,ok}){
    if(!ok&&key(t)!==key(s))return "denial mutated state";
    if(t.issued<s.issued||t.issued>maxToken)return "token counter regressed or wrapped";
    if(t.loans.some(l=>l.a!==t.owner||l.g!==t.g)||new Set(t.loans.map(l=>l.token)).size!==t.loans.length)return "invalid active loans";
    if(t.loans.some(l=>l.mode==="w")&&t.loans.length!==1)return "writer alias";
    if(ok&&x.k==="acquire"&&(t.issued!==s.issued+1||s.issued>=maxToken||!t.loans.some(l=>l.token===t.issued)))return "non-fresh token issued";
    if(ok&&["release","load","store"].includes(x.k)){
      const l=s.loans.find(l=>l.token===x.token);
      if(!l||l.a!==x.a||l.g!==x.g||l.scope!==x.scope)return "stale or foreign authority accepted";
      if(x.k==="store"&&l.mode!=="w")return "read loan write";
      if(x.k==="release"&&(t.loans.length!==s.loans.length-1||t.loans.some(z=>z.token===x.token)))return "invalid release";
    }
    return null;
  }
  function explore(mutant){
    const seen=new Set([key(initial)]),q=[{s:initial,trace:[]}],allow={},deny={};
    let transitions=0,exhaustion=0,staleWhileLive=0,foreignScope=0;
    for(let i=0;i<q.length;i++){
      const {s,trace}=q[i];
      for(const x of actions){
        const r=step(s,x,mutant);transitions++;
        const err=check(s,x,r);
        if(err)return {error:err,trace:[...trace,x]};
        const counts=r.ok?allow:deny;counts[x.k]=(counts[x.k]||0)+1;
        if(!r.ok&&x.k==="acquire"&&s.issued===maxToken&&s.owner===x.a&&s.g===x.g&&s.loans.length===0)exhaustion++;
        if(!r.ok&&x.k==="release"&&s.owner===x.a&&s.g===x.g&&x.token<s.issued&&s.loans.some(l=>l.scope===x.scope)&&!s.loans.some(l=>l.token===x.token))staleWhileLive++;
        if(!r.ok&&x.k==="release"&&s.loans.some(l=>l.token===x.token&&l.a===x.a&&l.g===x.g&&l.scope!==x.scope))foreignScope++;
        const k=key(r.t);if(!seen.has(k)){seen.add(k);q.push({s:r.t,trace:[...trace,x]});}
      }
    }
    return {states:seen.size,transitions,allow,deny,exhaustion,staleWhileLive,foreignScope};
  }
  const baseline=explore("");
  if(baseline.error||!baseline.exhaustion||!baseline.staleWhileLive||!baseline.foreignScope)throw Error(JSON.stringify(baseline));
  for(const k of ["allocate","free","acquire","release","load","store"])if(!baseline.allow[k]||!baseline.deny[k])throw Error("vacuous "+k);
  const mutants={};
  for(const m of ["wrap-token","reuse-released","ignore-token","ignore-actor","ignore-generation","ignore-scope","read-store","denial-mutates"]){const r=explore(m);if(!r.error)throw Error("surviving "+m);mutants[m]=r;}
  return {baseline,mutants};
}
console.log(JSON.stringify(runLeaseFreshnessModel(), null, 2));

// Reduced-width geometry implementation versus independent exact-integer oracle.
function runCheckedGeometryModel(){
  const alignments=[0,1,2,3,4,8,16], max=15, limit=max+1;
  const mutants=["wrap-allocation-end","wrap-access-end","offset-only-alignment","zero-width","one-past","non-power-of-two"];
  const witnesses={};let checked=0,accepted=0;
  function admit(base,len,off,width,align,m){
    if(len===0||(!width&&m!=="zero-width")||!align)return false;
    if(m!=="non-power-of-two"&&!(align>0&&(align&(align-1))===0))return false;
    if(m==="wrap-allocation-end"){if((base+len)%limit>limit)return false;}
    else if(len>limit-base)return false;
    if(m==="wrap-access-end"){if((off+width)%limit>len)return false;}
    else if(m==="one-past"){if(width>len||off>len-width+1)return false;}
    else if(width>len||off>len-width)return false;
    const start=base+off;
    return (m==="offset-only-alignment"?off:start)%align===0;
  }
  function oracle(base,len,off,width,align){
    const B=BigInt(base),L=BigInt(len),O=BigInt(off),W=BigInt(width),A=BigInt(align);
    if(L<=0n||W<=0n||![1n,2n,4n,8n,16n].includes(A))return false;
    const end=B+L,start=B+O,last=start+W-1n;
    return end<=16n&&start>=B&&last>=start&&last<end&&start%A===0n;
  }
  for(let base=0;base<=max;base++)for(let len=0;len<=max;len++)for(let off=0;off<=max;off++)for(let width=0;width<=max;width++)for(const align of alignments){
    const expected=oracle(base,len,off,width,align),actual=admit(base,len,off,width,align,"");checked++;
    if(actual!==expected)throw Error(JSON.stringify({base,len,off,width,align,expected,actual}));
    if(actual)accepted++;
    for(const m of mutants)if(!witnesses[m]&&admit(base,len,off,width,align,m)!==expected)witnesses[m]={base,len,off,width,align,expected,actual:!expected};
  }
  if(!accepted||accepted===checked||Object.keys(witnesses).length!==mutants.length)throw Error("vacuous geometry model");
  return {addressBits:4,checked,accepted,denied:checked-accepted,witnesses};
}
console.log(JSON.stringify(runCheckedGeometryModel(), null, 2));
