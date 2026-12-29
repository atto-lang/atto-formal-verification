#![forbid(unsafe_code)]
// AI-assisted OpenAI ChatGPT. Host experiment, not a compiler/source safety proof.
// A trusted caller supplies bytes and ranges independently of the receipt producer.
// SHA-256 adapter: trusted /usr/bin/sha256sum; no shell, network or injected PATH.
#[path = "rup_receipt_replay_v0.rs"]
pub mod replay;
use replay::envelope::{Context, Digest};
use std::io::Write;
use std::process::{Command, Stdio};

const MAX_BYTES: usize = 8 * 1024 * 1024;
const MAX_REGION: u32 = 256;
const SEMANTICS: &[u8] = b"atto/disjoint-bytes/v0; half-open ranges; counterexample=shared byte; RUP-addition-only";
const ASSUMPTIONS: &[u8] = b"one live allocation; concrete byte offsets; no pointer/provenance/lifetime/concurrency model; source/MIR/artifact identity only";
#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    Range,
    Limit,
    Hash,
    Replay(replay::Error),
}
#[derive(Clone, Copy, Debug)]
pub struct Ranges {
    pub size: u32,
    pub a_start: u32,
    pub a_end: u32,
    pub b_start: u32,
    pub b_end: u32,
}
pub struct Inputs<'a> {
    pub source: &'a [u8],
    pub mir: &'a [u8],
    pub target: &'a [u8],
    pub artifact: &'a [u8],
    pub ranges: Ranges,
}

pub(crate) fn sha256(payload: &[u8]) -> Result<Digest, Error> {
    let mut child = Command::new("/usr/bin/sha256sum")
        .arg("--binary")
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn().map_err(|_| Error::Hash)?;
    let written = child.stdin.take().ok_or(Error::Hash)
        .and_then(|mut pipe| pipe.write_all(payload).map_err(|_| Error::Hash));
    if written.is_err() {
        let _ = child.kill();
        let _ = child.wait();
        return Err(Error::Hash);
    }
    let out = child.wait_with_output().map_err(|_| Error::Hash)?;
    if !out.status.success() || out.stdout.len() != 68 || &out.stdout[64..] != b" *-\n" {
        return Err(Error::Hash);
    }
    fn hex(b: u8) -> Result<u8, Error> {
        match b { b'0'..=b'9' => Ok(b-b'0'), b'a'..=b'f' => Ok(b-b'a'+10), _ => Err(Error::Hash) }
    }
    let mut digest = [0u8; 32];
    for (i, d) in digest.iter_mut().enumerate() {
        *d = (hex(out.stdout[2*i])? << 4) | hex(out.stdout[2*i+1])?;
    }
    Ok(digest)
}
pub(crate) fn hash(tag: &[u8], bytes: &[u8]) -> Result<Digest, Error> {
    if bytes.len() > MAX_BYTES || tag.len() > 32 { return Err(Error::Limit); }
    let mut frame = Vec::with_capacity(64 + bytes.len());
    frame.extend_from_slice(b"ATTO/APR0/SHA256\0");
    frame.extend_from_slice(&(tag.len() as u32).to_be_bytes());
    frame.extend_from_slice(tag);
    frame.extend_from_slice(&(bytes.len() as u64).to_be_bytes());
    frame.extend_from_slice(bytes);
    sha256(&frame)
}

pub(crate) fn encode_ranges(r: Ranges) -> Result<[u8; 24], Error> {
    if r.size > MAX_REGION { return Err(Error::Limit); }
    if r.a_start > r.a_end || r.b_start > r.b_end || r.a_end > r.size || r.b_end > r.size {
        return Err(Error::Range);
    }
    let mut out = [0u8; 24];
    out[..4].copy_from_slice(b"ADJ0");
    for (i, v) in [r.size, r.a_start, r.a_end, r.b_start, r.b_end].iter().enumerate() {
        out[4+i*4..8+i*4].copy_from_slice(&v.to_be_bytes());
    }
    Ok(out)
}

// x[i+1] = chosen common byte i. Existential counterexample: at least one
// chosen byte, and all bytes outside either range are forbidden. Satisfiable
// exactly if ranges intersect, including empty and boundary-touching cases.
fn reconstruct(r: Ranges) -> Result<(usize, Vec<Vec<i32>>), Error> {
    encode_ranges(r)?;
    let n = r.size as usize;
    let mut cnf = vec![(1..=n as i32).collect::<Vec<_>>()];
    for i in 0..r.size {
        if !(r.a_start <= i && i < r.a_end && r.b_start <= i && i < r.b_end) {
            cnf.push(vec![-((i+1) as i32)]);
        }
    }
    Ok((n, cnf))
}
fn cnf_bytes(n: usize, cnf: &[Vec<i32>]) -> Vec<u8> {
    let mut out = b"ACN0".to_vec();
    out.extend_from_slice(&(n as u32).to_be_bytes());
    out.extend_from_slice(&(cnf.len() as u32).to_be_bytes());
    for clause in cnf {
        out.extend_from_slice(&(clause.len() as u32).to_be_bytes());
        for literal in clause { out.extend_from_slice(&literal.to_be_bytes()); }
    }
    out
}

pub(crate) fn prepare(i: &Inputs<'_>) -> Result<(Context, usize, Vec<Vec<i32>>), Error> {
    let obligation = encode_ranges(i.ranges)?;
    let (n, cnf) = reconstruct(i.ranges)?;
    let context = Context {
        semantics: hash(b"semantics", SEMANTICS)?,
        source: hash(b"source", i.source)?,
        mir: hash(b"mir", i.mir)?,
        obligation: hash(b"obligation", &obligation)?,
        encoding: hash(b"encoding", &cnf_bytes(n, &cnf))?,
        target: hash(b"target", i.target)?,
        assumptions: hash(b"assumptions", ASSUMPTIONS)?,
        artifact: hash(b"artifact", i.artifact)?,
    };
    Ok((context, n, cnf))
}

/// No producer-provided CNF, digest or variable count is accepted. The trusted
/// inputs are the caller's actual bytes and independently obtained range record.
/// Success means only disjointness in the concrete finite model.
pub fn verify(receipt: &[u8], i: &Inputs<'_>, fuel: usize) -> Result<(), Error> {
    let (context, n, cnf) = prepare(i)?;
    replay::replay(receipt, &context, n, &cnf, fuel).map_err(Error::Replay)
}
#[cfg(test)]
mod tests {
    use super::*;
    use replay::{envelope, rup};
    const EMPTY_CLAUSE_PROOF: &[u8] = &[0,0,0,1,0,0,0,0];
    fn inputs() -> Inputs<'static> {
        Inputs { source: b"source", mir: b"mir", target: b"model", artifact: b"artifact",
            ranges: Ranges { size: 8, a_start: 0, a_end: 4, b_start: 4, b_end: 8 } }
    }
    fn receipt(i: &Inputs<'_>) -> Vec<u8> {
        envelope::encode(&prepare(i).unwrap().0, EMPTY_CLAUSE_PROOF).unwrap()
    }
    #[test]
    fn known_sha256_and_domain_separation() {
        let expected = [0xba,0x78,0x16,0xbf,0x8f,0x01,0xcf,0xea,0x41,0x41,0x40,0xde,0x5d,0xae,0x22,0x23,
            0xb0,0x03,0x61,0xa3,0x96,0x17,0x7a,0x9c,0xb4,0x10,0xff,0x61,0xf2,0x00,0x15,0xad];
        assert_eq!(sha256(b"abc"), Ok(expected));
        assert_ne!(hash(b"source", b"abc").unwrap(), hash(b"mir", b"abc").unwrap());
    }
    #[test]
    fn touching_ranges_accept() {
        let i = inputs();
        assert_eq!(verify(&receipt(&i), &i, 10000), Ok(()));
    }
    #[test]
    fn stale_receipts_and_changed_bytes_fail() {
        let mut i = inputs();
        let r = receipt(&i);
        for field in 0..5 {
            i = inputs();
            match field {
                0 => i.source = b"different",
                1 => i.mir = b"different",
                2 => i.target = b"different",
                3 => i.artifact = b"different",
                _ => i.ranges.b_start = 3,
            }
            assert_eq!(verify(&r, &i, 10000), Err(Error::Replay(replay::Error::Envelope(envelope::Error::Context))));
        }
    }
    #[test]
    fn unrelated_unsat_proof_with_correct_context_fails() {
        let mut i = inputs();
        i.ranges.b_start = 3; // byte 3 is shared
        assert_eq!(rup::verify(1, &[vec![1], vec![-1]], &[vec![]], 100), Ok(()));
        // A dishonest producer can compute the correct digests but cannot
        // substitute the unrelated contradictory CNF into this verifier.
        assert_eq!(verify(&receipt(&i), &i, 10000), Err(Error::Replay(replay::Error::Proof(rup::Error::NotRup))));
    }
    #[test]
    fn invalid_and_oversized_ranges_rejected() {
        let mut i = inputs();
        i.ranges.a_end = 9;
        assert_eq!(verify(&[], &i, 10000), Err(Error::Range));
        i.ranges.size = MAX_REGION+1;
        assert_eq!(verify(&[], &i, 10000), Err(Error::Limit));
    }
    #[test]
    fn zero_fuel_fails_closed() {
        let i = inputs();
        assert_eq!(verify(&receipt(&i), &i, 0), Err(Error::Replay(replay::Error::Proof(rup::Error::Limit))));
    }
    #[test]
    fn exhaustive_small_range_model() {
        let mut count = 0;
        for size in 0..=6 {
            for a_start in 0..=size { for a_end in a_start..=size {
                for b_start in 0..=size { for b_end in b_start..=size {
                    let r = Ranges { size, a_start, a_end, b_start, b_end };
                    let (n, cnf) = reconstruct(r).unwrap();
                    // Independent direct set-membership oracle, including empty regions.
                    let overlap = (0..size).any(|b| (a_start..a_end).contains(&b) && (b_start..b_end).contains(&b));
                    let sat = (0..(1usize << n)).any(|bits| cnf.iter().all(|c| c.iter().any(|&l| {
                        let true_bit = bits & (1 << (l.unsigned_abs()-1)) != 0;
                        true_bit == (l > 0)
                    })));
                    assert_eq!(sat, overlap);
                    assert_eq!(rup::verify(n, &cnf, &[vec![]], 10000).is_ok(), !overlap);
                    count += 1;
                }}
            }}
        }
        assert_eq!(count, 1596);
    }
}
