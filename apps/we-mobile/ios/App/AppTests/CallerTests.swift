import Foundation
import XCTest

@testable import App

/// Which page may call, how a match code is compared, and what each prompt says. The cases of
/// Android's `CallerGuardJvmTest`, `ScanCodeJvmTest` and `UnreadEndJvmTest`.
final class CallerTests: XCTestCase {
    private let identity = "capacitor://localhost/mobile/identity.html"
    private let main = "capacitor://localhost/"

    // MARK: CallerPage

    func testTheIdentityPageIsTheOneAddressWithItsPath() {
        XCTAssertTrue(CallerPage.isIdentityPage(identity))
        XCTAssertTrue(CallerPage.isIdentityPage(identity + "?change=%7B%7D&back=%2F#x"))
    }

    func testAnotherPageOfTheAppIsNotTheIdentityPage() {
        for url in [
            main,
            identity + "/",
            identity + "/../x",
            "capacitor://localhost/x/mobile/identity.html",
            "capacitor://localhost/mobile/%69dentity.html",
            "capacitor://localhost/?u=/mobile/identity.html",
        ] {
            XCTAssertFalse(CallerPage.isIdentityPage(url), url)
        }
    }

    func testAnotherOriginIsNeitherEvenWithTheRightPath() {
        for url in [
            "capacitor://evil.example/mobile/identity.html",
            "capacitor://localhost.evil.example/mobile/identity.html",
            "capacitor://localhost@evil.example/mobile/identity.html",
            "capacitor://evil.example@localhost/mobile/identity.html",
            "capacitor://localhost:8443/mobile/identity.html",
            "https://localhost/mobile/identity.html",
            "http://localhost/mobile/identity.html",
            "file:///mobile/identity.html",
            "javascript:alert(1)",
            "about:blank",
            "not a url at all",
            "",
        ] {
            XCTAssertFalse(CallerPage.isIdentityPage(url), url)
            XCTAssertFalse(CallerPage.isApp(url), url)
        }
        XCTAssertFalse(CallerPage.isApp(nil))
        XCTAssertFalse(CallerPage.isIdentityPage(nil))
    }

    func testAnyPageOfTheAppsOwnOriginIsTheApp() {
        XCTAssertTrue(CallerPage.isApp(main))
        XCTAssertTrue(CallerPage.isApp("capacitor://localhost/some/space?x=1#y"))
        XCTAssertTrue(CallerPage.isApp(identity))
    }

    // MARK: CallerDocument

    /// A commit of `url`, and the plugin's call queue running the barrier it posts.
    private func commit(_ doc: CallerDocument, _ url: String?) {
        if let generation = doc.committed(url) { doc.drained(generation) }
    }

    /// A real load of `url`: it starts, its content commits, it finishes.
    private func load(_ doc: CallerDocument, _ url: String?) {
        doc.started(url)
        commit(doc, url)
        doc.finished(url)
    }

    func testACallQueuedBeforeTheIdentityPageCommitsIsRefused() throws {
        let doc = CallerDocument()
        load(doc, main)
        doc.started(identity)
        let barrier = try XCTUnwrap(doc.committed(identity))
        doc.finished(identity)
        // The queued call runs before the barrier: the identity page is loaded, but not drained.
        XCTAssertNil(doc.admit(identityOnly: true))
        doc.drained(barrier)
        XCTAssertNotNil(doc.admit(identityOnly: true))
    }

    func testABarrierFromAnEarlierLoadDoesNotDrainALaterOne() throws {
        let doc = CallerDocument()
        doc.started(identity)
        let first = try XCTUnwrap(doc.committed(identity))
        doc.started(identity)
        _ = doc.committed(identity)
        doc.finished(identity)
        doc.drained(first)
        XCTAssertNil(doc.admit(identityOnly: true))
    }

    func testARealLoadOfTheIdentityPageAdmitsAndNothingBeforeALoadDoes() {
        let doc = CallerDocument()
        XCTAssertNil(doc.admit(identityOnly: true))
        XCTAssertNil(doc.admit(identityOnly: false))
        load(doc, identity)
        XCTAssertNotNil(doc.admit(identityOnly: true))
        XCTAssertNotNil(doc.admit(identityOnly: false))
    }

    func testACallReceivedWhileTheIdentityPageIsLoadingIsRefused() {
        let doc = CallerDocument()
        load(doc, main)
        doc.started(identity)
        XCTAssertNil(doc.admit(identityOnly: true))
        // The app's other pages are open to it anyway (WE signs in while booting).
        XCTAssertNotNil(doc.admit(identityOnly: false))
        commit(doc, identity)
        XCTAssertNil(doc.admit(identityOnly: true))
        doc.finished(identity)
        XCTAssertNotNil(doc.admit(identityOnly: true))
    }

    func testAFinishThatIsNotTheLoadingDocumentAdmitsNothing() {
        let doc = CallerDocument()
        doc.started(identity)
        commit(doc, identity)
        doc.finished(main)
        XCTAssertNil(doc.admit(identityOnly: true))
        doc.finished(nil)
        XCTAssertNil(doc.admit(identityOnly: true))
        doc.finished(identity)
        XCTAssertNotNil(doc.admit(identityOnly: true))
    }

    func testAStoppedNavigationThatFinishesWithoutCommittingAdmitsNothing() {
        let doc = CallerDocument()
        load(doc, main)
        doc.started(identity)
        doc.finished(identity)
        XCTAssertNil(doc.admit(identityOnly: true))
        XCTAssertNotNil(doc.admit(identityOnly: false))
    }

    func testACommitForAnotherAddressAdmitsNothing() {
        let doc = CallerDocument()
        doc.started(identity)
        commit(doc, main)
        commit(doc, nil)
        doc.finished(identity)
        XCTAssertNil(doc.admit(identityOnly: true))
        commit(doc, identity)
        XCTAssertNotNil(doc.admit(identityOnly: true))
    }

    func testACommitAndAFinishAreAdmittedInEitherOrder() {
        let doc = CallerDocument()
        doc.started(identity)
        doc.finished(identity)
        commit(doc, identity)
        XCTAssertNotNil(doc.admit(identityOnly: true))
    }

    func testAStartVoidsTheCommitAndFinishOfTheOneBefore() {
        let doc = CallerDocument()
        doc.started(identity)
        commit(doc, identity)
        doc.started(main)
        doc.finished(identity)
        XCTAssertNil(doc.admit(identityOnly: true))
        doc.started(identity)
        XCTAssertNil(doc.admit(identityOnly: true))
        commit(doc, identity)
        doc.finished(identity)
        XCTAssertNotNil(doc.admit(identityOnly: true))
    }

    func testAHistoryRestoreGoesThroughTheSamePath() throws {
        let doc = CallerDocument()
        load(doc, identity)
        load(doc, main)
        doc.started(identity)
        XCTAssertNil(doc.admit(identityOnly: true))
        commit(doc, identity)
        XCTAssertNil(doc.admit(identityOnly: true))
        doc.finished(identity)
        let ticket = try XCTUnwrap(doc.admit(identityOnly: true))
        load(doc, main)
        XCTAssertFalse(doc.holds(ticket))
    }

    func testACallStampedBeforeTheFlipIsRefusedAfterIt() throws {
        let doc = CallerDocument()
        load(doc, main)
        let old = try XCTUnwrap(doc.admit(identityOnly: false))
        doc.started(identity)
        XCTAssertFalse(doc.holds(old))
        commit(doc, identity)
        doc.finished(identity)
        XCTAssertFalse(doc.holds(old))
        XCTAssertTrue(doc.holds(try XCTUnwrap(doc.admit(identityOnly: true))))
    }

    func testTheOldDocumentIsGoneOnceAnotherCommitsOrTheProcessEndsNotWhenOneStarts() {
        let doc = CallerDocument()
        var gone = 0
        doc.onGone { gone += 1 }
        load(doc, identity)
        XCTAssertEqual(gone, 1)
        // Still on the screen while the next one loads.
        doc.started(main)
        XCTAssertEqual(gone, 1)
        // Whatever the address committed, the old document has gone.
        XCTAssertNil(doc.committed(identity))
        XCTAssertEqual(gone, 2)
        doc.terminated()
        XCTAssertEqual(gone, 3)
        XCTAssertNil(doc.admit(identityOnly: false))
    }

    // MARK: CallerDelivery

    func testAnAnswerIsScriptedForTheDocumentWithTheCallersMarkAlone() throws {
        let mark = String(repeating: "0a", count: 16)
        let script = try XCTUnwrap(CallerDelivery.script(mark: mark, message: #"{"callbackId":"7"}"#))
        XCTAssertEqual(
            script,
            "(function () { if (window.__weDeviceKeyDocument === \"\(mark)\") "
                + "{ window.Capacitor.fromNative({\"callbackId\":\"7\"}); return true; } return false; })();")
        for bad in ["", "0a", mark + "0", mark.uppercased(), String(mark.dropLast()) + "\""] {
            XCTAssertNil(CallerDelivery.script(mark: bad, message: "{}"), bad)
        }
    }

    func testAnAnswerForADocumentThatWentReleasesWhatItStarted() throws {
        let doc = CallerDocument()
        load(doc, identity)
        let ticket = try XCTUnwrap(doc.admit(identityOnly: true))
        var released: [String] = []
        XCTAssertTrue(doc.holdsOrReleases(ticket, "flow-1") { released.append($0) })
        XCTAssertEqual(released, [])
        load(doc, identity)
        XCTAssertFalse(doc.holdsOrReleases(ticket, "flow-1") { released.append($0) })
        XCTAssertEqual(released, ["flow-1"])
    }

    func testANewDocumentReleasesWhatTheOldOneHeld() throws {
        var releases = 0
        let doc = CallerDocument { releases += 1 }
        load(doc, identity)
        XCTAssertEqual(releases, 1)
        let ticket = try XCTUnwrap(doc.admit(identityOnly: true))
        doc.started(identity)
        XCTAssertEqual(releases, 2)
        XCTAssertFalse(doc.holds(ticket))
        commit(doc, identity)
        doc.finished(identity)
        XCTAssertEqual(releases, 2)
    }

    func testAReloadOfTheSamePageVoidsAPendingCall() throws {
        let doc = CallerDocument()
        load(doc, identity)
        let ticket = try XCTUnwrap(doc.admit(identityOnly: true))
        XCTAssertTrue(doc.holds(ticket))
        load(doc, identity)
        XCTAssertFalse(doc.holds(ticket))
    }

    func testALoadOfNoAddressAdmitsNothing() {
        let doc = CallerDocument()
        load(doc, identity)
        load(doc, nil)
        XCTAssertNil(doc.admit(identityOnly: false))
        XCTAssertNil(doc.admit(identityOnly: true))
    }

    // MARK: MatchCode

    func testAMatchCodeMatchesWhateverTheSpacingAndCase() {
        XCTAssertTrue(MatchCode.matches(derived: "Q2M R7K", typed: "q2m r7k"))
        XCTAssertTrue(MatchCode.matches(derived: "Q2M R7K", typed: "Q2MR7K"))
        XCTAssertTrue(MatchCode.matches(derived: "Q2M R7K", typed: " q2m-r7k "))
    }

    func testADifferentOrEmptyCodeNeverMatches() {
        for (derived, typed) in [
            ("Q2M R7K", "Q2M R7L"), ("Q2M R7K", "Q2M"), ("Q2M R7K", "Q2M R7K 1"), ("Q2M R7K", ""),
            ("Q2M R7K", "   "), ("", ""), ("", "Q2M R7K"),
        ] {
            XCTAssertFalse(MatchCode.matches(derived: derived, typed: typed), "\(derived) / \(typed)")
        }
    }

    // MARK: PromptText

    func testASigningPromptNamesTheOriginItSignsFor() {
        XCTAssertEqual(PromptText.origin(of: "https://host.example/graphql?x=1"), "https://host.example")
        XCTAssertEqual(PromptText.origin(of: "http://10.0.2.2:12000/"), "http://10.0.2.2:12000")
        XCTAssertNil(PromptText.origin(of: "file:///etc/passwd"))
        XCTAssertNil(PromptText.origin(of: "host.example"))
        XCTAssertNil(PromptText.origin(of: "https://faß.de/"))
        XCTAssertEqual(
            PromptText.signIn(renew: false, origin: "https://host.example").title, "Sign in to https://host.example")
        XCTAssertEqual(
            PromptText.signIn(renew: true, origin: "https://host.example").title,
            "Stay signed in to https://host.example")
    }

    func testALongDestinationIsShownWholeNeverCut() throws {
        let start = "https://trusted.example." + String(repeating: "a", count: 60)
        let a = try XCTUnwrap(PromptText.origin(of: start + ".attacker.example"))
        let b = try XCTUnwrap(PromptText.origin(of: start + ".other.example"))
        XCTAssertEqual(a, start + ".attacker.example")
        XCTAssertTrue(PromptText.signIn(renew: false, origin: a).title.hasSuffix(".attacker.example"))
        XCTAssertTrue(PromptText.signIn(renew: true, origin: b).description.contains(".other.example"))
        XCTAssertNotEqual(
            PromptText.signIn(renew: false, origin: a).title, PromptText.signIn(renew: false, origin: b).title)
    }

    func testAnOriginIsCanonicalOrRefused() {
        XCTAssertEqual(PromptText.origin(of: "HTTPS://Host.Example:8443/x"), "https://host.example:8443")
        XCTAssertNil(PromptText.origin(of: "https://bücher.example/"))
        XCTAssertEqual(
            PromptText.origin(of: "https://xn--bcher-kva.example/"), "https://xn--bcher-kva.example")
        XCTAssertNil(PromptText.origin(of: "https://user@host.example/"))
        let label = String(repeating: "a", count: 63)
        XCTAssertNil(PromptText.origin(of: "https://\([label, label, label, label, "example"].joined(separator: "."))/"))
    }

    /// The vectors Rust's `session::origin_of` is tested against (ad4m's
    /// `ad4m-phone-custody/tests`), copied here by `scripts/build-ios-rust.sh`. The Simulator reads
    /// the Mac's files, so they are read from beside this source file.
    func testThePromptShowsExactlyWhatRustSigns() throws {
        struct Vectors: Decodable {
            struct Vector: Decodable {
                let url: String
                let origin: String?
            }
            let vectors: [Vector]
        }
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("Generated/origin_vectors.json")
        let vectors = try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: file)).vectors
        XCTAssertGreaterThan(vectors.count, 30)
        for vector in vectors {
            XCTAssertEqual(PromptText.origin(of: vector.url), vector.origin, vector.url)
        }
    }

    func testTheOtherPromptsNameTheDeviceAndTheNewName() {
        XCTAssertEqual(PromptText.sendMaster(device: "Work laptop").title, "Send your master key to Work laptop")
        XCTAssertEqual(PromptText.rename(current: "Phone", name: "Office").title, "Rename Phone to Office")
    }

    func testANameFromThePageIsOneShortLine() {
        XCTAssertEqual(PromptText.plain("a\nb\u{7}c"), "abc")
        XCTAssertEqual(PromptText.plain("a\u{2028}b\u{2029}c"), "abc")
        XCTAssertEqual(PromptText.plain("a\u{61C}\u{200E}\u{200F}\u{202A}\u{202E}\u{2066}\u{2069}b"), "ab")
        // A joiner is part of a name, not a direction.
        XCTAssertEqual(PromptText.plain("👩\u{200D}💻 Büro"), "👩\u{200D}💻 Büro")
        let long = PromptText.plain(String(repeating: "x", count: 200))
        XCTAssertEqual(long.count, 40)
        XCTAssertTrue(long.hasSuffix("…"))
        XCTAssertFalse(PromptText.sendMaster(device: "Laptop\nSend it everything").title.contains("\n"))
    }

    // MARK: ScanCode and UnreadEnd

    func testOnlyACodeWithThePrefixOrALinkCarryingItIsScanned() {
        let prefix = "coasys:device:1:"
        XCTAssertTrue(ScanCode.carries("coasys:device:1:abc", prefix: prefix))
        XCTAssertTrue(ScanCode.carries("https://coasys.id/o#coasys:offer:1:abc", prefix: "coasys:offer:1:"))
        XCTAssertFalse(ScanCode.carries("coasys:offer:1:abc", prefix: prefix))
        XCTAssertFalse(ScanCode.carries("https://coasys.id/coasys:device:1:abc", prefix: prefix))
        XCTAssertFalse(ScanCode.carries("WIFI:S:home;;", prefix: prefix))
        XCTAssertFalse(ScanCode.carries("anything", prefix: ""))
    }

    func testAnEndNobodyReadIsKeptForAWhile() {
        var clock: TimeInterval = 0
        let end = UnreadEnd(keep: 100) { clock }
        XCTAssertFalse(end.due(true))
        clock = 99
        XCTAssertFalse(end.due(true))

        let later = UnreadEnd(keep: 100) { clock }
        clock = 5000
        XCTAssertFalse(later.due(true))
        clock = 5100
        XCTAssertTrue(later.due(true))
    }

    func testALinkStillRunningIsNeverClosed() {
        var clock: TimeInterval = 0
        let end = UnreadEnd(keep: 100) { clock }
        XCTAssertFalse(end.due(false))
        clock = 1_000_000
        XCTAssertFalse(end.due(false))
    }
}
