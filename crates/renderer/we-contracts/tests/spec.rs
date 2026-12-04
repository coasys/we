//! The typed spec against the JSON it is parsed from, and the UI host
//! against the spec: every member of a provided contract is answered.
use std::collections::BTreeSet;

use serde_json::json;
use we_contracts::homes::{contract_home, CONTRACT_HOMES};
use we_contracts::spec::{self, MemberKind};
use we_contracts::{Invoked, UiHost};

#[test]
fn both_spec_files_parse_into_types() {
    let c = spec::contracts();
    assert_eq!(
        c.contracts.len(),
        12,
        "contracts.json lists twelve contracts"
    );
    let total: usize = c.contracts.iter().map(|c| c.members.len()).sum();
    assert!(total > 100);
    let f = spec::functions();
    assert!(!f.catalogs.is_empty());
    assert!(f.catalogs.iter().all(|c| !c.functions.is_empty()));
}

#[test]
fn ui_and_data_contracts_partition_the_spec() {
    let all: BTreeSet<&str> = spec::contracts()
        .contracts
        .iter()
        .map(|c| c.id.as_str())
        .collect();
    let mut split: BTreeSet<&str> = spec::UI_CONTRACTS.iter().copied().collect();
    split.extend(spec::DATA_CONTRACTS.iter().copied());
    assert_eq!(all, split, "a contract is neither UI nor data-layer here");
}

#[test]
fn member_names_are_unique_and_namespaced() {
    let mut seen = BTreeSet::new();
    for c in &spec::contracts().contracts {
        for m in &c.members {
            assert!(
                m.path.starts_with(&format!("{}.", c.namespace)),
                "{}",
                m.path
            );
            assert!(seen.insert(m.path.clone()), "{} twice", m.path);
            for e in &m.events {
                let known = spec::contracts()
                    .contracts
                    .iter()
                    .any(|c| c.events.iter().any(|x| &x.name == e));
                assert!(known, "{} names unknown event {e}", m.path);
            }
        }
    }
}

#[test]
fn every_member_is_homed_exactly_once() {
    for c in &spec::contracts().contracts {
        for m in &c.members {
            let homes: usize = CONTRACT_HOMES
                .iter()
                .filter(|(ns, _)| *ns == c.namespace)
                .flat_map(|(_, h)| h.iter())
                .filter(|(_, ms)| ms.contains(&m.name()))
                .count();
            assert_eq!(homes, 1, "{} homed {homes} times", m.path);
            assert!(contract_home(&c.namespace, m.name()).is_some());
        }
    }
    let listed: usize = CONTRACT_HOMES
        .iter()
        .flat_map(|(_, h)| h.iter())
        .map(|(_, m)| m.len())
        .sum();
    let spec_total: usize = spec::contracts()
        .contracts
        .iter()
        .map(|c| c.members.len())
        .sum();
    assert_eq!(
        listed, spec_total,
        "CONTRACT_HOMES lists a member the spec does not"
    );
}

fn world() -> serde_json::Value {
    json!({
        "me": "did:example:me",
        "profiles": [{ "did": "did:example:me", "handle": "me" }],
        "spaces": [{ "id": "s", "name": "S", "shared": true, "members": [],
            "records": [{ "entity": "Space", "id": "urn:s", "fields": { "name": "S", "enabledViews": ["about"] } }] }],
        "panels": [{ "id": "p", "home": "side" }],
    })
}

#[test]
fn ui_host_answers_every_provided_state_member() {
    let host = UiHost::new(world(), &[], "/space/s/about");
    for c in spec::contracts()
        .contracts
        .iter()
        .filter(|c| spec::provides(&c.id))
    {
        for m in c.members.iter().filter(|m| m.kind == MemberKind::State) {
            assert!(host.read(&m.path).is_some(), "{} not answered", m.path);
        }
    }
    assert!(
        host.read("workflows.list").is_none(),
        "a data-layer member answered"
    );
}

#[test]
fn ui_host_runs_every_provided_action() {
    for c in spec::contracts()
        .contracts
        .iter()
        .filter(|c| spec::provides(&c.id))
    {
        for m in c.members.iter().filter(|m| m.kind == MemberKind::Action) {
            let mut host = UiHost::new(world(), &[], "/space/s/about");
            let args: Vec<_> = m.args.iter().map(|_| json!(null)).collect();
            assert_eq!(
                host.invoke(&m.path, &args),
                Invoked::Done,
                "{} not handled",
                m.path
            );
        }
    }
}
