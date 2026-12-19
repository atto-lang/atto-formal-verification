// Finite integer-domain oracle; callbacks are trusted, total model predicates. A bounded result is not a general theorem. Links: atto-spec#424 and #523.
// Run with Node.js: node models/reference-v1.mjs
function verifyContract(lo,hi,budget,pre,post){
 if(!Number.isSafeInteger(lo)||!Number.isSafeInteger(hi)||lo>hi||!Number.isSafeInteger(budget)||budget<1||budget>100000||typeof pre!=="function"||typeof post!=="function")throw Error("invalid domain/budget");
 let checked=0,visited=0;
 for(let n=BigInt(lo);n<=BigInt(hi);n++){
  if(visited===budget)return {status:"unknown",visited,checked};
  visited++;
  const x=Number(n),eligible=pre(x);
  if(typeof eligible!=="boolean")throw Error("nonboolean precondition");
  if(!eligible)continue;
  checked++;const ok=post(x);
  if(typeof ok!=="boolean")throw Error("nonboolean postcondition");
  if(!ok)return {status:"counterexample",witness:x,visited,checked};
 }
 return {status:checked?"bounded_verified":"vacuous",visited,checked};
}
function formalTest(){
 const assert=(ok,m)=>{if(!ok)throw Error(m)};
 let r=verifyContract(-128,127,256,x=>x<127,x=>x+1<=127);assert(r.status==="bounded_verified"&&r.checked===255,"range contract");
 r=verifyContract(-128,127,256,()=>true,x=>x+1<=127);assert(r.status==="counterexample"&&r.witness===127,"overflow witness");
 r=verifyContract(-128,127,256,()=>false,()=>false);assert(r.status==="vacuous","vacuity");
 r=verifyContract(-128,127,5,()=>false,()=>true);assert(r.status==="unknown"&&r.visited===5,"budget includes rejected preconditions");
 r=verifyContract(Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,1,()=>true,()=>true);assert(r.status==="bounded_verified","safe integer endpoint");
 let rejected=0;for(const args of [[1,0,1,()=>true,()=>true],[0,1,0,()=>true,()=>true],[0,1,2,()=>1,()=>true],[0,1,2,()=>true,()=>1]])try{verifyContract(...args)}catch{rejected++}
 assert(rejected===4,"invalid models");return 9;
}
console.log(JSON.stringify({cases:formalTest(),evidence:'finite_host_model_only'}));

// SMT-LIB QF_LIA generator; separate precondition feasibility and violation query. Solver not executed.
function checkedAddVC(bits,lo,hi,delta){
 if(!Number.isInteger(bits)||bits<2||bits>64)throw Error("invalid signed width");
 const parse=s=>{if(typeof s!=="string"||s.length>21||! /^-?(0|[1-9][0-9]*)$/.test(s)||s==="-0")throw Error("canonical integer");return BigInt(s)};
 const l=parse(lo),h=parse(hi),d=parse(delta),min=-(1n<<BigInt(bits-1)),max=(1n<<BigInt(bits-1))-1n;
 if(l<min||l>max||h<min||h>max||d<min||d>max)throw Error("outside signed domain");
 const lit=x=>x<0n?`(- ${-x})`:String(x);
 const pre=`(and (<= ${lit(l)} x) (<= x ${lit(h)}))`,sum=`(+ x ${lit(d)})`;
 const smt=`(set-logic QF_LIA)\n(declare-const x Int)\n(assert ${pre})\n(check-sat)\n(push 1)\n(assert (or (< ${sum} ${lit(min)}) (> ${sum} ${lit(max)})))\n(check-sat)\n(pop 1)\n`;
 const status=l>h?"vacuous":l+d<min||h+d>max?"counterexample":"interval_verified";
 const witness=status==="counterexample"?String(l+d<min?l:h):null;
 return {smt,status,witness};
}
function vcTests(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 let n=0;for(let lo=-8;lo<=7;lo++)for(let hi=-8;hi<=7;hi++)for(let d=-8;d<=7;d++){
  const r=checkedAddVC(4,String(lo),String(hi),String(d));
  const eligible=Array.from({length:16},(_,i)=>i-8).filter(x=>lo<=x&&x<=hi);
  const bad=eligible.filter(x=>x+d< -8||x+d>7);
  check(r.status===(!eligible.length?"vacuous":bad.length?"counterexample":"interval_verified"),"enumeration agreement");
  if(bad.length)check(bad.includes(Number(r.witness)),"witness");n++;
 }
 const r=checkedAddVC(64,"9223372036854775807","9223372036854775807","1");check(r.status==="counterexample"&&r.smt.includes("9223372036854775807"),"exact i64 boundary");
 check(checkedAddVC(64,"-9223372036854775808","-9223372036854775808","-1").status==="counterexample","i64 min");
 let rejects=0;for(const a of [[1,"0","1","1"],[4,"-9","1","0"],[4,"0","1","0)"],[4,"-0","1","0"]])try{checkedAddVC(...a)}catch{rejects++}check(rejects===4,"invalid inputs");
 return {comparisons:n,extra:6};
}
console.log(JSON.stringify({cases:vcTests(),evidence:'finite_host_model_only'}));

// Exact finite signed-domain checked multiplication model. For constant d,
// x*d is monotone (possibly decreasing), so extrema lie at interval endpoints.
// This is a reference calculation, not a solver or compiler proof.
function checkedMulInterval(bits,lo,hi,delta){
 if(!Number.isInteger(bits)||bits<2||bits>64)throw Error("invalid signed width");
 const parse=s=>{if(typeof s!=="string"||s.length>21||! /^-?(0|[1-9][0-9]*)$/.test(s)||s==="-0")throw Error("canonical integer");return BigInt(s)};
 const l=parse(lo),h=parse(hi),d=parse(delta),min=-(1n<<BigInt(bits-1)),max=(1n<<BigInt(bits-1))-1n;
 if([l,h,d].some(v=>v<min||v>max))throw Error("outside signed domain");
 if(l>h)return {status:"vacuous",witness:null};
 for(const x of [l,h])if(x*d<min||x*d>max)return {status:"counterexample",witness:String(x)};
 return {status:"interval_verified",witness:null};
}
function mulTests(){
 const check=(ok,m)=>{if(!ok)throw Error(m)};let comparisons=0;
 for(let l=-8;l<=7;l++)for(let h=-8;h<=7;h++)for(let d=-8;d<=7;d++){
  const r=checkedMulInterval(4,String(l),String(h),String(d));
  const bad=[];for(let x=l;x<=h;x++)if(x*d< -8||x*d>7)bad.push(x);
  check(r.status===(l>h?"vacuous":bad.length?"counterexample":"interval_verified"),"interval/enumeration mismatch");
  check(bad.length?bad.includes(Number(r.witness)):r.witness===null,"invalid witness");
  comparisons++;
 }
 check(checkedMulInterval(64,"-9223372036854775808","-9223372036854775808","-1").status==="counterexample","MIN times -1");
 check(checkedMulInterval(64,"-9223372036854775808","9223372036854775807","0").status==="interval_verified","zero multiplier");
 check(checkedMulInterval(64,"9223372036854775807","9223372036854775807","2").status==="counterexample","MAX times 2");
 let rejected=0;for(const a of [[1,"0","0","0"],[4,"-9","0","1"],[4,"0","0","-0"],[4,"0","1","1)"]])try{checkedMulInterval(...a)}catch{rejected++}
 check(rejected===4,"invalid domains");return {comparisons,extra:7};
}
console.log(JSON.stringify({checked_multiplication:mulTests(),evidence:"finite_host_model_only"}));

// Proposed compiler-facing obligation envelope; site is a label, not an authenticated source binding.
// Solver text reconciliation assumes an independently authenticated run; not a proof certificate.
function compileObligation(o){
 const keys=["version","kind","site","bits","lo","hi","delta"];
 if(!o||typeof o!=="object"||Array.isArray(o)||Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))throw Error("obligation shape");
 if(o.version!==1||!["checked_signed_add","checked_signed_mul"].includes(o.kind)||typeof o.site!=="string"||! /^[A-Za-z0-9_.:-]{1,128}$/.test(o.site))throw Error("obligation identity");
 const build=o.kind==="checked_signed_add"?checkedAddVC:checkedMulVC;
 return {site:o.site,kind:o.kind,...build(o.bits,o.lo,o.hi,o.delta)};
}
function reconcileSolver(o,stdout){
 const model=compileObligation(o);
 if(typeof stdout!=="string"||stdout.length>1024)return {status:"invalid_solver_output"};
 const words=stdout.trim().split(/\s+/);
 if(words.length!==2||words.some(w=>!["sat","unsat","unknown"].includes(w)))return {status:"invalid_solver_output"};
 if(words.includes("unknown"))return {status:"unknown"};
 const pair=words.join(" ");
 const expected={vacuous:"unsat unsat",counterexample:"sat sat",interval_verified:"sat unsat"}[model.status];
 if(pair!==expected)return {status:"disagreement"};
 return {status:model.status==="interval_verified"?"solver_agrees":model.status,site:model.site,witness:model.witness};
}
function obligationTests(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 const o={version:1,kind:"checked_signed_add",site:"main.bb0.i1",bits:8,lo:"-128",hi:"126",delta:"1"};
 const samples=[[o,"sat unsat","solver_agrees"],[{...o,hi:"127"},"sat sat","counterexample"],[{...o,lo:"1",hi:"0"},"unsat unsat","vacuous"],[o,"sat unknown","unknown"],[o,"sat sat","disagreement"],[o,"unsat sat","disagreement"],[o,"sat unsat\n(error bad)","invalid_solver_output"],[o,"sat","invalid_solver_output"],[o,"sat unsat sat","invalid_solver_output"]];
 for(const [x,s,w] of samples)check(reconcileSolver(x,s).status===w,"solver classification");
 let rejects=0;for(const x of [{...o,extra:true},{...o,site:"\n"},{...o,version:2},{...o,kind:"unchecked_add"},{...o,delta:1}])try{compileObligation(x)}catch{rejects++}check(rejects===5,"strict shape");
 return 14;
}
console.log(JSON.stringify({cases:obligationTests(),evidence:'finite_host_model_only'}));

// Constant multiplication is linear integer arithmetic; a variable-by-variable
// product is deliberately outside this QF_LIA envelope.
function checkedMulVC(bits,lo,hi,delta){
 const result=checkedMulInterval(bits,lo,hi,delta);
 const lit=x=>{const n=BigInt(x);return n<0n?"(- "+(-n)+")":String(n)};
 const min=-(1n<<BigInt(bits-1)),max=(1n<<BigInt(bits-1))-1n;
 const pre="(and (<= "+lit(lo)+" x) (<= x "+lit(hi)+"))";
 const product="(* "+lit(delta)+" x)";
 const smt="(set-logic QF_LIA)\n(declare-const x Int)\n(assert "+pre+")\n(check-sat)\n(push 1)\n(assert (or (< "+product+" "+lit(min)+") (> "+product+" "+lit(max)+")))\n(check-sat)\n(pop 1)\n";
 return {...result,smt};
}
function mulObligationTests(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 const base={version:1,kind:"checked_signed_mul",site:"main.bb0.i2",bits:8,lo:"-64",hi:"63",delta:"2"};
 const samples=[
  [base,"sat unsat","solver_agrees"],
  [{...base,hi:"64"},"sat sat","counterexample"],
  [{...base,lo:"-128",hi:"127",delta:"0"},"sat unsat","solver_agrees"],
  [{...base,lo:"-128",delta:"-1"},"sat sat","counterexample"],
  [{...base,lo:"1",hi:"0"},"unsat unsat","vacuous"],
  [base,"sat unknown","unknown"],[base,"sat sat","disagreement"],
  [base,"sat unsat\n(error bad)","invalid_solver_output"]
 ];
 for(const [o,reply,want] of samples)check(reconcileSolver(o,reply).status===want,"mul solver classification");
 const vc=compileObligation({...base,delta:"-2"});
 check(vc.smt.includes("(* (- 2) x)"),"negative coefficient");
 const max=compileObligation({...base,bits:64,lo:"9223372036854775807",hi:"9223372036854775807",delta:"2"});
 check(max.status==="counterexample"&&max.witness==="9223372036854775807","exact max");
 let rejected=0;for(const delta of ["-0","1)","128"])try{compileObligation({...base,delta})}catch{rejected++}
 check(rejected===3,"invalid coefficient");
 return 13;
}
console.log(JSON.stringify({checked_mul_obligations:mulObligationTests(),evidence:"finite_host_model_only"}));
