#![forbid(unsafe_code)]
// AI-assisted OpenAI ChatGPT. APB0 host experiment, not package-manager admission.
// Independently selected lock graph, exact payload bytes and ranges are trusted inputs.
// Only finite concrete byte-range disjointness is supported, not source safety.
#[path = "disjoint_bound_receipt_v0.rs"]
pub mod bound;
use bound::replay::envelope::Digest;

pub const DISJOINT_BYTES: u32 = 1;
const MAX_NODES: usize = 32;
const MAX_FIELD: usize = 8 * 1024 * 1024;
const MAX_TOTAL: usize = 16 * 1024 * 1024;
const MAX_BUNDLE: usize = 16 * 1024 * 1024;
const MAX_RECEIPT: usize = 1024 * 1024 + 264;
const MAX_FUEL: usize = 1_000_000;

#[derive(Clone, Copy)]
pub struct Node<'a> {
    pub name: &'a str,
    pub version: &'a str,
    // Selected by the consumer, not derived from the producer's receipt.
    pub locked_payload: Digest,
    pub payload: &'a [u8],
    // Exact consumer-selected opaque build/feature/ABI configuration bytes.
    pub build_context: &'a [u8],
    pub mir: &'a [u8],
    pub artifact: &'a [u8],
    pub ranges: bound::Ranges,
    // Indices in independently resolved canonical topological order.
    pub deps: &'a [usize],
}
#[derive(Clone, Copy)]
pub struct Policy<'a> {
    // Exact consumer-selected policy revision, not a wall-clock timestamp.
    pub epoch: u32,
    pub required_properties: u32,
    pub target: &'a [u8],
    pub fuel_per_node: usize,
}
#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    Format, Limit, Graph, Identity, Policy, LockMismatch(usize), Binding(usize),
    Hash(bound::Error), Proof(usize, bound::Error),
}
#[derive(Debug, PartialEq, Eq)]
pub struct VerifiedModel {
    pub root_manifest: Digest,
    pub checked_nodes: usize,
    pub property: u32,
}
fn digest(tag: &[u8], data: &[u8]) -> Result<Digest, Error> {
    bound::hash(tag, data).map_err(Error::Hash)
}
pub fn package_digest(payload: &[u8]) -> Result<Digest, Error> {
    digest(b"package-payload", payload)
}
fn word(out: &mut Vec<u8>, v: u32) { out.extend_from_slice(&v.to_be_bytes()); }
fn blob(out: &mut Vec<u8>, bytes: &[u8]) {
    // Called only with shape-validated identifier lengths.
    word(out, bytes.len() as u32);
    out.extend_from_slice(bytes);
}
fn id_ok(s: &str, version: bool) -> bool {
    !s.is_empty() && s.len() <= 128 && s.bytes().all(|b| {
        if version { b.is_ascii_alphanumeric() || b".+-".contains(&b) }
        else { b.is_ascii_lowercase() || b.is_ascii_digit() || b"@/._-".contains(&b) }
    })
}
fn validate(nodes: &[Node<'_>], p: &Policy<'_>) -> Result<(), Error> {
    if p.epoch == 0 || p.required_properties != DISJOINT_BYTES
        || p.target.is_empty() || p.fuel_per_node == 0 || p.fuel_per_node > MAX_FUEL {
        return Err(Error::Policy);
    }
    if nodes.is_empty() || nodes.len() > MAX_NODES || p.target.len() > MAX_FIELD {
        return Err(Error::Limit);
    }
    let mut total = p.target.len();
    for (i, n) in nodes.iter().enumerate() {
        if !id_ok(n.name, false) || !id_ok(n.version, true)
            || nodes[..i].iter().any(|old| old.name == n.name && old.version == n.version) {
            return Err(Error::Identity);
        }
        if n.deps.len() > i || n.deps.iter().any(|&d| d >= i)
            || n.deps.windows(2).any(|d| d[0] >= d[1]) {
            return Err(Error::Graph);
        }
        for b in [n.payload, n.build_context, n.mir, n.artifact] {
            if b.is_empty() || b.len() > MAX_FIELD { return Err(Error::Limit); }
            total = total.checked_add(b.len()).ok_or(Error::Limit)?;
            if total > MAX_TOTAL { return Err(Error::Limit); }
        }
    }
    // Canonical Kahn ordering: among ready nodes, choose the smallest
    // (name, exact version) bytewise. No dependency cycles or duplicate edges.
    for (i, node) in nodes.iter().enumerate() {
        for later in &nodes[i+1..] {
            if later.deps.iter().all(|&d| d < i)
                && (later.name, later.version) < (node.name, node.version) {
                return Err(Error::Graph);
            }
        }
    }
    // Every node must be reachable from the final/root node; no padding.
    let mut reachable = vec![false; nodes.len()];
    reachable[nodes.len()-1] = true;
    for i in (0..nodes.len()).rev() {
        if reachable[i] {
            for &d in nodes[i].deps { reachable[d] = true; }
        }
    }
    if !reachable.into_iter().all(|b| b) { return Err(Error::Graph); }
    Ok(())
}
fn manifest(
    n: &Node<'_>, index: usize, p: &Policy<'_>, predecessors: &[Digest],
) -> Result<Vec<u8>, Error> {
    let actual = package_digest(n.payload)?;
    if actual != n.locked_payload { return Err(Error::LockMismatch(index)); }
    let mut out = b"APM0".to_vec();
    word(&mut out, p.epoch);
    word(&mut out, DISJOINT_BYTES);
    blob(&mut out, n.name.as_bytes());
    blob(&mut out, n.version.as_bytes());
    out.extend_from_slice(&actual);
    out.extend_from_slice(&digest(b"package-build", n.build_context)?);
    out.extend_from_slice(&digest(b"mir", n.mir)?);
    out.extend_from_slice(&digest(b"target", p.target)?);
    out.extend_from_slice(&digest(b"artifact", n.artifact)?);
    out.extend_from_slice(&bound::encode_ranges(n.ranges).map_err(|e| Error::Proof(index, e))?);
    word(&mut out, n.deps.len() as u32);
    for &d in n.deps { out.extend_from_slice(&predecessors[d]); }
    Ok(out)
}
struct Reader<'a> { bytes: &'a [u8], pos: usize }
impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], Error> {
        let end = self.pos.checked_add(n).ok_or(Error::Limit)?;
        let v = self.bytes.get(self.pos..end).ok_or(Error::Format)?;
        self.pos = end;
        Ok(v)
    }
    fn word(&mut self) -> Result<u32, Error> {
        Ok(u32::from_be_bytes(self.take(4)?.try_into().map_err(|_| Error::Format)?))
    }
}
struct Entry<'a> { manifest: Digest, receipt: &'a [u8] }
fn decode<'a>(bytes: &'a [u8], count: usize, p: &Policy<'_>) -> Result<Vec<Entry<'a>>, Error> {
    if bytes.len() > MAX_BUNDLE { return Err(Error::Limit); }
    let mut r = Reader { bytes, pos: 0 };
    if r.take(4)? != b"APB0" { return Err(Error::Format); }
    if r.word()? as usize != count { return Err(Error::Graph); }
    if r.word()? != p.epoch || r.word()? != DISJOINT_BYTES { return Err(Error::Policy); }
    let mut entries = Vec::with_capacity(count);
    for _ in 0..count {
        let manifest = r.take(32)?.try_into().map_err(|_| Error::Format)?;
        let n = r.word()? as usize;
        if n < 265 || n > MAX_RECEIPT { return Err(Error::Limit); }
        entries.push(Entry { manifest, receipt: r.take(n)? });
    }
    if r.pos != bytes.len() { return Err(Error::Format); }
    Ok(entries)
}
/// Offline replay of every node against the independent lock snapshot.
/// The returned root identifies this model's checked transitive closure.
/// Neither dependency proof composition nor source-to-MIR correctness follows.
pub fn verify(
    bytes: &[u8], nodes: &[Node<'_>], p: &Policy<'_>,
) -> Result<VerifiedModel, Error> {
    validate(nodes, p)?;
    let entries = decode(bytes, nodes.len(), p)?;
    let mut checked = Vec::with_capacity(nodes.len());
    for (i, (n, e)) in nodes.iter().zip(entries).enumerate() {
        let m = manifest(n, i, p, &checked)?;
        let id = digest(b"package-manifest", &m)?;
        if id != e.manifest { return Err(Error::Binding(i)); }
        // Source slot is now the canonical package manifest, not raw source;
        // it transitively binds all independently selected dependency manifests.
        // Never use the receipt's manifest or its obligation as expected input.
        let inputs = bound::Inputs {
            source: &m, mir: n.mir, target: p.target, artifact: n.artifact, ranges: n.ranges,
        };
        bound::verify(e.receipt, &inputs, p.fuel_per_node).map_err(|e| Error::Proof(i,e))?;
        checked.push(id);
    }
    Ok(VerifiedModel { root_manifest: *checked.last().ok_or(Error::Graph)?,
        checked_nodes: checked.len(), property: DISJOINT_BYTES })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    const DIRECT: &[usize] = &[0];
    const BOTH: &[usize] = &[1,2];
    const PROOF: &[u8] = &[0,0,0,1,0,0,0,0];
    fn policy() -> Policy<'static> {
        Policy { epoch: 7, required_properties: DISJOINT_BYTES,
            target: b"host-model-v0", fuel_per_node: 10_000 }
    }
    fn node(name: &'static str, payload: &'static [u8], deps: &'static [usize]) -> Node<'static> {
        Node { name, version: "1.0.0", locked_payload: package_digest(payload).unwrap(),
            payload, build_context: b"features=none;abi=experimental", mir: b"synthetic-mir",
            artifact: b"synthetic-artifact",
            ranges: bound::Ranges { size: 8, a_start: 0, a_end: 4, b_start: 4, b_end: 8 }, deps }
    }
    fn diamond() -> Vec<Node<'static>> {
        vec![node("base", b"a", &[]), node("left", b"b", DIRECT),
             node("right", b"c", DIRECT), node("root", b"d", BOTH)]
    }
    // Untrusted-style fixture emitter; constructs valid-format receipts even
    // for false goals. The independent verifier makes all acceptance decisions.
    pub(crate) fn emit(nodes: &[Node<'_>], p: &Policy<'_>) -> Vec<u8> {
        validate(nodes,p).unwrap();
        let mut out = b"APB0".to_vec();
        word(&mut out, nodes.len() as u32);
        word(&mut out, p.epoch);
        word(&mut out, DISJOINT_BYTES);
        let mut ids = Vec::new();
        for (i,n) in nodes.iter().enumerate() {
            let m = manifest(n,i,p,&ids).unwrap();
            let id = digest(b"package-manifest", &m).unwrap();
            let input = bound::Inputs { source: &m, mir: n.mir, target: p.target,
                artifact: n.artifact, ranges: n.ranges };
            let ctx = bound::prepare(&input).unwrap().0;
            let receipt = bound::replay::envelope::encode(&ctx,PROOF).unwrap();
            out.extend_from_slice(&id);
            word(&mut out, receipt.len() as u32);
            out.extend_from_slice(&receipt);
            ids.push(id);
        }
        out
    }
    // Test-only oracle file: independently reconstructed expectations from
    // consumer inputs, not copied from an untrusted APB0 receipt.
    fn expected_vector(nodes: &[Node<'_>], p: &Policy<'_>) -> Vec<u8> {
        validate(nodes,p).unwrap();
        let mut out=b"APX0".to_vec();
        word(&mut out,nodes.len() as u32); word(&mut out,p.epoch);
        word(&mut out,DISJOINT_BYTES);
        let mut ids=Vec::new();
        for (i,n) in nodes.iter().enumerate() {
            let m=manifest(n,i,p,&ids).unwrap();
            let id=digest(b"package-manifest",&m).unwrap();
            let input=bound::Inputs { source:&m,mir:n.mir,target:p.target,
                artifact:n.artifact,ranges:n.ranges };
            let c=bound::prepare(&input).unwrap().0;
            out.extend_from_slice(&id);
            for d in [c.semantics,c.source,c.mir,c.obligation,c.encoding,c.target,c.assumptions,c.artifact] {
                out.extend_from_slice(&d);
            }
            for x in [n.ranges.size,n.ranges.a_start,n.ranges.a_end,n.ranges.b_start,n.ranges.b_end] {
                word(&mut out,x);
            }
            ids.push(id);
        }
        out
    }
    #[test]
    fn cross_checker_fixture() {
        let n=diamond(); let p=policy(); let good=emit(&n,&p);
        assert!(verify(&good,&n,&p).is_ok());
        let mut bad_nodes=n.clone(); bad_nodes[0].ranges.b_start=3;
        let bad=emit(&bad_nodes,&p);
        assert!(matches!(verify(&bad,&bad_nodes,&p),Err(Error::Proof(0,_))));
        if let Some(dir)=std::env::var_os("ATTO_PACKAGE_C_FIXTURE_DIR") {
            let dir=std::path::PathBuf::from(dir);
            std::fs::write(dir.join("good.apb"),good).unwrap();
            std::fs::write(dir.join("good.apx"),expected_vector(&n,&p)).unwrap();
            std::fs::write(dir.join("bad.apb"),bad).unwrap();
            std::fs::write(dir.join("bad.apx"),expected_vector(&bad_nodes,&p)).unwrap();
        }
    }
    #[test]
    fn checks_transitive_diamond_once_per_node() {
        let n=diamond(); let p=policy(); let b=emit(&n,&p);
        let v=verify(&b,&n,&p).unwrap();
        assert_eq!(v.checked_nodes,4);
        assert_eq!(v.property,DISJOINT_BYTES);
        assert_eq!(b,emit(&n,&p));
    }
    #[test]
    fn substituted_payload_even_with_fresh_attacker_receipt() {
        let n=diamond(); let p=policy();
        let mut attacker=n.clone();
        attacker[0].payload=b"substitution";
        attacker[0].locked_payload=package_digest(attacker[0].payload).unwrap();
        let forged=emit(&attacker,&p);
        // Consumer loads substituted bytes but still has originally selected lock.
        attacker[0].locked_payload=n[0].locked_payload;
        assert_eq!(verify(&forged,&attacker,&p),Err(Error::LockMismatch(0)));
    }
    #[test]
    fn exact_version_name_build_target_and_artifact_changes_rejected() {
        let n=diamond(); let p=policy(); let b=emit(&n,&p);
        for which in 0..5 {
            let mut changed=n.clone(); let mut policy=p;
            match which {
                0=>changed[0].version="1.0.1", 1=>changed[0].name="other-base",
                2=>changed[0].build_context=b"features=extra",
                3=>changed[0].artifact=b"another-binary", _=>policy.target=b"another-target",
            }
            assert_eq!(verify(&b,&changed,&policy),Err(Error::Binding(0)));
        }
    }
    #[test]
    fn stale_policy_even_if_header_rewritten() {
        let n=diamond(); let mut p=policy(); let mut b=emit(&n,&p);
        p.epoch+=1;
        assert_eq!(verify(&b,&n,&p),Err(Error::Policy));
        b[8..12].copy_from_slice(&p.epoch.to_be_bytes());
        assert_eq!(verify(&b,&n,&p),Err(Error::Binding(0)));
    }
    #[test]
    fn unsupported_consumer_requirements_fail_closed() {
        let n=diamond();let mut p=policy();let b=emit(&n,&p);
        for required in [0,2,3,u32::MAX] {
            p.required_properties=required;
            assert_eq!(verify(&b,&n,&p),Err(Error::Policy));
        }
    }
    #[test]
    fn omitted_dependency_duplicate_cycle_and_unreachable_node_rejected() {
        let n=diamond();let p=policy();let b=emit(&n,&p);
        for deps in [&[1][..], &[1,1][..], &[1,3][..], &[2,1][..]] {
            let mut changed=n.clone();changed[3].deps=deps;
            assert_eq!(verify(&b,&changed,&p),Err(Error::Graph));
        }
        let mut changed=n.clone();changed[2].name="left";
        assert_eq!(verify(&b,&changed,&p),Err(Error::Identity));
        let mut changed=n.clone();changed.swap(1,2);
        assert_eq!(verify(&b,&changed,&p),Err(Error::Graph));
        let mut changed=n.clone();changed[0].deps=&[0];
        assert_eq!(verify(&b,&changed,&p),Err(Error::Graph));
    }
    #[test]
    fn changed_transitive_edge_rejected_even_if_all_nodes_reachable() {
        let n=diamond();let p=policy();let b=emit(&n,&p);
        let mut changed=n.clone();changed[2].deps=&[0,1];
        assert_eq!(verify(&b,&changed,&p),Err(Error::Binding(2)));
    }
    #[test]
    fn unrelated_unsat_at_leaf_rejected_even_with_fresh_manifest() {
        let mut n=diamond(); let p=policy(); n[0].ranges.b_start=3;
        let b=emit(&n,&p);
        assert!(matches!(verify(&b,&n,&p),Err(Error::Proof(0,_))));
    }
    #[test]
    fn stale_root_receipt_after_transitive_upgrade_rejected() {
        let n=diamond();let p=policy();let original=emit(&n,&p);
        let mut changed=n.clone();changed[0].version="2.0.0";
        let mut newer=emit(&changed,&p);
        // APR0 empty-clause fixtures are 272 bytes; every entry is 308 bytes.
        let entry=32+4+264+PROOF.len();
        let root=16+3*entry;
        newer[root+36..].copy_from_slice(&original[root+36..]);
        assert!(matches!(verify(&newer,&changed,&p),Err(Error::Proof(3,_))));
    }
    #[test]
    fn truncated_trailing_count_and_length_mutations_rejected() {
        let n=diamond();let p=policy();let b=emit(&n,&p);
        for end in 0..b.len() { assert!(decode(&b[..end],n.len(),&p).is_err()); }
        let mut trailing=b.clone();trailing.push(0);
        assert_eq!(verify(&trailing,&n,&p),Err(Error::Format));
        let mut count=b.clone();count[4..8].copy_from_slice(&1u32.to_be_bytes());
        assert_eq!(verify(&count,&n,&p),Err(Error::Graph));
        let mut oversized=b;oversized[48..52].copy_from_slice(&u32::MAX.to_be_bytes());
        assert_eq!(verify(&oversized,&n,&p),Err(Error::Limit));
    }
    #[test]
    fn resource_and_identity_limits() {
        let n=diamond(); let mut p=policy();let b=emit(&n,&p);
        p.fuel_per_node=MAX_FUEL+1;
        assert_eq!(verify(&b,&n,&p),Err(Error::Policy));
        let p=policy();let mut changed=n.clone();changed[0].name="bad name";
        assert_eq!(verify(&b,&changed,&p),Err(Error::Identity));
        let mut changed=n.clone();changed[0].mir=b"";
        assert_eq!(verify(&b,&changed,&p),Err(Error::Limit));
    }
}
