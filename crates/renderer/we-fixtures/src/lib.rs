//! The recorded renderer test fixtures, read one checked way.
//!
//! The fixtures (the Coasys snapshot, the bundle it was recorded against, its
//! images, the `localeCompare` vectors and the render gate's tree baselines)
//! are generated data, about 120k lines. They are not in dev's tree. They live
//! on the tag `renderer-fixtures-v1`, and `scripts/fetch-fixtures.sh` writes
//! them into the working tree.
//!
//! A test asks this crate for a fixture by its path under `crates/renderer`.
//! On the first ask in a process the crate checks every file in
//! `fixtures/MANIFEST.sha256`. If one is missing, it runs the fetch script
//! once. If a file is still missing or its sha256 is different from the
//! manifest, the ask panics with what to run. It never hands a test a
//! fixture that the manifest does not pin.
//!
//! `WE_FIXTURES_OFFLINE=1` turns off the automatic fetch.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, OnceLock};

use sha2::{Digest, Sha256};

/// `fixtures/MANIFEST.sha256`: one `<sha256>  <path>` line per fixture.
pub const MANIFEST: &str = include_str!("../../fixtures/MANIFEST.sha256");

/// The bundle the snapshot and the render gates were recorded against. It is
/// a pinned copy, not the live `bundles/coasys.bundle.json`.
pub const COASYS_BUNDLE: &str = "fixtures/coasys/coasys.bundle.json";
/// The Coasys space recorded from the web app (`fixtures/coasys/README.md`).
pub const COASYS_SNAPSHOT: &str = "fixtures/coasys/snapshot.json";
/// The images the recorded routes paint, by address.
pub const COASYS_MEDIA: &str = "fixtures/coasys/media";

/// `crates/renderer`.
pub fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("we-fixtures sits in crates/renderer")
        .to_path_buf()
}

/// The manifest as `(path, sha256)` pairs.
pub fn manifest() -> impl Iterator<Item = (&'static str, &'static str)> {
    MANIFEST.lines().filter_map(|line| {
        let (sum, path) = line.split_once("  ")?;
        Some((path.trim(), sum.trim()))
    })
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// The manifest paths that are missing or different from their pin.
fn problems(root: &Path) -> Vec<String> {
    manifest()
        .filter_map(|(path, want)| match std::fs::read(root.join(path)) {
            Err(_) => Some(format!("{path}: missing")),
            Ok(bytes) => {
                let got = sha256_hex(&bytes);
                (got != want).then(|| format!("{path}: sha256 {got}, manifest pins {want}"))
            }
        })
        .collect()
}

fn fetch(root: &Path) -> Result<(), String> {
    let status = Command::new("sh")
        .arg(root.join("scripts/fetch-fixtures.sh"))
        .current_dir(root)
        .status()
        .map_err(|e| format!("could not run scripts/fetch-fixtures.sh: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("scripts/fetch-fixtures.sh exited with {status}"))
    }
}

/// Make sure every pinned fixture is there, fetching once if it is not.
/// Returns the reason when they cannot be made available.
pub fn ensure() -> Result<(), String> {
    static READY: OnceLock<Result<(), String>> = OnceLock::new();
    READY
        .get_or_init(|| {
            let root = root();
            let first = problems(&root);
            if first.is_empty() {
                return Ok(());
            }
            let offline = std::env::var_os("WE_FIXTURES_OFFLINE").is_some();
            let fetched = if offline {
                Err("WE_FIXTURES_OFFLINE is set".to_string())
            } else {
                fetch(&root)
            };
            let after = problems(&root);
            if after.is_empty() {
                return Ok(());
            }
            Err(format!(
                "the recorded renderer fixtures are not available ({}).\n\
                 Run `crates/renderer/scripts/fetch-fixtures.sh` (it needs the tag \
                 renderer-fixtures-v1 from the coasys/we remote).\n{}",
                fetched.err().unwrap_or_else(|| "fetch ran".into()),
                after.join("\n")
            ))
        })
        .clone()
}

/// The absolute path of a pinned fixture. Panics with what to run when the
/// fixtures cannot be made available.
pub fn path(rel: &str) -> PathBuf {
    assert!(
        rel == COASYS_MEDIA || manifest().any(|(p, _)| p == rel),
        "{rel} is not a pinned fixture (fixtures/MANIFEST.sha256)"
    );
    if let Err(why) = ensure() {
        panic!("{why}");
    }
    root().join(rel)
}

/// The text of a pinned fixture, read once per process.
pub fn text(rel: &str) -> &'static str {
    static CACHE: OnceLock<Mutex<HashMap<String, &'static str>>> = OnceLock::new();
    let cache = CACHE.get_or_init(Default::default);
    if let Some(text) = cache.lock().unwrap().get(rel) {
        return text;
    }
    let path = path(rel);
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("reading {}: {e}", path.display()));
    let text: &'static str = Box::leak(text.into_boxed_str());
    cache.lock().unwrap().insert(rel.to_string(), text);
    text
}

/// [`COASYS_BUNDLE`]'s text.
pub fn coasys_bundle() -> &'static str {
    text(COASYS_BUNDLE)
}

/// [`COASYS_SNAPSHOT`]'s text.
pub fn coasys_snapshot() -> &'static str {
    text(COASYS_SNAPSHOT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_lines_parse() {
        let entries: Vec<_> = manifest().collect();
        assert_eq!(entries.len(), MANIFEST.lines().count());
        for (path, sum) in entries {
            assert_eq!(sum.len(), 64, "{path}");
            assert!(!path.starts_with('/'), "{path}");
        }
    }
}
