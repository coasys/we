//! The host-contract conformance vectors
//! (`packages/schema-system/conformance/vectors/contracts.json`, spec:
//! `docs/spec/host-contracts/README.md#conformance`) run against
//! [`UiHost`] for the contracts this renderer provides.
//!
//! A case is skipped, and counted, when it needs what the UI host does not
//! hold: a declared operation (`ops.*`) or a `shell` action as its action or
//! setup, somebody else's write (`peer`), a held backend, or a contract
//! outside [`spec::UI_CONTRACTS`]. Observed members of contracts not
//! provided are left out of the comparison, as the spec says.
//!
//! Cases this host runs but does not pass yet are listed in
//! `tests/contract_gaps.txt` and run inverted: a gap that closes fails until
//! it is taken off the list.
use std::collections::{BTreeMap, BTreeSet};

use base64_free::encode_data_url;
use serde_json::{json, Value as Json};
use we_contracts::{spec, UiHost};

const VECTORS: &str =
    include_str!("../../../../packages/schema-system/conformance/vectors/contracts.json");
const GAPS: &str = include_str!("contract_gaps.txt");

mod base64_free {
    /// A chosen file as the data URL a host stores for a picture; the
    /// bytes stay base64 as the vector wrote them.
    pub fn encode_data_url(ty: &str, b64: &str) -> String {
        format!("data:{ty};base64,{b64}")
    }
}

fn provided_member(path: &str) -> bool {
    spec::member(path).is_some_and(|(c, _)| spec::provides(&c.id))
}

fn action_provided(action: &str) -> bool {
    provided_member(action)
}

/// Decode `$file` and `$read` arguments.
fn decode_arg(host: &UiHost, arg: &Json) -> Json {
    if let Some(f) = arg.get("$file") {
        return json!(encode_data_url(
            f["type"].as_str().unwrap_or(""),
            f["base64"].as_str().unwrap_or("")
        ));
    }
    if let Some(path) = arg.get("$read").and_then(Json::as_array) {
        let mut v = host
            .read(path[0].as_str().unwrap_or(""))
            .unwrap_or(Json::Null);
        for k in &path[1..] {
            v = match k {
                Json::Number(n) => v
                    .get(n.as_u64().unwrap_or(0) as usize)
                    .cloned()
                    .unwrap_or(Json::Null),
                Json::String(s) => v.get(s).cloned().unwrap_or(Json::Null),
                _ => Json::Null,
            };
        }
        return v;
    }
    arg.clone()
}

fn pick(v: &Json, fields: &[&str]) -> Json {
    match v.as_object() {
        Some(o) => Json::Object(
            o.iter()
                .filter(|(k, _)| fields.contains(&k.as_str()))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
        ),
        None => v.clone(),
    }
}

fn map_rows(v: &Json, f: impl Fn(&Json) -> Json) -> Json {
    match v.as_array() {
        Some(a) => Json::Array(a.iter().map(f).collect()),
        None => v.clone(),
    }
}

const PROFILE_FIELDS: &[&str] = &[
    "did",
    "name",
    "firstName",
    "lastName",
    "handle",
    "bio",
    "avatar",
    "coverImage",
    "location",
];

/// A read as the spec compares it: only the fields the member's shape
/// names, host-own entries left out, host stamps and images as markers.
fn project(path: &str, v: &Json) -> Json {
    let host_id = |s: &Json| {
        s.as_str()
            .is_some_and(|s| s.starts_with(we_contracts::host::HOST_PREFIX))
    };
    let v = match path {
        "presence.peers" | "presence.online" | "presence.onlineHere" => map_rows(v, |r| {
            let mut row = pick(
                r,
                &[
                    "did",
                    "name",
                    "avatar",
                    "tone",
                    "activities",
                    "availability",
                ],
            );
            row["focus"] = json!({ "path": r["focus"]["path"] });
            row
        }),
        "viewState.clocks" => match v.as_object() {
            Some(o) => Json::Object(
                o.iter()
                    .map(|(k, c)| {
                        let mut c = c.clone();
                        c.as_object_mut().map(|m| m.remove("atLabel"));
                        (k.clone(), c)
                    })
                    .collect(),
            ),
            None => v.clone(),
        },
        "navigation.viewNav" => map_rows(v, |r| pick(r, &["id", "segment", "path"])),
        "spaceSettings.currentSpace" => pick(
            v,
            &[
                "id",
                "name",
                "description",
                "avatar",
                "coverImage",
                "defaultTemplateId",
                "defaultThemeId",
                "enabledModules",
                "enabledViews",
                "moduleSettings",
                "root",
            ],
        ),
        "identity.readMarkers" => map_rows(v, |r| pick(r, &["nodeId", "lastReadAt"])),
        "spaceSettings.myModuleSettings" => map_rows(v, |r| {
            pick(
                r,
                &[
                    "group", "key", "type", "value", "source", "set", "locked", "lockedBy",
                ],
            )
        }),
        "viewState.panelInstances" => map_rows(v, |r| pick(r, &["panel", "inputs", "title"])),
        "identity.ownProfile" => pick(v, PROFILE_FIELDS),
        "identity.profiles" => map_rows(v, |r| pick(r, PROFILE_FIELDS)),
        "appearance.builtInThemes" | "appearance.installedThemes" | "appearance.spaceThemes" => {
            map_rows(v, |r| pick(r, &["id", "name"]))
        }
        "appearance.templateOverrideOptions" | "appearance.themeOverrideOptions" => Json::Array(
            v.as_array()
                .into_iter()
                .flatten()
                .filter(|o| !host_id(&o["value"]))
                .map(|o| pick(o, &["label", "value"]))
                .collect(),
        ),
        "appearance.switcherGroups" => map_rows(v, |g| json!({ "items": g["items"] })),
        "appearance.currentSwitcherId" | "appearance.currentThemeId" if host_id(v) => {
            json!({ "$host": true })
        }
        // `brand` is recorded as the type of each field.
        "appearance.brand" => match v.as_object() {
            Some(o) => Json::Object(
                o.iter()
                    .map(|(k, x)| {
                        let ty = match x {
                            Json::String(_) => "string",
                            Json::Bool(_) => "boolean",
                            Json::Number(_) => "number",
                            _ => "object",
                        };
                        (k.clone(), json!(ty))
                    })
                    .collect(),
            ),
            None => v.clone(),
        },
        _ => v.clone(),
    };
    markers(&v)
}

/// Stamps and stored images, as the vectors write them.
fn markers(v: &Json) -> Json {
    match v {
        Json::Object(o) => Json::Object(
            o.iter()
                .map(|(k, x)| {
                    let x = match (k.as_str(), x) {
                        ("lastReadAt", Json::String(s))
                            if s.ends_with('Z') && !s.starts_with("2026-11") =>
                        {
                            json!({ "$stamp": true })
                        }
                        ("avatar" | "coverImage", Json::String(s)) if s.starts_with("data:") => {
                            json!({ "$image": true })
                        }
                        _ => markers(x),
                    };
                    (k.clone(), x)
                })
                .collect(),
        ),
        Json::Array(a) => Json::Array(a.iter().map(markers).collect()),
        // JS has one number type: a whole float compares as the integer.
        Json::Number(n) => match n.as_f64() {
            Some(f) if f.fract() == 0.0 && f.abs() < 9e15 => json!(f as i64),
            _ => v.clone(),
        },
        _ => v.clone(),
    }
}

fn read_all(host: &UiHost, observe: &[String]) -> BTreeMap<String, Json> {
    observe
        .iter()
        .filter(|p| provided_member(p))
        .map(|p| (p.clone(), project(p, &host.read(p).unwrap_or(Json::Null))))
        .collect()
}

fn expected(map: &Json, observe: &[String]) -> BTreeMap<String, Json> {
    observe
        .iter()
        .filter(|p| provided_member(p))
        .filter_map(|p| map.get(p).map(|v| (p.clone(), v.clone())))
        .collect()
}

enum Outcome {
    Pass,
    Fail(String),
    Skip(&'static str),
}

fn run_case(file: &Json, case: &Json) -> Outcome {
    let contract = case["contract"].as_str().unwrap_or("");
    if !spec::provides(contract) {
        return Outcome::Skip("data-layer contract");
    }
    if case.get("peer").is_some() {
        return Outcome::Skip("peer write");
    }
    if case.get("backend").is_some() {
        return Outcome::Skip("held backend");
    }
    let setup = case["setup"].as_array().cloned().unwrap_or_default();
    if setup
        .iter()
        .any(|s| !action_provided(s["action"].as_str().unwrap_or("")))
    {
        return Outcome::Skip("setup outside the UI contracts");
    }
    if let Some(a) = case["action"].as_str() {
        if !action_provided(a) {
            return Outcome::Skip("operation or shell action");
        }
    }
    let world = file["worlds"][case["world"].as_str().unwrap_or("")].clone();
    let history: Vec<String> = case["history"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|h| h.as_str().map(str::to_string))
        .collect();
    let mut host = UiHost::new(world, &history, case["address"].as_str().unwrap_or("/"))
        .with_entities(&file["entities"]);
    for s in &setup {
        let args: Vec<Json> = s["args"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|a| decode_arg(&host, a))
            .collect();
        host.invoke(s["action"].as_str().unwrap_or(""), &args);
    }
    let observe: Vec<String> = case["observe"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|o| o.as_str().map(str::to_string))
        .collect();
    let mut diffs = vec![];
    let mut check = |label: &str, got: BTreeMap<String, Json>, want: BTreeMap<String, Json>| {
        for (k, w) in &want {
            let g = got.get(k).cloned().unwrap_or(Json::Null);
            if &g != w {
                diffs.push(format!("{label} {k}\n    want {w}\n    got  {g}"));
            }
        }
    };
    match case["action"].as_str() {
        None => check(
            "state",
            read_all(&host, &observe),
            expected(&case["state"], &observe),
        ),
        Some(action) => {
            check(
                "before",
                read_all(&host, &observe),
                expected(&case["before"], &observe),
            );
            let snap = host.snapshot();
            let args: Vec<Json> = case["args"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|a| decode_arg(&host, a))
                .collect();
            host.invoke(action, &args);
            check(
                "after",
                read_all(&host, &observe),
                expected(&case["after"], &observe),
            );
            let got = UiHost::events_between(&snap, &host.snapshot());
            let want: BTreeMap<String, Vec<String>> = case["events"]
                .as_object()
                .into_iter()
                .flatten()
                .filter(|(c, _)| spec::provides(c))
                .map(|(c, evs)| {
                    (
                        c.clone(),
                        evs.as_array()
                            .into_iter()
                            .flatten()
                            .filter_map(|e| e.as_str().map(str::to_string))
                            .collect(),
                    )
                })
                .collect();
            if got != want {
                diffs.push(format!("events\n    want {want:?}\n    got  {got:?}"));
            }
        }
    }
    if diffs.is_empty() {
        Outcome::Pass
    } else {
        Outcome::Fail(diffs.join("\n  "))
    }
}

#[test]
fn ui_contract_vectors() {
    let file: Json = serde_json::from_str(VECTORS).expect("contracts.json vectors parse");
    let gaps: BTreeSet<&str> = GAPS
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .collect();
    let mut per: BTreeMap<String, [usize; 4]> = BTreeMap::new();
    let mut new_failures = vec![];
    let mut closed = vec![];
    let mut skipped: BTreeMap<&str, usize> = BTreeMap::new();
    for case in file["cases"].as_array().expect("cases") {
        if case.get("retired").is_some() {
            continue;
        }
        let id = case["id"].as_str().unwrap_or("");
        let row = per
            .entry(case["contract"].as_str().unwrap_or("").to_string())
            .or_default();
        match run_case(&file, case) {
            Outcome::Pass if gaps.contains(id) => closed.push(id.to_string()),
            Outcome::Pass => row[0] += 1,
            Outcome::Fail(_) if gaps.contains(id) => row[1] += 1,
            Outcome::Fail(why) => new_failures.push(format!("{id}\n  {why}")),
            Outcome::Skip(why) => {
                row[2] += 1;
                *skipped.entry(why).or_insert(0usize) += 1;
            }
        }
        row[3] += 1;
    }
    eprintln!("contract         pass  gap  skip  total");
    for (c, [p, g, s, t]) in &per {
        eprintln!("{c:<16} {p:>4} {g:>4} {s:>5} {t:>6}");
    }
    assert!(
        closed.is_empty(),
        "gaps that now pass; take them off contract_gaps.txt: {closed:?}"
    );
    assert!(
        new_failures.is_empty(),
        "{} new failures:\n{}",
        new_failures.len(),
        new_failures.join("\n")
    );
}
