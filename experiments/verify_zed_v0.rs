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
// Read a selected member from the same archive bytes checked against
// the lock. No filesystem extraction. Bound both expanded bytes and file count.
fn archive_manifest(archive: &[u8]) -> Result<String> {
    archive_member(archive, ".zpkg.toml")
}
fn archive_member(archive: &[u8], wanted: &str) -> Result<String> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    const LIMIT: usize = 16 * 1024 * 1024;
    let mut child = Command::new("/usr/bin/gzip")
        .env_clear()
        .arg("-dc")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "gzip unavailable")?;
    let mut stdin = child.stdin.take().ok_or("gzip stdin")?;
    let stdout = child.stdout.take().ok_or("gzip stdout")?;
    let mut data = Vec::new();
    std::thread::scope(|scope| -> Result<()> {
        let writer = scope.spawn(move || stdin.write_all(archive));
        let read = stdout.take(LIMIT as u64 + 1).read_to_end(&mut data);
        if read.is_err() || data.len() > LIMIT {
            let _ = child.kill();
        }
        let status = child.wait().map_err(|_| "gzip wait")?;
        if writer.join().map_err(|_| "gzip writer")?.is_err()
            || read.is_err()
            || !status.success()
            || data.len() > LIMIT
        {
            return Err("invalid or oversized gzip".into());
        }
        Ok(())
    })?;
    fn octal(b: &[u8]) -> Result<usize> {
        let s = std::str::from_utf8(b)
            .map_err(|_| "tar number")?
            .trim_end_matches(['\0', ' '])
            .trim_start_matches(' ');
        usize::from_str_radix(s, 8).map_err(|_| "tar number".into())
    }
    let mut rest = &data[..];
    let mut member = None;
    let mut names = std::collections::BTreeSet::new();
    while rest.len() >= 512 {
        let h = &rest[..512];
        if h.iter().all(|&v| v == 0) {
            if rest.len() < 1024 || rest.len() % 512 != 0 || rest.iter().any(|&v| v != 0) {
                return Err("tar trailer".into());
            }
            return member.ok_or_else(|| format!("missing {wanted}"));
        }
        let sum: usize = h
            .iter()
            .enumerate()
            .map(|(i, &b)| {
                if (148..156).contains(&i) {
                    32
                } else {
                    b as usize
                }
            })
            .sum();
        if sum != octal(&h[148..156])?
            || &h[257..262] != b"ustar"
            || h[156] != b'0'
            || h[345..500].iter().any(|&v| v != 0)
        {
            return Err("unsupported tar header".into());
        }
        let name = std::str::from_utf8(&h[..100])
            .map_err(|_| "tar name")?
            .trim_end_matches('\0');
        if name.contains(['\0', '\\'])
            || name.split('/').any(|p| matches!(p, "" | "." | ".."))
            || names.len() >= 1024
            || !names.insert(name)
        {
            return Err("ambiguous archive path".into());
        }
        let len = octal(&h[124..136])?;
        if len > LIMIT {
            return Err("tar entry too large".into());
        }
        // The loan profile covers exactly one compilation unit. Never silently
        // ignore additional modules, generated code or native libraries.
        if wanted == "main.atto" && !matches!(name, ".zpkg.toml" | "main.atto") {
            return Err("unsupported loan profile archive member".into());
        }
        if name == wanted {
            if len > 65536 {
                return Err("member too large".into());
            }
            member = Some(
                std::str::from_utf8(rest.get(512..512 + len).ok_or("short member")?)
                    .map_err(|_| "member encoding")?
                    .to_owned(),
            );
        }
        rest = rest
            .get(512 + len.div_ceil(512) * 512..)
            .ok_or("short tar entry")?;
    }
    Err("missing tar trailer".into())
}

// Exact version subset. Reject all unrecognized sections, including build
// and native dependencies, until their separate resolution rules are modeled.
fn dependencies(text: &str, pin: &Pin, prior: &[Input]) -> Result<Vec<usize>> {
    let mut lines = text.lines().filter(|s| !s.is_empty());
    if lines.next() != Some("[package]") {
        return Err("missing package".into());
    }
    let org = field(lines.next().ok_or("missing org")?, "org")?;
    let name = field(lines.next().ok_or("missing name")?, "name")?;
    let version = field(lines.next().ok_or("missing version")?, "version")?;
    if format!("{org}/{name}") != pin.id
        || org.contains('/')
        || name.contains('/')
        || version != pin.version
    {
        return Err("manifest identity mismatch".into());
    }
    let mut lines = lines.peekable();
    if lines.peek() == Some(&"[package.repository]") {
        lines.next();
        if field(lines.next().ok_or("missing vcs")?, "vcs")? != "git"
            || field(lines.next().ok_or("missing repository")?, "url")?
                != format!("https://github.com/{org}/{name}")
        {
            return Err("unsupported package repository".into());
        }
    }
    let mut edges = Vec::new();
    if let Some(section) = lines.next() {
        if section != "[dependencies]" {
            return Err("unsupported manifest section".into());
        }
        for line in lines {
            let (key, _) = line.split_once(" = ").ok_or("dependency syntax")?;
            let id = key
                .strip_prefix('"')
                .and_then(|k| k.strip_suffix('"'))
                .ok_or("dependency id")?;
            let requested = field(line, key)?;
            let idx = prior
                .iter()
                .position(|x| x.pin.id == id)
                .ok_or("unresolved or unordered dependency")?;
            if requested.strip_prefix('=').unwrap_or(requested) != prior[idx].pin.version
                || edges.contains(&idx)
            {
                return Err("duplicate or mismatched dependency".into());
            }
            edges.push(idx);
        }
    }
    edges.sort_unstable();
    Ok(edges)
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
        if !matches!(fields.len(), 6 | 7) {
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
        let asserted = if fields.len() == 6 || fields[6] == "-" {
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
        let deps = dependencies(&archive_manifest(&archive)?, &pin, &inputs)?;
        if fields.len() == 7 && asserted != deps {
            return Err("plan disagrees with package dependencies".into());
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
#[cfg(all(atto_c_loan_replay, not(atto_loan_replay)))]
compile_error!("C projection requires atto_loan_replay for artifact comparison");

#[cfg(atto_c_loan_replay)]
fn projection(checker: &Path, source: &[u8], wire: &[u8]) -> Result<()> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    if !checker.is_absolute() || source.len() > 4096 || wire.len() > 4096 {
        return Err("unsupported C projection input".into());
    }
    let mut child = Command::new(checker)
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "C checker unavailable")?;
    let write = {
        let mut pipe = child.stdin.take().expect("piped stdin");
        pipe.write_all(&(source.len() as u32).to_be_bytes())
            .and_then(|_| pipe.write_all(source))
            .and_then(|_| pipe.write_all(wire))
    };
    let out = child.wait_with_output().map_err(|_| "C checker wait")?;
    if write.is_err() || !out.status.success() || out.stdout != b"ATTO_LOAN_PROJECTION_V1\n" {
        return Err("C projection rejected".into());
    }
    Ok(())
}

// The consumer selects the strict executable. No bundle flag can disable
// replay. This supplements APB0 with a compiler-dependent check and does
// not derive the consumer's byte ranges from class layout.
#[cfg(atto_loan_replay)]
fn replay(inputs: &[Input]) -> Result<()> {
    for input in inputs {
        let source = archive_member(&input.archive, "main.atto")?;
        atto_compiler::loan_output_check::check_outputs(&source, &input.artifact, &input.mir)
            .map_err(|_| {
                format!(
                    "loan output mismatch for {}@{}",
                    input.pin.id, input.pin.version
                )
            })?;
        #[cfg(atto_c_loan_replay)]
        projection(
            Path::new(env!("ATTO_LOAN_CHECKER")),
            source.as_bytes(),
            &input.mir,
        )
        .map_err(|e| format!("{}@{} {e}", input.pin.id, input.pin.version))?;
    }
    Ok(())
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
    let count = pkg::verify(&bytes, &nodes(&inputs), &policy)
        .map(|v| v.checked_nodes)
        .map_err(|e| format!("{e:?}"))?;
    #[cfg(atto_loan_replay)]
    {
        if target != "wasm32-shared-class-loan-v1" {
            return Err("unsupported loan target".into());
        }
        replay(&inputs)?;
    }
    Ok(count)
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
        #[cfg(atto_c_loan_replay)]
        Ok(n) => println!("HOST_MODEL disjoint-bytes-v0 SAME_COMPILER shared-class-loan-v1 C11_PROJECTION_V1 nodes={n}"),
        #[cfg(all(atto_loan_replay, not(atto_c_loan_replay)))]
        Ok(n) => {
            println!("HOST_MODEL disjoint-bytes-v0 SAME_COMPILER shared-class-loan-v1 nodes={n}")
        }
        #[cfg(not(atto_loan_replay))]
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
    #[cfg(atto_c_loan_replay)]
    #[test]
    fn independent_projection() {
        let checker = Path::new(env!("ATTO_LOAN_CHECKER"));
        let src = "define class C as pub let int x = 21; end pub fnc main(): int { val c = new C(); val d = new C(); val v = borrow! d; val w = borrow! c; return w.x + v.x + d.x; }";
        let (_, wire) = atto_compiler::compile_with_shared_class_loan_wire(src).unwrap();
        let check = |s: &str, w: &str| projection(checker, s.as_bytes(), w.as_bytes());
        check(src, &wire).unwrap();
        for bad in [
            wire.replace("4:1,3:2", "4:1"),
            wire.replace("|I|3|2|", "|I|3|1|"),
            wire.replace("|E|4|1|", "|E|4|2|"),
            wire.replace("|2|0|0\nP|6", "|-|0|0\nP|6"),
            wire.replace("P|1|", "P|01|"),
            format!("{wire}\0"),
        ] {
            assert_ne!(bad, wire);
            assert!(check(src, &bad).is_err());
        }
        for bad in [
            src.replace("borrow! d", "borrow! c"),
            src.replace("v.x", "w.x"),
            src.replace("val w", "val v"),
            src.replace("borrow! d", "borrow! mut d"),
            src.replace("21", "021"),
            format!("{src}\0"),
            format!("{src} unexpected"),
        ] {
            assert!(check(&bad, &wire).is_err());
        }
        for path in ["relative", "/dev/null/absent", "/bin/true"] {
            assert!(projection(Path::new(path), src.as_bytes(), wire.as_bytes()).is_err());
        }
    }
    #[test]
    fn offline_snapshot() {
        #[cfg(atto_loan_replay)]
        let target = "wasm32-shared-class-loan-v1";
        #[cfg(not(atto_loan_replay))]
        let target = "model";
        let dir = std::env::temp_dir().join(format!("atto-zed-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let mut lock = "version = 1\n".to_owned();
        for (i, name) in ["base", "middle", "root"].iter().enumerate() {
            let dep = if i == 2 {
                "\n[dependencies]\n\"example/middle\" = \"=1.2.3\"\n"
            } else if i == 1 {
                "\n[dependencies]\n\"example/base\" = \"=1.2.3\"\n"
            } else {
                ""
            };
            fs::write(
                dir.join(".zpkg.toml"),
                format!(
                    "[package]\norg = \"example\"\nname = \"{name}\"\nversion = \"1.2.3\"\n\n[package.repository]\nvcs = \"git\"\nurl = \"https://github.com/example/{name}\"\n{dep}"
                ),
            )
            .unwrap();
            #[cfg(atto_loan_replay)]
            let source = format!("define class C as pub let int x = {}; end pub fnc main(): int {{ val c = new C(); val v = borrow! c; return v.x + v.x; }}", 20+i);
            #[cfg(not(atto_loan_replay))]
            let source = name;
            fs::write(dir.join("main.atto"), &source).unwrap();
            assert!(std::process::Command::new("tar")
                .current_dir(&dir)
                .args([
                    "--format=ustar",
                    "-czf",
                    &format!("{i}.tar.gz"),
                    "main.atto",
                    ".zpkg.toml"
                ])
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
            #[cfg(atto_loan_replay)]
            {
                let (wasm, wire) =
                    atto_compiler::compile_with_shared_class_loan_wire(&source).unwrap();
                fs::write(dir.join(format!("{i}.artifact")), wasm).unwrap();
                fs::write(dir.join(format!("{i}.mir")), wire).unwrap();
                fs::write(dir.join(format!("{i}.build")), "loan-test").unwrap();
            }
            #[cfg(not(atto_loan_replay))]
            for ext in ["build", "mir", "artifact"] {
                fs::write(dir.join(format!("{i}.{ext}")), ext).unwrap();
            }
        }
        let plan =
            "example/base 8 0 4 4 8 -\nexample/middle 8 0 4 4 8 0\nexample/root 8 0 4 4 8 1\n";
        let lockpath = dir.join(".zpkg.lock");
        let graph = dir.join("consumer.plan");
        let receipt = dir.join("proof.apb");
        fs::write(&lockpath, &lock).unwrap();
        fs::write(&graph, plan).unwrap();
        let inputs = load(&dir).unwrap();
        assert_eq!(inputs[1].deps, vec![0]);
        assert_eq!(inputs[2].deps, vec![1]);
        let root = archive_manifest(&inputs[2].archive).unwrap();
        for bad in [
            root.replace("=1.2.3", "=1.2.4"),
            root.replace("example/middle", "example/missing"),
            root.replace("root", "other"),
            root.replace("github.com/example/root", "github.com/example/other"),
            format!("{root}[build-dependencies]\n"),
            format!("{root}\"example/middle\" = \"1.2.3\"\n"),
        ] {
            assert!(dependencies(&bad, &inputs[2].pin, &inputs[..2]).is_err());
        }
        assert!(archive_manifest(b"invalid gzip").is_err());
        fs::write(
            &graph,
            "example/base 8 0 4 4 8\nexample/middle 8 0 4 4 8\nexample/root 8 0 4 4 8\n",
        )
        .unwrap();
        let p = Policy {
            epoch: 7,
            target: target.as_bytes(),
            required_properties: 1,
            fuel_per_node: 100000,
        };
        fs::write(&receipt, pkg::tests::emit(&nodes(&inputs), &p)).unwrap();
        assert_eq!(check(&dir, &receipt, 7, target), Ok(3));
        #[cfg(atto_c_loan_replay)]
        if let Some(output) = std::env::var_os("ATTO_ZED_EXPORT_FIXTURE") {
            let output = Path::new(&output);
            fs::create_dir(output).unwrap();
            for name in [".zpkg.lock", "consumer.plan", "proof.apb"] {
                fs::copy(dir.join(name), output.join(name)).unwrap();
            }
            for i in 0..inputs.len() {
                for ext in ["tar.gz", "build", "mir", "artifact"] {
                    let name = format!("{i}.{ext}");
                    fs::copy(dir.join(&name), output.join(&name)).unwrap();
                }
            }
            fs::write(output.join("epoch"), "7\n").unwrap();
        }
        assert!(check(&dir, &receipt, 8, target).is_err());
        assert!(check(&dir, &receipt, 7, "other").is_err());
        if let Some(bin) = std::env::var_os("ATTO_ZED_TEST_BIN") {
            let run = || {
                std::process::Command::new(&bin)
                    .arg(&dir)
                    .arg(&receipt)
                    .args(["7", target])
                    .output()
                    .unwrap()
            };
            let ok = run();
            assert!(ok.status.success());
            #[cfg(atto_c_loan_replay)]
            assert_eq!(ok.stdout,b"HOST_MODEL disjoint-bytes-v0 SAME_COMPILER shared-class-loan-v1 C11_PROJECTION_V1 nodes=3\n");
            #[cfg(all(atto_loan_replay, not(atto_c_loan_replay)))]
            assert_eq!(
                ok.stdout,
                b"HOST_MODEL disjoint-bytes-v0 SAME_COMPILER shared-class-loan-v1 nodes=3\n"
            );
            #[cfg(not(atto_loan_replay))]
            assert_eq!(ok.stdout, b"HOST_MODEL disjoint-bytes-v0 nodes=3\n");
            fs::write(&graph, "example/root 8 0 4 4 8 -\n").unwrap();
            assert_eq!(run().status.code(), Some(1));
            fs::write(&graph, plan).unwrap();
        }
        #[cfg(atto_loan_replay)]
        {
            // Fresh, internally valid APB0s still must not authenticate false
            // evidence. Change just the transitive input, keeping root intact.
            for (ext, altered) in [
                ("artifact", inputs[1].artifact.clone()),
                (
                    "mir",
                    String::from_utf8(inputs[0].mir.clone())
                        .unwrap()
                        .replace("2:1,2:1", "2:1")
                        .into_bytes(),
                ),
            ] {
                let path = dir.join(format!("0.{ext}"));
                let original = fs::read(&path).unwrap();
                assert_ne!(original, altered);
                fs::write(&path, altered).unwrap();
                let bad = load(&dir).unwrap();
                let fresh = pkg::tests::emit(&nodes(&bad), &p);
                assert!(pkg::verify(&fresh, &nodes(&bad), &p).is_ok());
                fs::write(&receipt, fresh).unwrap();
                assert_eq!(
                    check(&dir, &receipt, 7, target).unwrap_err(),
                    "loan output mismatch for example/base@1.2.3"
                );
                fs::write(&path, original).unwrap();
            }
            let weaker = Policy {
                target: b"model",
                ..p
            };
            fs::write(&receipt, pkg::tests::emit(&nodes(&inputs), &weaker)).unwrap();
            assert_eq!(
                check(&dir, &receipt, 7, "model").unwrap_err(),
                "unsupported loan target"
            );
            fs::write(&receipt, pkg::tests::emit(&nodes(&inputs), &p)).unwrap();
        }
        fs::write(&lockpath, lock.replace("file:///trusted", "file:///other")).unwrap();
        assert!(check(&dir, &receipt, 7, target).is_err());
        fs::write(&lockpath, format!("{lock}\n[[tool]]\n")).unwrap();
        assert!(load(&dir).is_err());
        fs::write(&lockpath, &lock).unwrap();
        fs::write(&graph, plan.replace("4 8 0", "4 8 -")).unwrap();
        assert!(load(&dir).err().unwrap().contains("plan disagrees"));
        assert!(check(&dir, &receipt, 7, target).is_err());
        fs::write(&graph, plan).unwrap();
        #[cfg(atto_loan_replay)]
        for members in [
            &[".zpkg.toml"][..],
            &[".zpkg.toml", "main.atto", "consumer.plan"][..],
        ] {
            let bytes = std::process::Command::new("tar")
                .current_dir(&dir)
                .args(["--format=ustar", "-czf", "-"])
                .args(members)
                .output()
                .unwrap();
            assert!(bytes.status.success());
            assert!(archive_manifest(&bytes.stdout).is_ok());
            assert!(archive_member(&bytes.stdout, "main.atto").is_err());
        }
        let mut tampered = inputs[0].archive.clone();
        tampered[0] ^= 1;
        fs::write(dir.join("0.tar.gz"), tampered).unwrap();
        assert!(check(&dir, &receipt, 7, target)
            .unwrap_err()
            .contains("archive mismatch"));
        fs::remove_dir_all(dir).unwrap();
    }
}
