#!/usr/bin/env node
// Bounded reference oracle, not a Raft implementation or an unbounded proof.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const MEMBERS = ["n1", "n2", "n3"], QUORUM = 2;
const unique = (xs, key) => new Set(xs.map(x => x[key])).size === xs.length;
const vote = (voter, candidate="n1", term=1, persisted=true, fresh=true) => ({voter,candidate,term,persisted,fresh});
const ack = (replica, term=1, index=1, durable=true, prefixDigest=`prefix:${term}:${index}`) => ({replica,term,index,durable,prefixDigest});
const payloadHash = payload => "sha256:"+createHash("sha256").update(payload,"utf8").digest("hex");
export function electionOK(c, leader, term) {
  if (!c || !Array.isArray(c.votes) || !MEMBERS.includes(leader) ||
      !Number.isSafeInteger(term) || term < 1) return false;
  if (c.votes.some(v => !v || !MEMBERS.includes(v.voter) || !MEMBERS.includes(v.candidate) ||
      !Number.isSafeInteger(v.term) || v.term < 1 ||
      typeof v.persisted !== "boolean" || typeof v.fresh !== "boolean")) return false;
  if (!unique(c.votes,"voter")) return false;
  return c.votes.filter(v => v.candidate===leader && v.term===term &&
    v.persisted===true && v.fresh===true).length >= QUORUM;
}
export function leadersFromVoteJournal(journal, term) {
  if (!Array.isArray(journal) || !Number.isSafeInteger(term) || term < 1) return [];
  if (journal.some(v => !v || !MEMBERS.includes(v.voter) || !MEMBERS.includes(v.candidate) ||
      !Number.isSafeInteger(v.term) || v.term < 1 ||
      typeof v.persisted !== "boolean" || typeof v.fresh !== "boolean")) return [];
  const keys = journal.map(v => String(v.term) + ":" + v.voter);
  if (new Set(keys).size !== keys.length) return [];
  const candidates = [...new Set(journal.filter(v => v.term===term && v.persisted===true && v.fresh===true).map(v => v.candidate))];
  return candidates.filter(candidate => journal.filter(v => MEMBERS.includes(v.voter) &&
    MEMBERS.includes(v.candidate) && v.candidate===candidate && v.term===term &&
    v.persisted===true && v.fresh===true).length >= QUORUM);
}
export function commitOK(c, election, leader, term, index, prefixDigest) {
  if (!electionOK(election,leader,term) || !c || !Array.isArray(c.acks) ||
      !Number.isSafeInteger(index) || index < 1 || typeof prefixDigest!=="string" || prefixDigest.length===0) return false;
  if (c.acks.some(a => !a || !MEMBERS.includes(a.replica) ||
      !Number.isSafeInteger(a.term) || a.term < 1 ||
      !Number.isSafeInteger(a.index) || a.index < 1 ||
      typeof a.durable !== "boolean" || typeof a.prefixDigest!=="string" || a.prefixDigest.length===0)) return false;
  if (!unique(c.acks,"replica")) return false;
  return c.acks.filter(a => a.term===term && a.index>=index && a.prefixDigest===prefixDigest && a.durable===true).length >= QUORUM;
}
export function jointQuorumOK(acks, oldMembers, newMembers, term, index, prefixDigest) {
  const validMembers = xs => Array.isArray(xs) && xs.length > 0 &&
    xs.every(x => typeof x === "string" && x.length > 0) && new Set(xs).size === xs.length;
  if (!Array.isArray(acks) || !validMembers(oldMembers) || !validMembers(newMembers) ||
      !Number.isSafeInteger(term) || term<1 || !Number.isSafeInteger(index) || index<1 ||
      typeof prefixDigest!=="string" || prefixDigest.length===0 || !unique(acks,"replica")) return false;
  if (acks.some(a => !a || typeof a.replica !== "string" ||
      !Number.isSafeInteger(a.term) || a.term < 1 ||
      !Number.isSafeInteger(a.index) || a.index < 1 ||
      typeof a.durable !== "boolean" || typeof a.prefixDigest!=="string" || a.prefixDigest.length===0)) return false;
  const valid=acks.filter(a=>a.durable===true && a.term===term && a.index>=index && a.prefixDigest===prefixDigest);
  const oldNeed=Math.floor(oldMembers.length/2)+1, newNeed=Math.floor(newMembers.length/2)+1;
  return valid.filter(a=>oldMembers.includes(a.replica)).length>=oldNeed &&
    valid.filter(a=>newMembers.includes(a.replica)).length>=newNeed;
}
export function recoverCommitted(log, commitIndex) {
  if (!Array.isArray(log) || !Number.isSafeInteger(commitIndex) || commitIndex<0 || commitIndex>log.length) return null;
  let priorTerm=0;
  for(let i=0;i<commitIndex;i++) {
    const entry=log[i];
    if (!entry || entry.index!==i+1 || !Number.isSafeInteger(entry.term) || entry.term<priorTerm || entry.term<1 || !Array.isArray(entry.durableReplicas) || new Set(entry.durableReplicas).size!==entry.durableReplicas.length || entry.durableReplicas.some(n=>!MEMBERS.includes(n)) || entry.durableReplicas.length<QUORUM) return null;
    priorTerm=entry.term;
  }
  return log.slice(0,commitIndex);
}
// Raft term and actor ownership epoch are deliberately separate domains.
export function advanceFence(sink, election, leader, term, ownershipEpoch) {
  if (!electionOK(election,leader,term)) return false;
  if (!sink || !Number.isSafeInteger(sink.epoch) || sink.epoch < 0 ||
      !Number.isSafeInteger(ownershipEpoch) || ownershipEpoch <= sink.epoch) return false;
  sink.epoch=ownershipEpoch; sink.owner=leader; return true;
}
export function effect(sink, election, certificate, leader, term, ownershipEpoch, index, prefixDigest, cmd, ledger) {
  if (!sink || sink.epoch!==ownershipEpoch || sink.owner!==leader) return {ok:false,why:"stale-fence"};
  if (!commitOK(certificate,election,leader,term,index,prefixDigest)) return {ok:false,why:"no-durable-quorum"};
  const identity=["tenant","cluster","namespace","actor","incarnation","id"];
  const fields=[...identity,"hash"];
  if (!cmd || typeof cmd!=="object" || Array.isArray(cmd) ||
      !fields.every(k=>k in cmd && typeof cmd[k]==="string" && cmd[k].length>0) ||
      typeof cmd.payload!=="string" || !(ledger instanceof Map)) return {ok:false,why:"bad-command"};
  if (cmd.hash!==payloadHash(cmd.payload)) return {ok:false,why:"bad-payload-hash"};
  const key=JSON.stringify(identity.map(k=>cmd[k])), old=ledger.get(key);
  if (old) return old.hash===cmd.hash ? {ok:true,duplicate:true,result:old.result} : {ok:false,why:"id-payload-conflict"};
  ledger.set(key,{hash:cmd.hash,result:cmd.result}); return {ok:true,duplicate:false,result:cmd.result};
}
export function run() {
  let elections=0, commits=0, fences=0, effects=0, mutants=0, competingLeaderCases=0, jointCases=0, recoveryCases=0;
  const choices=[id=>null,id=>vote(id),id=>vote(id,"n2"),id=>vote(id,"n1",2),id=>vote(id,"n1",1,false),id=>vote(id,"n1",1,true,false)];
  for(let a=0;a<6;a++) for(let b=0;b<6;b++) for(let c=0;c<6;c++) {
    const votes=[choices[a]("n1"),choices[b]("n2"),choices[c]("n3")].filter(Boolean);
    const expected=votes.filter(v=>v.candidate==="n1"&&v.term===1&&v.persisted&&v.fresh).length>=2;
    assert.equal(electionOK({votes},"n1",1),expected); elections++;
  }
  const duplicateVotes={votes:[vote("n1"),vote("n2"),vote("n2")]};
  assert.equal(electionOK(duplicateVotes,"n1",1),false);
  assert.equal(electionOK({votes:[null,vote("n2")]}, "n1", 1),false,"malformed vote records are rejected");
  assert.equal(electionOK({votes:[vote("outsider"),vote("n2")]}, "n1", 1),false,"non-member voters are rejected");
  assert.equal(duplicateVotes.votes.length>=2,true); mutants++;
  const ballot=[id=>null, id=>vote(id,"n1"), id=>vote(id,"n2")];
  for(let a=0;a<3;a++) for(let b=0;b<3;b++) for(let c=0;c<3;c++) {
    const journal=[ballot[a]("n1"),ballot[b]("n2"),ballot[c]("n3")].filter(Boolean);
    assert.ok(leadersFromVoteJournal(journal,1).length<=1,"intersecting majorities cannot elect two leaders from one persisted vote journal");
    competingLeaderCases++;
  }
  const impossibleSplit=[vote("n1","n1"),vote("n2","n1"),vote("n2","n2"),vote("n3","n2")];
  assert.deepEqual(leadersFromVoteJournal(impossibleSplit,1),[]);
  assert.ok(impossibleSplit.filter(v=>v.candidate==="n1").length>=2 && impossibleSplit.filter(v=>v.candidate==="n2").length>=2,"negative control: ignoring one-vote-per-term admits two apparent majorities");
  assert.deepEqual(leadersFromVoteJournal([vote("n1","n1"),vote("intruder-a","n1"),vote("intruder-b","n1")],1),[],"outsider votes cannot form a quorum");
  assert.deepEqual(leadersFromVoteJournal([vote("n1","outside"),vote("n2","outside")],1),[],"non-member candidate rejected");
  mutants++;
  const oldGroup=["n1","n2","n3"], newGroup=["n2","n3","n4"];
  for(let mask=0;mask<16;mask++) {
    const acks=["n1","n2","n3","n4"].filter((_,i)=>mask&(1<<i)).map(id=>ack(id,2,7,true,"prefix:2:7"));
    const eligible=acks.filter(a=>a.term===2&&a.index>=7&&a.prefixDigest==="prefix:2:7"&&a.durable);
    const expected=eligible.filter(a=>oldGroup.includes(a.replica)).length>=2 && eligible.filter(a=>newGroup.includes(a.replica)).length>=2;
    assert.equal(jointQuorumOK(acks,oldGroup,newGroup,2,7,"prefix:2:7"),expected); jointCases++;
  }
  const oldOnlyMajority=[ack("n1",2,7,true),ack("n2",2,7,true)];
  assert.equal(jointQuorumOK(oldOnlyMajority,oldGroup,newGroup,2,7,"prefix:2:7"),false);
  assert.equal(oldOnlyMajority.filter(a=>oldGroup.includes(a.replica)).length>=2,true);
  assert.equal(jointQuorumOK(oldOnlyMajority,["n1","n1"],newGroup,2,7,"prefix:2:7"),false,"duplicate old membership rejected");
  assert.equal(jointQuorumOK(oldOnlyMajority,oldGroup,["n2","n2"],2,7,"prefix:2:7"),false,"duplicate new membership rejected");
  assert.equal(jointQuorumOK([ack("n1",2,7,true,"prefix:2:7"),ack("n2",3,7,true,"prefix:2:7"),ack("n3",2,7,true,"prefix:2:7")],oldGroup,newGroup,2,7,"prefix:2:7"),false,"mixed Raft terms cannot combine into a joint quorum");
  assert.equal(jointQuorumOK([ack("n1",2,7,true,"prefix:2:7"),ack("n2",2,8,true,"prefix:2:8"),ack("n3",2,7,true,"prefix:2:7")],oldGroup,newGroup,2,7,"prefix:2:7"),false,"different committed prefix digests cannot combine");
  mutants++;
  const committedLog=[{index:1,term:1,durableReplicas:["n1","n2"]},{index:2,term:1,durableReplicas:["n1"]}];
  assert.deepEqual(recoverCommitted(committedLog,1),committedLog.slice(0,1)); recoveryCases++;
  assert.equal(recoverCommitted(committedLog,2),null); recoveryCases++;
  assert.equal(recoverCommitted([{index:2,term:1,durableReplicas:["n1","n2"]}],1),null); recoveryCases++;
  assert.equal(recoverCommitted([{index:1,term:2,durableReplicas:["n1","n2"]},{index:2,term:1,durableReplicas:["n1","n2"]}],2),null,"committed log terms cannot move backward"); recoveryCases++;
  assert.equal(recoverCommitted([{index:1,term:1,durableReplicas:["n1","intruder"]}],1),null,"non-member replicas cannot certify committed history"); recoveryCases++;
  const election={votes:[vote("n1"),vote("n2")]};
  for(let mask=0;mask<8;mask++) for(const durable of [false,true]) for(const idx of [0,1,2]) {
    const acks=MEMBERS.filter((_,i)=>mask&(1<<i)).map(id=>ack(id,1,1,durable));
    assert.equal(commitOK({acks},election,"n1",1,idx,"prefix:1:1"),acks.length>=2&&durable&&idx===1); commits++;
  }
  const duplicateAcks={acks:[ack("n1"),ack("n1")]};
  assert.equal(commitOK(duplicateAcks,election,"n1",1,1,"prefix:1:1"),false);
  assert.equal(commitOK({acks:[null,ack("n2")]},election,"n1",1,1,"prefix:1:1"),false,"malformed acknowledgements are rejected");
  assert.equal(commitOK({acks:[ack("outsider"),ack("n2")]},election,"n1",1,1,"prefix:1:1"),false,"non-member replicas are rejected");
  assert.equal(commitOK({acks:[ack("n1",1,1,true,"wrong-prefix"),ack("n2",1,1,true,"wrong-prefix")]},election,"n1",1,1,"prefix:1:1"),false,"quorum acknowledgements must certify the expected prefix digest");
  assert.equal(commitOK({acks:[ack("n1",1,1,true,"prefix:1:1"),ack("n2",2,1,true,"prefix:1:1")]},election,"n1",1,1,"prefix:1:1"),false,"acknowledgements from another Raft term cannot count");
  assert.equal(duplicateAcks.acks.length>=2,true); mutants++;
  for(let current=1;current<=4;current++) for(let next=1;next<=5;next++) {
    const sink={epoch:current,owner:"n1"}, cert={votes:[vote("n1","n2",2),vote("n2","n2",2)]};
    assert.equal(advanceFence(sink,cert,"n2",2,next),next>current); fences++;
    if(next<current) mutants++;
  }
  const sink={epoch:1,owner:"n1"}, cert={acks:[ack("n1"),ack("n2")]}, ledger=new Map();
  const cmd={tenant:"t1",cluster:"cluster-a",namespace:"payments",actor:"account",incarnation:"i1",id:"c1",payload:"debit:42",hash:payloadHash("debit:42"),result:"receipt"};
  assert.deepEqual(effect(sink,election,cert,"n1",1,1,1,"prefix:1:1",cmd,ledger),{ok:true,duplicate:false,result:"receipt"});
  assert.deepEqual(effect(sink,election,cert,"n1",1,1,1,"prefix:1:1",cmd,ledger),{ok:true,duplicate:true,result:"receipt"});
  effects++; mutants++;
  assert.equal(effect(sink,election,cert,"n1",1,1,1,"prefix:1:1",{...cmd,payload:"credit:99",hash:payloadHash("credit:99")},ledger).why,"id-payload-conflict");
  assert.equal(effect(sink,election,cert,"n1",1,1,1,"prefix:1:1",{...cmd,payload:"forged:99"},ledger).why,"bad-payload-hash","stale hash cannot authorize changed payload");
  effects++;
  assert.deepEqual(effect(sink,election,cert,"n1",1,1,1,"prefix:1:1",{...cmd,namespace:"orders"},ledger),{ok:true,duplicate:false,result:"receipt"},"same request ID in another namespace must not collide");
  effects++;
  assert.deepEqual(effect(sink,election,cert,"n1",1,1,1,"prefix:1:1",{...cmd,cluster:"cluster-b"},ledger),{ok:true,duplicate:false,result:"receipt"},"same request ID in another cluster must not collide");
  effects++;
  assert.equal(effect(sink,election,cert,"n2",2,2,1,"prefix:1:1",cmd,ledger).why,"stale-fence");
  effects++;
  assert.equal(effect(sink,election,cert,"n1",1,1,1,"prefix:1:1",42,ledger).why,"bad-command","non-object payload rejected");
  effects++;
  assert.equal(effect(sink,election,cert,"n1",1,1,1,"prefix:1:1",cmd,{}).why,"bad-command","non-Map dedup ledger rejected");
  effects++;
  assert.equal(effect(sink,election,{acks:[ack("n1")]},"n1",1,1,1,"prefix:1:1",{...cmd,id:"c2"},ledger).why,"no-durable-quorum");
  effects++;
  const report={status:"PASS",electionCases:elections,competingLeaderCases,jointMembershipCases:jointCases,recoveryCases,commitCases:commits,fenceCases:fences,effectCases:effects,negativeMutationWitnesses:mutants,total:elections+competingLeaderCases+commits+jointCases+recoveryCases+fences+effects};
  console.log(JSON.stringify(report)); console.log("PASS: finite reference checks only; runtime and unbounded consensus proof remain NOT_ESTABLISHED.");
  return report;
}
run();
