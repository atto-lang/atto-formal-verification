// Finite topology admission reference; not a production runtime proof.
function verifyTopology(){
  const N=5, ABSENT=-2, ROOT=-1;
  function valid(p){
    if(p[0]!==ROOT)return false;
    for(let i=1;i<N;i++){
      if(p[i]===ABSENT)continue;
      let cur=i,seen=new Set();
      while(cur!==0){
        if(cur<=0||cur>=N||seen.has(cur)||p[cur]<0)return false;
        seen.add(cur);cur=p[cur];
      }
    }
    return true;
  }
  function depth(p,i){let d=0;while(i!==0){i=p[i];d++;}return d;}
  function admit(p,child,parent,fresh,fail,mutation=0){
    const ok=(child===0?mutation===1:(mutation===2||p[child]===ABSENT))&&(mutation===3||p[parent]!==ABSENT)&&(mutation===4||fresh)&&(mutation===5||!fail);
    if(!ok)return [false,p.slice()];
    const q=p.slice();q[child]=parent;return [true,q];
  }
  function violation(p,c,a,fresh,fail,got){
    const [ok,q]=got;
    const allowed=c!==0&&p[c]===ABSENT&&p[a]!==ABSENT&&fresh&&!fail;
    if(ok!==allowed)return true;
    if(!ok)return q.some((x,i)=>x!==p[i]);
    if(!valid(q)||q[c]!==a||depth(q,c)!==depth(q,a)+1)return true;
    return q.some((x,i)=>i!==c&&x!==p[i]);
  }
  let assignments=0,validTrees=0,attempts=0,admitted=0,rejected=0,defects=[0,0,0,0,0];
  const walk=p=>{
    if(p.length<N){for(const x of [ABSENT,0,1,2,3,4])walk([...p,x]);return;}
    assignments++;
    if(!valid(p))return;
    validTrees++;
    for(let c=0;c<N;c++)for(let a=0;a<N;a++)for(const fresh of [false,true])for(const fail of [false,true]){
      attempts++;
      const got=admit(p,c,a,fresh,fail);
      if(violation(p,c,a,fresh,fail,got))throw Error("baseline invariant failure");
      if(got[0])admitted++;else rejected++;
      for(let m=1;m<=5;m++)if(violation(p,c,a,fresh,fail,admit(p,c,a,fresh,fail,m)))defects[m-1]++;
    }
  };
  walk([ROOT]);
  if(!admitted||!rejected||defects.some(x=>x===0))throw Error("vacuous verification");
  return {scope:"MODEL_ONLY",nodes:N,assignments,validTrees,attempts,admitted,rejected,defects};
}
console.log(JSON.stringify(verifyTopology()));
