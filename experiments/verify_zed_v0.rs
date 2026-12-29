#![forbid(unsafe_code)]
// AI-assisted OpenAI ChatGPT. Consumer-selected local inputs only.
// This narrow reader accepts a canonical subset of Zed v1 TOML.
#[path = "package_bound_receipt_v0.rs"]
mod pkg;
use pkg::{bound, Node, Policy};
use std::{fs::File, io::Read, path::Path};

type Result<T> = std::result::Result<T, String>;
fn read(path: &Path, budget: &mut usize, cap: usize) -> Result<Vec<u8>> {
    let limit = cap.min(*budget);
    let mut bytes = Vec::new();
    let file = File::open(path).map_err(|e| format!("{} {e}", path.display()))?;
    if !file.metadata().map_err(|e| e.to_string())?.is_file() {
        return Err("regular file required".into());
    }
    file.take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.is_empty() || bytes.len() > limit {
        return Err("empty or oversized input".into());
    }
    *budget -= bytes.len();
    Ok(bytes)
}
fn num(s: &str) -> Result<u32> {
    let n = s.parse::<u32>().map_err(|_| "invalid number")?;
    if n.to_string() != s {
        return Err("noncanonical number".into());
    }
    Ok(n)
}
fn field<'a>(s: &'a str, key: &str) -> Result<&'a str> {
    let v = s
        .strip_prefix(&format!("{key} = \""))
        .and_then(|v| v.strip_suffix('"'))
        .ok_or("unsupported lock field")?;
    if v.is_empty()
        || !v
            .bytes()
            .all(|b| b.is_ascii_graphic() && b != b'"' && b != b'\\')
    {
        return Err("unsupported lock value".into());
    }
    Ok(v)
}
struct Pin {
    id: String,
    version: String,
    sha: String,
    size: usize,
}
fn pins(lock: &str) -> Result<Vec<Pin>> {
    let mut blocks = lock
        .strip_suffix('\n')
        .ok_or("missing final LF")?
        .split("\n\n");
    if blocks.next() != Some("version = 1") {
        return Err("unsupported lock version".into());
    }
    let mut pins = Vec::new();
    for block in blocks {
        if pins.len() >= 32 {
            return Err("too many pins".into());
        }
        let lines: Vec<_> = block.split('\n').take(11).collect();
        if lines.len() != 10 || lines[0] != "[[package]]" {
            return Err("unsupported lock table".into());
        }
        let org = field(lines[1], "org")?;
        let name = field(lines[2], "name")?;
        for slug in [org, name] {
            if slug.starts_with('-')
                || slug.ends_with('-')
                || !slug
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            {
                return Err("invalid slug".into());
            }
        }
        let id = format!("{org}/{name}");
        if pins.iter().any(|p: &Pin| p.id == id) {
            return Err("duplicate pin".into());
        }
        let version = field(lines[3], "version")?.to_owned();
        let sha = field(lines[4], "sha256")?.to_owned();
        let size = num(lines[5].strip_prefix("size = ").ok_or("missing size")?)? as usize;
        if size == 0 || field(lines[6], "format")? != "tar.gz" {
            return Err("unsupported archive".into());
        }
        field(lines[7], "vcs_tag")?;
        let rev = field(lines[8], "vcs_commit")?;
        if !(rev.len() == 40 && rev.bytes().all(|b| b.is_ascii_hexdigit())
            || rev == format!("artifact-sha256:{sha}"))
        {
            return Err("unsupported revision".into());
        }
        field(lines[9], "source")?;
        pins.push(Pin {
            id,
            version,
            sha,
            size,
        });
    }
    if pins.is_empty() {
        return Err("empty lock".into());
    }
    Ok(pins)
}
struct Input {
    pin: Pin,
    archive: Vec<u8>,
    mir: Vec<u8>,
    artifact: Vec<u8>,
    build: Vec<u8>,
    deps: Vec<usize>,
    ranges: bound::Ranges,
    digest: [u8; 32],
}
fn load(dir: &Path) -> Result<Vec<Input>> {
    let mut budget = 16 * 1024 * 1024;
    let lock = read(&dir.join(".zpkg.lock"), &mut budget, 65536)?;
    let mut pins = pins(std::str::from_utf8(&lock).map_err(|_| "lock encoding")?)?;
    let lock_digest = bound::hash(b"zed-lock-v1", &lock).map_err(|_| "hash")?;
    let plan = read(&dir.join("consumer.plan"), &mut budget, 65536)?;
    let mut inputs = Vec::new();
    for (i, line) in std::str::from_utf8(&plan)
        .map_err(|_| "plan encoding")?
        .lines()
        .enumerate()
    {
        let fields: Vec<_> = line.split(' ').take(8).collect();
        if fields.len() != 7 {
            return Err("invalid plan row".into());
        }
        let index = pins
            .iter()
            .position(|p| p.id == fields[0])
            .ok_or("unknown or repeated pin")?;
        let pin = pins.remove(index);
        let ranges = bound::Ranges {
            size: num(fields[1])?,
            a_start: num(fields[2])?,
            a_end: num(fields[3])?,
            b_start: num(fields[4])?,
            b_end: num(fields[5])?,
        };
        let deps = if fields[6] == "-" {
            vec![]
        } else {
            fields[6]
                .split(',')
                .take(33)
                .map(|s| num(s).map(|v| v as usize))
                .collect::<Result<Vec<_>>>()?
        };
        let mut file = |ext: &str| {
            read(
                &dir.join(format!("{i}.{ext}")),
                &mut budget,
                8 * 1024 * 1024,
            )
        };
        let archive = file("tar.gz")?;
        let sha = bound::sha256(&archive).map_err(|_| "hash")?;
        let hex: String = sha.iter().map(|b| format!("{b:02x}")).collect();
        if archive.len() != pin.size || hex != pin.sha {
            return Err(format!("archive mismatch for {}", pin.id));
        }
        let digest = pkg::package_digest(&archive).map_err(|_| "payload digest")?;
        let mut build = lock_digest.to_vec();
        build.extend(file("build")?);
        inputs.push(Input {
            pin,
            archive,
            mir: file("mir")?,
            artifact: file("artifact")?,
            build,
            deps,
            ranges,
            digest,
        });
    }
    if !pins.is_empty() {
        return Err("missing pin".into());
    }
    Ok(inputs)
}
fn nodes(inputs: &[Input]) -> Vec<Node<'_>> {
    inputs
        .iter()
        .map(|i| Node {
            name: &i.pin.id,
            version: &i.pin.version,
            locked_payload: i.digest,
            payload: &i.archive,
            build_context: &i.build,
            mir: &i.mir,
            artifact: &i.artifact,
            ranges: i.ranges,
            deps: &i.deps,
        })
        .collect()
}
fn check(dir: &Path, bundle: &Path, epoch: u32, target: &str) -> Result<usize> {
    let inputs = load(dir)?;
    let bytes = read(bundle, &mut (16 * 1024 * 1024), 16 * 1024 * 1024)?;
    let policy = Policy {
        epoch,
        target: target.as_bytes(),
        required_properties: pkg::DISJOINT_BYTES,
        fuel_per_node: 100000,
    };
    pkg::verify(&bytes, &nodes(&inputs), &policy)
        .map(|v| v.checked_nodes)
        .map_err(|e| format!("{e:?}"))
}
fn main() {
    let args: Vec<_> = std::env::args().collect();
    let result = match args.as_slice() {
        [_, dir, bundle, epoch, target] => {
            num(epoch).and_then(|e| check(Path::new(dir), Path::new(bundle), e, target))
        }
        _ => Err("usage: verify-zed TRUSTED_SNAPSHOT BUNDLE EPOCH TARGET".into()),
    };
    match result {
        Ok(n) => println!("HOST_MODEL disjoint-bytes-v0 nodes={n}"),
        Err(e) => {
            eprintln!("REJECT {e}");
            std::process::exit(1)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn offline_snapshot() {
        let dir = std::env::temp_dir().join(format!("atto-zed-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let mut lock = "version = 1\n".to_owned();
        for (i, name) in ["base", "root"].iter().enumerate() {
            fs::write(dir.join("input"), name).unwrap();
            assert!(std::process::Command::new("tar")
                .current_dir(&dir)
                .args(["-czf", &format!("{i}.tar.gz"), "input"])
                .status()
                .unwrap()
                .success());
            let payload = fs::read(dir.join(format!("{i}.tar.gz"))).unwrap();
            let hex: String = bound::sha256(&payload)
                .unwrap()
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect();
            lock.push_str(&format!(
                r#"
[[package]]
org = "example"
name = "{name}"
version = "1.2.3"
sha256 = "{hex}"
size = {}
format = "tar.gz"
vcs_tag = "v1.2.3"
vcs_commit = "artifact-sha256:{hex}"
source = "file:///trusted"
"#,
                payload.len()
            ));
            for ext in ["build", "mir", "artifact"] {
                fs::write(dir.join(format!("{i}.{ext}")), ext).unwrap();
            }
        }
        let plan = "example/base 8 0 4 4 8 -\nexample/root 8 0 4 4 8 0\n";
        let lockpath = dir.join(".zpkg.lock");
        let graph = dir.join("consumer.plan");
        let receipt = dir.join("proof.apb");
        fs::write(&lockpath, &lock).unwrap();
        fs::write(&graph, plan).unwrap();
        let inputs = load(&dir).unwrap();
        let p = Policy {
            epoch: 7,
            target: b"model",
            required_properties: 1,
            fuel_per_node: 100000,
        };
        fs::write(&receipt, pkg::tests::emit(&nodes(&inputs), &p)).unwrap();
        assert_eq!(check(&dir, &receipt, 7, "model"), Ok(2));
        assert!(check(&dir, &receipt, 8, "model").is_err());
        assert!(check(&dir, &receipt, 7, "other").is_err());
        if let Some(bin) = std::env::var_os("ATTO_ZED_TEST_BIN") {
            let run = || {
                std::process::Command::new(&bin)
                    .arg(&dir)
                    .arg(&receipt)
                    .args(["7", "model"])
                    .output()
                    .unwrap()
            };
            let ok = run();
            assert!(ok.status.success());
            assert_eq!(ok.stdout, b"HOST_MODEL disjoint-bytes-v0 nodes=2\n");
            fs::write(&graph, "example/root 8 0 4 4 8 -\n").unwrap();
            assert_eq!(run().status.code(), Some(1));
            fs::write(&graph, plan).unwrap();
        }
        fs::write(&lockpath, lock.replace("file:///trusted", "file:///other")).unwrap();
        assert!(check(&dir, &receipt, 7, "model").is_err());
        fs::write(&lockpath, format!("{lock}\n[[tool]]\n")).unwrap();
        assert!(load(&dir).is_err());
        fs::write(&lockpath, &lock).unwrap();
        fs::write(&graph, plan.replace("4 8 0", "4 8 -")).unwrap();
        assert!(check(&dir, &receipt, 7, "model").is_err());
        fs::write(&graph, plan).unwrap();
        let mut tampered = inputs[0].archive.clone();
        tampered[0] ^= 1;
        fs::write(dir.join("0.tar.gz"), tampered).unwrap();
        assert!(check(&dir, &receipt, 7, "model")
            .unwrap_err()
            .contains("archive mismatch"));
        fs::remove_dir_all(dir).unwrap();
    }
}
