#![forbid(unsafe_code)]
// AI-assisted OpenAI ChatGPT. Requires sibling kernel from PR #157.
// Context digests are supplied by a trusted caller; no source/artifact hashing here.
#[path="receipt_envelope_v0.rs"] pub mod envelope;
#[path="rup_kernel_v0.rs"] pub mod rup;
#[derive(Debug,PartialEq,Eq)]
pub enum Error { Envelope(envelope::Error), Format, Limit, Proof(rup::Error) }
fn word(bytes:&[u8],pos:&mut usize)->Result<u32,Error>{
    let end=pos.checked_add(4).ok_or(Error::Limit)?;
    let v=u32::from_be_bytes(bytes.get(*pos..end).ok_or(Error::Format)?.try_into().map_err(|_|Error::Format)?);
    *pos=end;Ok(v)
}
fn decode_proof(bytes:&[u8])->Result<Vec<Vec<i32>>,Error>{
    let mut p=0;let n=word(bytes,&mut p)? as usize;
    if n==0||n>4096{return Err(Error::Limit);}
    let mut total=0usize;let mut out=Vec::with_capacity(n);
    for _ in 0..n{
        let k=word(bytes,&mut p)? as usize;
        total=total.checked_add(k).ok_or(Error::Limit)?;
        if total>65536{return Err(Error::Limit);}
        let mut c=Vec::with_capacity(k);
        for _ in 0..k{c.push(word(bytes,&mut p)? as i32);}
        out.push(c);
    }
    if p!=bytes.len(){return Err(Error::Format);}Ok(out)
}
// The caller supplies the independently reconstructed CNF, not the receipt producer.
// Success proves only UNSAT of that CNF, not source or artifact correctness.
pub fn replay(bytes:&[u8],expected:&envelope::Context,n:usize,cnf:&[Vec<i32>],fuel:usize)->Result<(),Error>{
    let cert=envelope::bind(bytes,expected).map_err(Error::Envelope)?;
    let proof=decode_proof(cert)?;
    rup::verify(n,cnf,&proof,fuel).map_err(Error::Proof)
}
#[cfg(test)] mod tests{
    use super::*;
    fn ctx()->envelope::Context{envelope::Context{semantics:[1;32],source:[2;32],mir:[3;32],obligation:[4;32],encoding:[5;32],target:[6;32],assumptions:[7;32],artifact:[8;32]}}
    fn receipt()->Vec<u8>{envelope::encode(&ctx(),&[0,0,0,1,0,0,0,0]).unwrap()}
    #[test] fn valid(){assert_eq!(replay(&receipt(),&ctx(),1,&[vec![1],vec![-1]],100),Ok(()));}
    #[test] fn unrelated_satisfiable_cnf(){assert_eq!(replay(&receipt(),&ctx(),1,&[vec![1]],100),Err(Error::Proof(rup::Error::NotRup)));}
    #[test] fn wrong_artifact(){let mut c=ctx();c.artifact=[9;32];assert_eq!(replay(&receipt(),&c,1,&[vec![]],100),Err(Error::Envelope(envelope::Error::Context)));}
    #[test] fn truncated(){assert!(decode_proof(&[0,0,0,1]).is_err());}
    #[test] fn trailing(){assert!(decode_proof(&[0,0,0,1,0,0,0,0,0]).is_err());}
    #[test] fn excessive(){assert_eq!(decode_proof(&u32::MAX.to_be_bytes()),Err(Error::Limit));}
}
