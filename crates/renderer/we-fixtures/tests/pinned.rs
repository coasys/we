//! The fetched fixtures match their pins and parse.
#[test]
fn every_fixture_is_there_and_pinned() {
    if let Err(why) = we_fixtures::ensure() {
        panic!("{why}");
    }
}

#[test]
fn bundle_and_snapshot_parse() {
    let bundle: serde_json::Value =
        serde_json::from_str(we_fixtures::coasys_bundle()).expect("bundle is valid JSON");
    assert!(bundle.is_object());
    let snapshot: serde_json::Value =
        serde_json::from_str(we_fixtures::coasys_snapshot()).expect("snapshot is valid JSON");
    assert_eq!(snapshot["meta"]["format"], "we-snapshot@2");
}
