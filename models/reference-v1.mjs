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
