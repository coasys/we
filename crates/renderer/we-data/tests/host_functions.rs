//! The conformance gate for the function catalogs:
//! `packages/schema-system/conformance/vectors/function-catalogs.json`
//! (spec: `docs/spec/host-functions/`) against the we-data natives. The
//! vector file is the spec — `options` decodes through `Value::from_json`,
//! `result` compares through `Value::to_json`.
//!
//! Cases this renderer does not pass yet are listed by id in
//! `tests/vectors/function_catalogs_gaps.txt` and run inverted, as the
//! template conformance spec asks: a gap that closes fails until it is
//! taken off the list, and a new failure is never hidden among the old.
use std::collections::BTreeSet;

use serde::Deserialize;
use we_data::run_host_function;
use we_expr::Value;

const VECTORS: &str =
    include_str!("../../../../packages/schema-system/conformance/vectors/function-catalogs.json");
const GAPS: &str = include_str!("vectors/function_catalogs_gaps.txt");

#[derive(Deserialize)]
struct VectorFile {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    id: String,
    #[serde(rename = "fn")]
    function: Option<String>,
    #[serde(default)]
    options: serde_json::Value,
    #[serde(default)]
    result: serde_json::Value,
    #[serde(default)]
    retired: Option<String>,
}

fn gaps() -> BTreeSet<&'static str> {
    GAPS.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .collect()
}

#[test]
fn function_catalog_vectors_match_or_are_known_gaps() {
    let file: VectorFile = serde_json::from_str(VECTORS).expect("function-catalogs.json parses");
    assert!(file.cases.len() > 100, "the table silently shrank");
    let gaps = gaps();
    let mut new_failures = Vec::new();
    let mut closed_gaps = Vec::new();
    let mut passed = 0;
    for case in file.cases.iter().filter(|c| c.retired.is_none()) {
        let Some(function) = case.function.as_deref() else {
            continue;
        };
        let options = Value::from_json(&case.options);
        let got = run_host_function(function, &options).to_json();
        let ok = got == case.result;
        let gap = gaps.contains(case.id.as_str());
        match (ok, gap) {
            (true, false) => passed += 1,
            (true, true) => closed_gaps.push(case.id.clone()),
            (false, false) => new_failures.push(format!(
                "{}\n  expected: {}\n  got:      {got}",
                case.id, case.result
            )),
            (false, true) => {}
        }
    }
    eprintln!(
        "function-catalogs: {passed} pass, {} known gaps",
        gaps.len()
    );
    assert!(
        closed_gaps.is_empty(),
        "gaps now pass, take them off the list: {closed_gaps:?}"
    );
    assert!(
        new_failures.is_empty(),
        "new failures:\n{}",
        new_failures.join("\n")
    );
}
