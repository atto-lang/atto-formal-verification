#![forbid(unsafe_code)]
// AI-assisted OpenAI ChatGPT. Envelope only: no digest computation or proof acceptance.
pub type Digest=[u8;32];
#[derive(Clone,Debug,PartialEq,Eq)]
pub struct Context {
    pub semantics:Digest,pub source:Digest,pub mir:Digest,pub obligation:Digest,
    pub encoding:Digest,pub target:Digest,pub assumptions:Digest,pub artifact:Digest,
}
#[derive(Debug,PartialEq,Eq)]
pub enum Error { Format, Limit, Context }
const HEADER:usize=4+8*32+4;
const MAX:usize=1024*1024;
pub struct Envelope<'a>{pub context:Context,pub certificate:&'a [u8]}
impl Context{
    fn fields(&self)->[Digest;8]{[self.semantics,self.source,self.mir,self.obligation,self.encoding,self.target,self.assumptions,self.artifact]}
}
pub fn encode(c:&Context,cert:&[u8])->Result<Vec<u8>,Error>{
    if cert.is_empty()||cert.len()>MAX{return Err(Error::Limit);}
    let mut out=Vec::with_capacity(HEADER+cert.len());out.extend_from_slice(b"APR0");
    for d in c.fields(){out.extend_from_slice(&d);}
    out.extend_from_slice(&(cert.len() as u32).to_be_bytes());out.extend_from_slice(cert);Ok(out)
}
pub fn decode(bytes:&[u8])->Result<Envelope<'_>,Error>{
    if bytes.len()<HEADER||&bytes[..4]!=b"APR0"{return Err(Error::Format);}
    let n=u32::from_be_bytes(bytes[260..264].try_into().map_err(|_|Error::Format)?) as usize;
    if n==0||n>MAX{return Err(Error::Limit);}
    if bytes.len()!=HEADER+n{return Err(Error::Format);}
    let mut d=[[0u8;32];8];
    for (i,x) in d.iter_mut().enumerate(){x.copy_from_slice(&bytes[4+i*32..36+i*32]);}
    Ok(Envelope{context:Context{semantics:d[0],source:d[1],mir:d[2],obligation:d[3],encoding:d[4],target:d[5],assumptions:d[6],artifact:d[7]},certificate:&bytes[HEADER..]})
}
// Success means context match ONLY, never PROVEN. Caller must reconstruct the
// expected digests from trusted inputs and independently validate the certificate.
pub fn bind<'a>(bytes:&'a [u8],expected:&Context)->Result<&'a [u8],Error>{
    let e=decode(bytes)?;if &e.context!=expected{return Err(Error::Context);}Ok(e.certificate)
}
#[cfg(test)] mod tests{
    use super::*;
    fn ctx()->Context{Context{semantics:[1;32],source:[2;32],mir:[3;32],obligation:[4;32],encoding:[5;32],target:[6;32],assumptions:[7;32],artifact:[8;32]}}
    #[test] fn roundtrip(){let c=ctx();let b=encode(&c,b"proof").unwrap();assert_eq!(bind(&b,&c),Ok(&b"proof"[..]));assert_eq!(encode(&decode(&b).unwrap().context,b"proof").unwrap(),b);}
    #[test] fn every_context_field_bound(){let c=ctx();let b=encode(&c,b"x").unwrap();for i in 0..8{let mut bad=b.clone();bad[4+i*32]^=1;assert_eq!(bind(&bad,&c),Err(Error::Context));}}
    #[test] fn truncation(){let b=encode(&ctx(),b"x").unwrap();for i in 0..b.len(){assert!(decode(&b[..i]).is_err());}}
    #[test] fn trailing_bytes(){let mut b=encode(&ctx(),b"x").unwrap();b.push(0);assert!(decode(&b).is_err());}
    #[test] fn oversized(){let mut b=encode(&ctx(),b"x").unwrap();b[260..264].copy_from_slice(&u32::MAX.to_be_bytes());assert_eq!(bind(&b,&ctx()),Err(Error::Limit));}
    #[test] fn wrong_version(){let mut b=encode(&ctx(),b"x").unwrap();b[3]=b'1';assert_eq!(bind(&b,&ctx()),Err(Error::Format));}
}
