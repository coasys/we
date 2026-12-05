//! The fetched fixtures match their pins and parse.
#[test]
fn every_fixture_is_there_and_pinned() {
    if let Err(why) = we_fixtures::ensure() {
        panic!("{why}");
    }
}

#[test]
fn bundle_and_snapshot_parse() {
    let bundle = we_fixtures::coasys_bundle();
    assert!(bundle.trim_start().starts_with('{'));
    assert!(we_fixtures::coasys_snapshot().contains("\"we-snapshot@2\""));
}
