import CryptoKit
import Darwin
import Foundation
import XCTest

@testable import App

/// The real `ad4m_phone_custody` library through its Swift bindings, with the plugin's sealers and
/// transport, against an HTTP server on the loopback. The cases of Android's `DeviceKeysJvmTest`,
/// `PhoneIdentityJvmTest` and `IdentityStepsJvmTest`.
final class DeviceKeysTests: XCTestCase {
    private static let storeURL = "https://identity.example.org"

    private var dir: URL!
    private var stores: [SeedKeyStore] = []
    private var server: TestServer!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        server = try TestServer()
    }

    override func tearDownWithError() throws {
        server?.stop()
        stores.forEach { $0.delete() }
        stores = []
        try FileManager.default.removeItem(at: dir)
    }

    private func newStore() -> SeedKeyStore {
        let store = testKeyStore()
        stores.append(store)
        return store
    }

    private func folder(_ name: String) -> String { dir.appendingPathComponent(name).path }

    private func deviceKeys(_ name: String = "phone", store: SeedKeyStore? = nil) throws -> DeviceKeys {
        try DeviceKeys.open(dir: folder(name), sealer: AesGcmSealer(store: store ?? newStore()))
    }

    private func master() -> BiometricMasterSealer {
        BiometricMasterSealer(unlocking: TestUnlocking(), store: newStore())
    }

    private func phoneIdentity(_ keys: DeviceKeys, store: String, storeKeys: [String] = []) throws -> PhoneIdentity {
        try PhoneIdentity(
            keys: keys, transport: StoreTransportHttp(), master: master(),
            store: StoreConfig(url: store, keys: storeKeys))
    }

    // MARK: Device keys

    private func login() -> SessionRequest {
        SessionRequest(
            purpose: .login,
            executor: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK",
            url: "wss://AD4M.example.org:443/api/v1/ws",
            challenge: Data(repeating: 3, count: 32).base64EncodedString()
                .replacingOccurrences(of: "+", with: "-")
                .replacingOccurrences(of: "/", with: "_")
                .replacingOccurrences(of: "=", with: ""),
            grant: nil)
    }

    private func object(_ json: Data) throws -> [String: Any] {
        try XCTUnwrap(try JSONSerialization.jsonObject(with: json) as? [String: Any])
    }

    func testCreateJoinAndSignThroughTheBindings() throws {
        let sealing = newStore()
        let keys = try deviceKeys(store: sealing)
        let made = try keys.create()
        XCTAssertTrue(made.sign.hasPrefix("z6Mk"))
        XCTAssertTrue(made.enc.hasPrefix("z6LS"))
        XCTAssertEqual(made.didKey, "did:key:\(made.sign)")

        // The key file: the public keys and the two sealed seeds.
        let file = try object(Data(contentsOf: URL(fileURLWithPath: folder("phone") + "/device-keys.json")))
        XCTAssertEqual(file["sign"] as? String, made.sign)
        XCTAssertEqual(file["enc"] as? String, made.enc)
        let sealedSign = try XCTUnwrap(file["sealedSign"] as? String)
        XCTAssertEqual(Data(base64Encoded: sealedSign)?.first, 1)
        XCTAssertNotEqual(sealedSign, file["sealedEnc"] as? String)

        XCTAssertThrowsError(try keys.signSession(request: login())) {
            guard case .NoIdentity = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
        }

        let offer = offerString(Self.storeURL)
        let prepared = try keys.prepareClaim(link: "https://coasys.id/o#\(offer.text)", hint: "Test phone")
        XCTAssertEqual(prepared.did, "did:scid:coasys:1:\(offer.scid)")
        XCTAssertEqual(prepared.claimUrl, "\(Self.storeURL)/v1/offers/\(offer.scid)/\(offer.offerId)/claim")
        XCTAssertEqual(
            prepared.stateUrl,
            "\(Self.storeURL)/v1/offers/\(offer.scid)/\(offer.offerId)/state?key=\(made.sign)")
        let claim = try object(Data(prepared.body.utf8))
        XCTAssertEqual(claim["deviceKey"] as? String, made.sign)
        XCTAssertEqual(claim["encKey"] as? String, made.enc)
        XCTAssertEqual(keys.status().pending?.stateUrl, prepared.stateUrl)

        XCTAssertEqual(prepared.offerId, offer.offerId)
        XCTAssertEqual(
            try keys.claimAnswer(
                offerId: offer.offerId, status: 201, body: #"{"state":"claimed","kind":"node","expires":1}"#),
            .waiting(state: "claimed"))
        guard case .waiting = try keys.claimAnswer(offerId: offer.offerId, status: 503, body: "") else {
            return XCTFail("a busy store leaves the claim waiting")
        }
        guard case .joined(let member) = try keys.claimAnswer(
            offerId: offer.offerId, status: 200, body: #"{"state":"spent","seq":4}"#)
        else {
            return XCTFail("a spent offer joins")
        }
        XCTAssertEqual(member.scid, offer.scid)
        XCTAssertEqual(member.seq, 4)
        XCTAssertNil(keys.status().pending)

        let proof = try object(Data(keys.signSession(request: login()).utf8))
        let statement = try XCTUnwrap(proof["statement"] as? [String: Any])
        XCTAssertEqual(statement["purpose"] as? String, "login")
        XCTAssertEqual(statement["scid"] as? String, "did:scid:coasys:1:\(offer.scid)")
        XCTAssertEqual(statement["key"] as? String, made.sign)
        XCTAssertEqual(statement["audience"] as? String, "https://ad4m.example.org")
        XCTAssertEqual((statement["client"] as? [String: Any])?["kind"] as? String, "native")
        XCTAssertNil(statement["grant"])
        XCTAssertEqual((proof["sig"] as? String)?.hasPrefix("z"), true)

        XCTAssertThrowsError(try keys.prepareClaim(link: offerString(Self.storeURL).text, hint: nil)) {
            guard case .AlreadyJoined = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
        }
        XCTAssertThrowsError(try keys.create()) {
            guard case .KeysExist = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
        }

        let reopened = try deviceKeys(store: sealing)
        XCTAssertEqual(reopened.status().keys, made)
        XCTAssertEqual(reopened.status().identity, member)
    }

    /// Cancel drops the pending claim, and a late answer for it is not applied to a new claim.
    func testCancellingAClaimDropsItAndALateAnswerIsRefused() throws {
        let keys = try deviceKeys()
        _ = try keys.create()
        let first = offerString(Self.storeURL)
        _ = try keys.prepareClaim(link: first.text, hint: "Test phone")
        try keys.cancelClaim()
        XCTAssertNil(keys.status().pending)
        try keys.cancelClaim()

        let second = offerString(Self.storeURL)
        _ = try keys.prepareClaim(link: second.text, hint: "Test phone")
        XCTAssertThrowsError(
            try keys.claimAnswer(offerId: first.offerId, status: 200, body: #"{"state":"spent","seq":1}"#)
        ) {
            guard case .NoClaim = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
        }
        XCTAssertEqual(keys.status().pending?.offerId, second.offerId)
    }

    // MARK: A join's asks of the store

    /// A clock the test moves: every ask and every sleep takes the time it is told.
    private final class Clock {
        var now: TimeInterval = 1000
    }

    private struct Ask: Equatable {
        let method: String
        let url: String
        let body: String?
        let deadline: TimeInterval
    }

    /// A claim for `keys` made pending on the store at `Self.storeURL`.
    private func pendingClaim(_ keys: DeviceKeys) throws -> (offerId: String, claimUrl: String, body: String) {
        _ = try keys.create()
        let offer = offerString(Self.storeURL)
        let prepared = try keys.prepareClaim(link: "https://coasys.id/o#\(offer.text)", hint: "Test phone")
        return (prepared.offerId, prepared.claimUrl, prepared.body)
    }

    /// A claim whose POST got no answer is sent again by the wait, before any poll, and then only polled.
    func testAClaimThatWasNotSentIsSentAgainByTheWait() throws {
        let keys = try deviceKeys()
        let claim = try pendingClaim(keys)
        let clock = Clock()
        var asks: [Ask] = []
        var reachable = false
        let poll = ClaimPoll(
            keys: keys,
            post: { url, json, deadline in
                asks.append(Ask(method: "POST", url: url, body: json, deadline: deadline))
                if !reachable { throw StoreHttp.Failure("down") }
                clock.now += 1
                return Self.taken
            },
            get: { url, deadline in
                asks.append(Ask(method: "GET", url: url, body: nil, deadline: deadline))
                clock.now += 1
                return StoreHttp.Answer(status: 503, headers: [], body: Data())
            },
            sleep: { clock.now += $0 },
            uptime: { clock.now })

        guard case .waiting(let state) = try poll.join(offerId: claim.offerId, claimUrl: claim.claimUrl, body: claim.body)
        else { return XCTFail("an unsent claim waits") }
        XCTAssertEqual(state, "unreachable")
        XCTAssertEqual(asks.map(\.method), ["POST"])

        reachable = true
        _ = try poll.wait(seconds: 3)
        XCTAssertEqual(asks.map(\.method).prefix(2), ["POST", "POST"])
        guard asks.count > 2 else { return XCTFail("the wait asked \(asks.count) times, not the resend and a poll") }
        XCTAssertEqual(asks[1].url, claim.claimUrl)
        XCTAssertEqual(asks[1].body, claim.body)
        XCTAssertTrue(asks.dropFirst(2).allSatisfy { $0.method == "GET" })
        XCTAssertGreaterThan(asks.count, 2)
    }

    /// The store's answer when it takes a claim.
    static let taken = StoreHttp.Answer(status: 202, headers: [], body: Data(#"{"state":"claimed"}"#.utf8))
    static let busy = StoreHttp.Answer(status: 503, headers: [], body: Data())

    /// A claim POST the store answers with 503 is kept: the wait sends it again after the backoff
    /// until the store takes it, and only then polls. `firstPost` is how the join's own POST fails.
    private func assertABusyPostIsSentUntilTaken(firstPost: @escaping () throws -> StoreHttp.Answer) throws {
        let keys = try deviceKeys()
        let claim = try pendingClaim(keys)
        let clock = Clock()
        var asks: [Ask] = []
        var sleeps: [TimeInterval] = []
        var posts = 0
        let poll = ClaimPoll(
            keys: keys,
            post: { url, json, deadline in
                asks.append(Ask(method: "POST", url: url, body: json, deadline: deadline))
                posts += 1
                clock.now += 0.1
                switch posts {
                case 1: return try firstPost()
                case 2: return Self.busy
                default: return Self.taken
                }
            },
            get: { url, deadline in
                asks.append(Ask(method: "GET", url: url, body: nil, deadline: deadline))
                clock.now += 1
                return StoreHttp.Answer(status: 200, headers: [], body: Data(#"{"state":"claimed"}"#.utf8))
            },
            sleep: { sleeps.append($0); clock.now += $0 },
            uptime: { clock.now })

        guard case .waiting = try poll.join(offerId: claim.offerId, claimUrl: claim.claimUrl, body: claim.body)
        else { return XCTFail("a claim the store did not take waits") }
        _ = try poll.wait(seconds: 5)
        XCTAssertEqual(Array(asks.map(\.method).prefix(4)), ["POST", "POST", "POST", "GET"])
        XCTAssertTrue(asks.prefix(3).allSatisfy { $0.url == claim.claimUrl && $0.body == claim.body })
        XCTAssertTrue(asks.dropFirst(3).allSatisfy { $0.method == "GET" })
        XCTAssertEqual(sleeps.first, ClaimPoll.backoff, "the busy resend is not repeated at once")
    }

    /// The join's POST gets 503: the store never took the claim, so a poll alone cannot create it.
    func testAClaimPostAnsweredBusyIsSentAgainUntilTheStoreTakesIt() throws {
        try assertABusyPostIsSentUntilTaken { Self.busy }
    }

    /// The join's POST fails, and the resend gets 503: the claim is still kept for the next resend.
    func testAResendAnsweredBusyIsSentAgainUntilTheStoreTakesIt() throws {
        try assertABusyPostIsSentUntilTaken { throw StoreHttp.Failure("down") }
    }

    /// A wait stays with the offer it began with: once that claim is replaced it ends, and asks
    /// nothing for the new one.
    func testAWaitDoesNotPollTheClaimThatReplacedItsOffer() throws {
        let keys = try deviceKeys()
        _ = try pendingClaim(keys)
        let clock = Clock()
        var asks: [Ask] = []
        let poll = ClaimPoll(
            keys: keys,
            post: { _, _, _ in throw StoreHttp.Failure("unused") },
            get: { url, deadline in
                asks.append(Ask(method: "GET", url: url, body: nil, deadline: deadline))
                // The person cancels and starts another join while this ask is out.
                try keys.cancelClaim()
                let other = self.offerString(Self.storeURL)
                _ = try keys.prepareClaim(link: "https://coasys.id/o#\(other.text)", hint: "Test phone")
                throw StoreHttp.Failure("down")
            },
            sleep: { clock.now += $0 },
            uptime: { clock.now })

        XCTAssertThrowsError(try poll.wait(seconds: 30)) { XCTAssertTrue($0 is ClaimPoll.NoClaim, "\($0)") }
        XCTAssertEqual(asks.count, 1)
    }

    /// Neither a request nor the pause after a failed one outlasts what is left of the wait.
    func testARequestAndTheBackoffAreHeldToWhatIsLeftOfTheWait() throws {
        let keys = try deviceKeys()
        _ = try pendingClaim(keys)
        let clock = Clock()
        var asks: [Ask] = []
        var sleeps: [TimeInterval] = []
        let poll = ClaimPoll(
            keys: keys,
            post: { _, _, _ in throw StoreHttp.Failure("unused") },
            get: { url, deadline in
                asks.append(Ask(method: "GET", url: url, body: nil, deadline: deadline))
                clock.now += 2.5
                throw StoreHttp.Failure("down")
            },
            sleep: { sleeps.append($0); clock.now += $0 },
            uptime: { clock.now })

        guard case .waiting = try poll.wait(seconds: 3) else { return XCTFail("the store never answered") }
        guard asks.count == 1 else { return XCTFail("the wait asked \(asks.count) times, not once") }
        XCTAssertTrue(asks[0].url.hasSuffix("&wait=3"), asks[0].url)
        XCTAssertEqual(asks[0].deadline, 3 + ClaimPoll.slack)
        XCTAssertEqual(sleeps, [0.5])
    }

    /// A store that answers 503 at once is not asked again at once.
    func testABusyStoreIsAskedAgainAfterTheBackoff() throws {
        let keys = try deviceKeys()
        _ = try pendingClaim(keys)
        let clock = Clock()
        var asks = 0
        var sleeps: [TimeInterval] = []
        let poll = ClaimPoll(
            keys: keys,
            post: { _, _, _ in throw StoreHttp.Failure("unused") },
            get: { _, _ in
                asks += 1
                return StoreHttp.Answer(status: 503, headers: [], body: Data())
            },
            sleep: { sleeps.append($0); clock.now += $0 },
            uptime: { clock.now })

        guard case .waiting = try poll.wait(seconds: 3) else { return XCTFail("a busy store does not answer") }
        XCTAssertEqual(asks, 3)
        XCTAssertEqual(sleeps, [1, 1, 1])
    }

    /// A cancel that overlaps the last request, which then fails, still ends the wait as a missing claim.
    func testACancelDuringTheLastFailedRequestEndsTheWaitAsNoClaim() throws {
        let keys = try deviceKeys()
        _ = try pendingClaim(keys)
        let clock = Clock()
        let poll = ClaimPoll(
            keys: keys,
            post: { _, _, _ in throw StoreHttp.Failure("unused") },
            get: { _, _ in
                clock.now += 3
                try keys.cancelClaim()
                throw StoreHttp.Failure("down")
            },
            sleep: { clock.now += $0 },
            uptime: { clock.now })

        XCTAssertThrowsError(try poll.wait(seconds: 3)) { XCTAssertTrue($0 is ClaimPoll.NoClaim, "\($0)") }
    }

    /// A cancelled join's POST that fails late does not replace the retry data of the join after it.
    func testALateFailureOfAnOlderJoinLeavesTheNewerClaimsRetryData() throws {
        let keys = try deviceKeys()
        let first = try pendingClaim(keys)
        let clock = Clock()
        var asks: [Ask] = []
        var second: (offerId: String, claimUrl: String, body: String)?
        var posts = 0
        var poll: ClaimPoll!
        poll = ClaimPoll(
            keys: keys,
            post: { url, json, deadline in
                asks.append(Ask(method: "POST", url: url, body: json, deadline: deadline))
                posts += 1
                if posts == 1 {
                    // While the first POST is out, the first claim is cancelled and another joined,
                    // and that one's POST fails first.
                    try keys.cancelClaim()
                    let other = self.offerString(Self.storeURL)
                    let prepared = try keys.prepareClaim(link: "https://coasys.id/o#\(other.text)", hint: "Test phone")
                    second = (prepared.offerId, prepared.claimUrl, prepared.body)
                    _ = try poll.join(offerId: prepared.offerId, claimUrl: prepared.claimUrl, body: prepared.body)
                    throw StoreHttp.Failure("late")
                }
                if posts == 2 { throw StoreHttp.Failure("down") }
                clock.now += 1
                return StoreHttp.Answer(status: 503, headers: [], body: Data())
            },
            get: { url, deadline in
                asks.append(Ask(method: "GET", url: url, body: nil, deadline: deadline))
                clock.now += 1
                return StoreHttp.Answer(status: 503, headers: [], body: Data())
            },
            sleep: { clock.now += $0 },
            uptime: { clock.now })

        _ = try poll.join(offerId: first.offerId, claimUrl: first.claimUrl, body: first.body)
        guard let second else { return XCTFail("the second join never ran") }
        _ = try poll.wait(seconds: 3)
        guard asks.count >= 3 else { return XCTFail("the wait asked \(asks.count) times") }
        XCTAssertEqual(asks[2].method, "POST")
        XCTAssertEqual(asks[2].body, second.body)
    }

    /// A claim whose POST got no answer is still sent by a wait after the app was quit and opened again.

    func testSeedsSealedByOneKeychainKeyDoNotOpenUnderAnother() throws {
        let keys = try deviceKeys()
        _ = try keys.create()
        let other = newStore()
        try other.create()
        let elsewhere = try deviceKeys(store: other)
        XCTAssertEqual(elsewhere.status().keys, keys.status().keys)
        XCTAssertThrowsError(try elsewhere.prepareClaim(link: offerString(Self.storeURL).text, hint: nil)) {
            guard case .Sealer = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
        }
        XCTAssertNil(elsewhere.status().pending)
    }

    // MARK: The transport

    private func send(
        _ method: String, _ url: String, headers: [Header] = [], body: Data = Data()
    ) throws -> StoreReply {
        try StoreTransportHttp().send(request: StoreRequest(method: method, url: url, headers: headers, body: body))
    }

    private func reason(_ body: () throws -> Void) -> String {
        do {
            try body()
        } catch TransportError.Failed(let reason) {
            return reason
        } catch {
            XCTFail("not a transport error: \(error)")
            return ""
        }
        XCTFail("answered")
        return ""
    }

    func testTheTransportCarriesMethodHeadersAndBytesBothWays() throws {
        server.answer = { _ in (201, ["X-Store": "yes"], Data([0, 1, 2, 255])) }
        let reply = try send(
            "PUT", server.url + "/v1/private/abc",
            headers: [Header(name: "X-Coasys-Request", value: "signed"), Header(name: "Content-Type", value: "application/json")],
            body: Data(#"{"a":1}"#.utf8))
        XCTAssertEqual(reply.status, 201)
        XCTAssertEqual(reply.body, Data([0, 1, 2, 255]))
        XCTAssertTrue(reply.headers.contains { $0.name.lowercased() == "x-store" && $0.value == "yes" })
        let got = try XCTUnwrap(server.seen.first)
        XCTAssertEqual(got.method, "PUT")
        XCTAssertEqual(got.path, "/v1/private/abc")
        XCTAssertEqual(got.headers["x-coasys-request"], "signed")
        XCTAssertEqual(got.body, Data(#"{"a":1}"#.utf8))

        server.answer = { _ in (404, [:], Data(#"{"error":"gone"}"#.utf8)) }
        let gone = try send("DELETE", server.url + "/v1/inbox/a/b/c")
        XCTAssertEqual(gone.status, 404)
        XCTAssertEqual(gone.body, Data(#"{"error":"gone"}"#.utf8))
    }

    func testARequestWithNoAnswerIsATransportError() {
        _ = reason { _ = try send("GET", "file:///etc/hosts") }
        _ = reason { _ = try send("PATCH", server.url + "/v1/logs/x") }
        let url = server.url
        server.stop()
        _ = reason { _ = try send("GET", url + "/v1/logs/x") }
    }

    func testALogLargerThanTheLimitIsRefusedNotCut() {
        server.answer = { _ in (200, [:], Data(count: StoreHttp.maxBody + 1)) }
        let said = reason { _ = try send("GET", server.url + "/v1/logs/x") }
        XCTAssertTrue(said.contains("over"), said)
    }

    func testARedirectIsNotFollowed() {
        let elsewhere = server.url + "/v1/elsewhere"
        server.answer = { _ in (307, ["Location": elsewhere], Data()) }
        let said = reason { _ = try send("GET", server.url + "/v1/logs/x") }
        XCTAssertTrue(said.contains("redirect"), said)
        XCTAssertEqual(server.seen.count, 1)
    }

    func testPlainHttpIsForADebugBuildsLoopbackAlone() throws {
        let said = reason { _ = try send("GET", "http://store.example.org/v1/logs/x") }
        XCTAssertTrue(said.contains("https"), said)
        let remote = try XCTUnwrap(URL(string: "http://store.example.org/"))
        let local = try XCTUnwrap(URL(string: "http://127.0.0.1:1/"))
        let secure = try XCTUnwrap(URL(string: "https://store.example.org/"))
        XCTAssertFalse(StoreHttp.allowed(remote, debug: true))
        XCTAssertTrue(StoreHttp.allowed(local, debug: true))
        XCTAssertFalse(StoreHttp.allowed(local, debug: false))
        XCTAssertTrue(StoreHttp.allowed(secure, debug: false))
    }

    func testAStalledStoreIsNoAnswer() {
        server.answer = { _ in
            Thread.sleep(forTimeInterval: 3)
            return (200, [:], Data())
        }
        let started = Date()
        // `exchange` is under the transport: it throws `StoreHttp.Failure`, not `TransportError`.
        var said = ""
        XCTAssertThrowsError(
            try StoreHttp.exchange(
                "GET", server.url + "/v1/logs/x", headers: [], body: nil, limit: StoreHttp.maxBody, deadline: 0.5)
        ) {
            guard let failure = $0 as? StoreHttp.Failure else { return XCTFail("not a store failure: \($0)") }
            said = failure.description
        }
        XCTAssertLessThan(Date().timeIntervalSince(started), 2.5)
        // It got there, and what ended the wait was time: a refused connection would be neither.
        XCTAssertEqual(server.seen.count, 1)
        XCTAssertTrue(said.contains("no whole answer within") || said.contains("URLError \(URLError.timedOut.rawValue):"), said)
    }

    func testTheBuildsStoreIsReadFromInfoPlist() {
        let config = StoreBuildConfig.read([
            "AD4MIdentityStoreURL": "https://identity.example.org", "AD4MIdentityStoreKeys": "z6MkA, z6MkB,",
        ])
        XCTAssertEqual(config.url, "https://identity.example.org")
        XCTAssertEqual(config.keys, ["z6MkA", "z6MkB"])
        XCTAssertEqual(StoreBuildConfig.read([:]).keys, [])
    }

    // MARK: The identity

    /// A phone with a device key, joined by the claim to an identity at `store`.
    private func joined(_ store: String) throws -> (DeviceKeys, String) {
        let keys = try deviceKeys()
        _ = try keys.create()
        let offer = offerString(store)
        _ = try keys.prepareClaim(link: offer.text, hint: "Test phone")
        guard case .joined(let member) = try keys.claimAnswer(
            offerId: offer.offerId, status: 200, body: #"{"state":"spent","seq":1}"#)
        else {
            throw NotJoined()
        }
        XCTAssertEqual(member.scid, offer.scid)
        return (keys, offer.scid)
    }

    private struct NotJoined: Error {}

    private func assertUnavailable(_ expression: @autoclosure () throws -> Void, line: UInt = #line) {
        XCTAssertThrowsError(try expression(), line: line) {
            guard case .Unavailable(let message) = $0 as? PhoneKeyError else {
                return XCTFail("\($0)", line: line)
            }
            XCTAssertTrue(message.hasPrefix("Can't connect."), message, line: line)
        }
    }

    func testTheIdentityReachesTheStoreItJoinedAndAStoreThatIsDownIsUnavailable() throws {
        let (keys, scid) = try joined(server.url)
        let identity = try phoneIdentity(keys, store: "https://unused.example.org")

        assertUnavailable(_ = try identity.status())
        let asked = try XCTUnwrap(server.seen.last)
        XCTAssertEqual(asked.method, "GET")
        XCTAssertTrue(asked.path.hasPrefix("/v1/logs/\(scid)"), asked.path)

        server.stop()
        assertUnavailable(_ = try identity.status())
        assertUnavailable(_ = try identity.takeMaster(allowWeakProtection: true))
        assertUnavailable(_ = try identity.requests())
    }

    func testCodesThatAreNotADevicesAreRefusedBeforeAnythingIsSent() throws {
        let (keys, _) = try joined(server.url)
        let identity = try phoneIdentity(keys, store: server.url)
        let before = server.seen.count
        for code in ["coasys:offer:1:nope", "hello"] {
            XCTAssertThrowsError(try identity.scanDevice(code: code)) {
                guard case .Invalid = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
            }
        }
        XCTAssertEqual(server.seen.count, before)
    }

    func testAPhoneInNoIdentityHasNoIdentityToShow() throws {
        let keys = try deviceKeys()
        _ = try keys.create()
        let identity = try phoneIdentity(keys, store: server.url)
        let attempts: [() throws -> Void] = [{ _ = try identity.status() }, { _ = try identity.askForMaster() }]
        for attempt in attempts {
            XCTAssertThrowsError(try attempt()) {
                guard case .NoIdentity = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
            }
        }
        XCTAssertEqual(server.seen.count, 0)
    }

    // MARK: The identity steps

    /// An identity on a phone with new keys, whose store reads its key index (when `indexUp`) and
    /// answers 503 to everything else.
    private func stepsPhone(indexUp: Bool = true) throws -> PhoneIdentity {
        server.answer = { got in
            if indexUp && got.method == "GET" && got.path.hasPrefix("/v1/keys/") {
                return (404, [:], Data(#"{"error":"not-found"}"#.utf8))
            }
            return (503, [:], Data(#"{"error":"busy"}"#.utf8))
        }
        let keys = try deviceKeys()
        _ = try keys.create()
        // An Ed25519 multikey for the store to sign with: this store never signs, the phone only
        // has to trust one.
        let storeKey = try deviceKeys("store").create().sign
        return try phoneIdentity(keys, store: server.url, storeKeys: [storeKey])
    }

    func testAMakeRunsThroughTheHandleAndAStoreThatIsDownStopsIt() throws {
        let identity = try stepsPhone()
        let flow = try identity.startMake(allowWeakProtection: true)
        guard case .showWords(let words) = try flow.next() else { return XCTFail("no words") }
        // A guard, not an assertion: the range below is only valid for words that are there.
        guard words.count == 12 else { return XCTFail("12 words, not \(words.count)") }

        guard case .confirmWords(let positions, let error) = try flow.step(input: .wordsWritten) else {
            return XCTFail("no confirmation")
        }
        XCTAssertNil(error)
        guard positions.count == 2, positions.allSatisfy({ (1...words.count).contains(Int($0)) }) else {
            return XCTFail("two positions among the \(words.count) words, not \(positions)")
        }
        let first = words[Int(positions[0]) - 1]
        let second = words[Int(positions[1]) - 1]
        let wrong = second == "abandon" ? "ability" : "abandon"
        guard case .confirmWords(_, let refused) = try flow.step(input: .confirmWords(first: first, second: wrong))
        else { return XCTFail("a wrong word asks again") }
        XCTAssertNotNil(refused)

        XCTAssertThrowsError(try flow.step(input: .twelveWords(words: words.joined(separator: " ")))) {
            guard case .WrongInput = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
        }
        XCTAssertFalse(flow.ended())

        guard case .nameDevice = try flow.step(input: .confirmWords(first: first, second: second)) else {
            return XCTFail("no name screen")
        }
        guard case .makeStopped(let did, let reason, let pending) = try flow.step(input: .nameDevice(name: "Test phone"))
        else { return XCTFail("the store is down") }
        XCTAssertTrue(reason.contains("Can't connect."), reason)
        XCTAssertTrue(server.seen.contains { $0.method == "POST" })
        XCTAssertTrue(pending)
        // `pending` means the phone kept the identity to retry: a missing record is a failure here.
        XCTAssertEqual(try XCTUnwrap(identity.pendingIdentity()), try XCTUnwrap(did))

        flow.cancel()
        XCTAssertThrowsError(try flow.step(input: .tryAgain)) {
            guard case .Ended = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
        }
        // `cancel` drops the flow's inputs; its thread ends when it next wakes, not in the call.
        let deadline = Date().addingTimeInterval(5)
        while !flow.ended() && Date() < deadline { Thread.sleep(forTimeInterval: 0.01) }
        XCTAssertTrue(flow.ended())
    }

    func testAMakeWithTheStoreDownShowsNoWords() throws {
        let identity = try stepsPhone(indexUp: false)
        let flow = try identity.startMake(allowWeakProtection: true)
        assertUnavailable(_ = try flow.next())
        XCTAssertThrowsError(try flow.step(input: .wordsWritten)) {
            guard case .Ended = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
        }
        XCTAssertTrue(flow.ended())
        XCTAssertNil(try identity.pendingIdentity())
    }

    func testAStartIsRefusedBeforeAnyWordExists() throws {
        let identity = try stepsPhone()
        // The tests' sealing key is a software one: refused until the person agrees.
        XCTAssertThrowsError(try identity.startMake(allowWeakProtection: false)) {
            guard case .WeakProtection(let message) = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
            XCTAssertTrue(message.contains("software"), message)
        }
        XCTAssertThrowsError(try identity.startRotate(allowWeakProtection: true)) {
            guard case .NoIdentity = $0 as? PhoneKeyError else { return XCTFail("\($0)") }
        }
        XCTAssertNil(try identity.pendingIdentity())
        XCTAssertNil(try identity.finishPending())
    }

    // MARK: The screens' JSON

    func testEveryInputThePageSendsBecomesTheFlowsInput() throws {
        let cases: [([String: Any], PhoneInput)] = [
            (["input": "words-written"], .wordsWritten),
            (["input": "confirm-words", "first": "apple", "second": "zoo"], .confirmWords(first: "apple", second: "zoo")),
            (["input": "name-device"], .nameDevice(name: nil)),
            (["input": "name-device", "name": "iPhone"], .nameDevice(name: "iPhone")),
            (["input": "twelve-words", "words": "a b c"], .twelveWords(words: "a b c")),
            (["input": "lock-out", "keyIds": ["d1", "d3"], "name": "New phone"], .lockOut(keyIds: ["d1", "d3"], name: "New phone")),
            (["input": "lock-out"], .lockOut(keyIds: [], name: nil)),
            (["input": "try-again"], .tryAgain),
        ]
        for (json, input) in cases {
            XCTAssertEqual(try IdentityStepsJson.input(of: json), input)
        }
    }

    func testAnInputThatIsNoneOrLacksItsWordsIsRefused() {
        let cases: [([String: Any]?, String)] = [
            (nil, "the step needs its input"),
            ([:], "the step needs its input"),
            (["input": "paste"], "\"paste\" is not an input of the identity steps"),
            (["input": "confirm-words", "first": "a"], "the input needs \"second\""),
            (["input": "twelve-words", "words": NSNull()], "the input needs \"words\""),
            (["input": "lock-out", "keyIds": [1]], "keyIds are strings"),
        ]
        for (json, message) in cases {
            XCTAssertThrowsError(try IdentityStepsJson.input(of: json)) {
                XCTAssertEqual($0 as? IdentityStepsJson.BadInput, .init(message: message))
            }
        }
    }

    func testEveryScreenReadsAsThePageExpects() {
        let shown = IdentityStepsJson.screenJson(.showWords(words: (1...12).map { "w\($0)" }))
        XCTAssertEqual(shown["screen"] as? String, "show-words")
        XCTAssertEqual((shown["words"] as? [String])?.count, 12)

        let confirm = IdentityStepsJson.screenJson(.confirmWords(positions: [3, 9], error: nil))
        XCTAssertEqual(confirm["screen"] as? String, "confirm-words")
        XCTAssertEqual(confirm["positions"] as? [Int], [3, 9])
        XCTAssertTrue(confirm["error"] is NSNull)

        XCTAssertEqual(IdentityStepsJson.screenJson(.nameDevice)["screen"] as? String, "name-device")

        let enter = IdentityStepsJson.screenJson(.enterWords(purpose: "restore", error: "not these", position: 4))
        XCTAssertEqual(enter["purpose"] as? String, "restore")
        XCTAssertEqual(enter["position"] as? Int, 4)

        let devices = IdentityStepsJson.screenJson(
            .restoreDevices(
                did: "did:webvh:x",
                devices: [
                    RestoreDeviceView(keyId: "d1", name: "Laptop", kind: "desktop-app", lockOut: true),
                    RestoreDeviceView(keyId: "d2", name: nil, kind: nil, lockOut: false),
                ],
                note: nil))
        XCTAssertEqual(devices["screen"] as? String, "restore-devices")
        let rows = devices["devices"] as? [[String: Any]]
        XCTAssertEqual(rows?.first?["keyId"] as? String, "d1")
        XCTAssertEqual(rows?.first?["lockOut"] as? Bool, true)
        XCTAssertTrue(rows?.last?["name"] is NSNull)

        let ready = IdentityStepsJson.screenJson(.identityReady(did: "did:webvh:x", keyId: "d1", note: nil))
        XCTAssertEqual(ready["screen"] as? String, "identity-ready")
        XCTAssertEqual(ready["keyId"] as? String, "d1")

        let stopped = IdentityStepsJson.screenJson(.makeStopped(did: nil, reason: "offline", pending: true))
        XCTAssertEqual(stopped["screen"] as? String, "make-stopped")
        XCTAssertEqual(stopped["pending"] as? Bool, true)
        XCTAssertTrue(stopped["did"] is NSNull)

        let restored = IdentityStepsJson.screenJson(
            .restored(did: "did:webvh:x", name: "Phone", keyId: "d4", revoked: ["d1"], note: nil))
        XCTAssertEqual(restored["screen"] as? String, "restored")
        XCTAssertEqual(restored["revoked"] as? [String], ["d1"])

        let notRevoked = IdentityStepsJson.screenJson(
            .rotatedNotRevoked(index: 1, keyIds: ["d1", "d2"], names: ["Laptop", nil], reason: "refused"))
        XCTAssertEqual(notRevoked["screen"] as? String, "rotated-not-revoked")
        XCTAssertEqual(notRevoked["keyIds"] as? [String], ["d1", "d2"])
        XCTAssertEqual((notRevoked["names"] as? [Any])?.first as? String, "Laptop")
        XCTAssertTrue((notRevoked["names"] as? [Any])?.last is NSNull)
        XCTAssertEqual(notRevoked["needsWords"] as? Bool, false)

        let notLinked = IdentityStepsJson.screenJson(
            .restoreNotLinked(did: "did:webvh:x", revoked: ["d1"], reason: "offline"))
        XCTAssertEqual(notLinked["screen"] as? String, "restore-not-linked")

        let rotated = IdentityStepsJson.screenJson(.masterRotated(index: 2, revoked: [], note: "sent"))
        XCTAssertEqual(rotated["screen"] as? String, "master-rotated")
        XCTAssertEqual(rotated["index"] as? Int, 2)
        XCTAssertEqual(rotated["note"] as? String, "sent")

        let notKept = IdentityStepsJson.screenJson(
            .masterNotKept(index: 2, revoked: [], reason: "the prompt", note: nil))
        XCTAssertEqual(notKept["screen"] as? String, "master-not-kept")

        for screen in [shown, confirm, enter, devices, ready, stopped, restored, notRevoked, notLinked, rotated, notKept] {
            XCTAssertTrue(JSONSerialization.isValidJSONObject(screen))
        }
    }

    // MARK: Offers

    /// A well-formed `coasys:offer:1:` string, as a custody holder makes one.
    private func offerString(_ store: String) -> (text: String, scid: String, offerId: String) {
        func random(_ count: Int) -> Data { Data((0..<count).map { _ in UInt8.random(in: 0...255) }) }
        let scid = base58(Data([0x12, 0x20]) + Data(SHA256.hash(data: random(16))))
        let offerId = base58(random(16))
        let s = base58(random(32))
        // JCS: keys sorted, no whitespace; the values here need no escaping.
        let json = #"{"offerId":"\#(offerId)","s":"\#(s)","scid":"\#(scid)","store":"\#(store)"}"#
        return ("coasys:offer:1:" + base58(Data(json.utf8)), scid, offerId)
    }

    /// Base58, Bitcoin's alphabet.
    private func base58(_ data: Data) -> String {
        let alphabet = Array("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz")
        var digits: [Int] = []
        for byte in data {
            var carry = Int(byte)
            for index in digits.indices {
                carry += digits[index] << 8
                digits[index] = carry % 58
                carry /= 58
            }
            while carry > 0 {
                digits.append(carry % 58)
                carry /= 58
            }
        }
        let zeros = data.prefix(while: { $0 == 0 }).count
        return String(repeating: "1", count: zeros) + String(digits.reversed().map { alphabet[$0] })
    }
}

/// An HTTP/1.1 server on the loopback, one connection per request.
final class TestServer: @unchecked Sendable {
    struct Seen {
        let method: String
        let path: String
        let headers: [String: String]
        let body: Data
    }

    typealias Answer = (Int, [String: String], Data)

    struct NoServer: Error {
        let step: String
        let code: Int32
    }

    private let lock = NSLock()
    private var requests: [Seen] = []
    private var handler: (Seen) -> Answer = { _ in (503, [:], Data(#"{"error":"busy"}"#.utf8)) }
    private var isStopped = false
    /// Set once a connection of `stop`'s own has been made to wake `accept`.
    private var isWoken = false
    /// Set by the thread that accepts, as it closes the listener: the only place that does.
    private var isClosed = false
    /// Signalled when the thread that accepts has closed the listener.
    private let closed = DispatchSemaphore(value: 0)
    private let port: sockaddr_in
    let url: String

    var seen: [Seen] { lock.withLock { requests } }

    var answer: (Seen) -> Answer {
        get { lock.withLock { handler } }
        set { lock.withLock { handler = newValue } }
    }

    init() throws {
        let descriptor = socket(AF_INET, SOCK_STREAM, 0)
        guard descriptor >= 0 else { throw NoServer(step: "socket", code: errno) }
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let bound = withUnsafeMutablePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { raw in
                bind(descriptor, raw, length) == 0 && listen(descriptor, 16) == 0
                    && getsockname(descriptor, raw, &length) == 0
            }
        }
        guard bound else {
            close(descriptor)
            throw NoServer(step: "listen", code: errno)
        }
        port = address
        url = "http://127.0.0.1:\(UInt16(bigEndian: address.sin_port))"
        // The thread alone closes the listener, so its descriptor cannot be another's while it is used.
        Thread.detachNewThread { [weak self, closed] in
            defer {
                close(descriptor)
                self?.lock.withLock { self?.isClosed = true }
                closed.signal()
            }
            while true {
                let client = accept(descriptor, nil, nil)
                if client < 0 { return }
                defer { close(client) }
                guard let self, !self.lock.withLock({ self.isStopped }) else { return }
                // A client that gave up must not raise SIGPIPE in the test host.
                var on: Int32 = 1
                setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
                self.serve(client)
            }
        }
    }

    /// Stops serving and, unless a client holds the thread past the wait, returns with the port
    /// refusing connections.
    func stop() {
        // The wake is owed until one has been made, or the thread has closed the listener. A call
        // that could not make it (no descriptor to spare) leaves it owed, for a later call to retry.
        let owed: Bool = lock.withLock {
            isStopped = true
            return !isClosed && !isWoken
        }
        guard owed else { return }
        // A connection of our own wakes `accept`.
        let wake = socket(AF_INET, SOCK_STREAM, 0)
        guard wake >= 0 else { return }
        defer { close(wake) }
        var address = port
        let connected = withUnsafePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { raw in
                connect(wake, raw, socklen_t(MemoryLayout<sockaddr_in>.size)) == 0
            }
        }
        guard connected else { return }
        lock.withLock { isWoken = true }
        _ = closed.wait(timeout: .now() + 2)
    }

    private func serve(_ client: Int32) {
        var received = Data()
        var chunk = [UInt8](repeating: 0, count: 64 * 1024)
        func more() -> Bool {
            let count = recv(client, &chunk, chunk.count, 0)
            if count <= 0 { return false }
            received.append(contentsOf: chunk[0..<count])
            return true
        }
        let separator = Data("\r\n\r\n".utf8)
        while received.range(of: separator) == nil {
            if !more() { return }
        }
        guard let end = received.range(of: separator) else { return }
        var lines = String(decoding: received[received.startIndex..<end.lowerBound], as: UTF8.self)
            .components(separatedBy: "\r\n")
        let first = lines.removeFirst().split(separator: " ").map(String.init)
        guard first.count >= 2 else { return }
        var headers: [String: String] = [:]
        for line in lines {
            guard let colon = line.firstIndex(of: ":") else { continue }
            headers[line[..<colon].lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        let wanted = Int(headers["content-length"] ?? "") ?? 0
        while received.distance(from: end.upperBound, to: received.endIndex) < wanted {
            if !more() { break }
        }
        let request = Seen(
            method: first[0], path: first[1], headers: headers, body: Data(received[end.upperBound...]))
        lock.withLock { requests.append(request) }

        let (status, replyHeaders, body) = answer(request)
        var head = "HTTP/1.1 \(status) X\r\n"
        for (name, value) in replyHeaders { head += "\(name): \(value)\r\n" }
        head += "Content-Length: \(body.count)\r\nConnection: close\r\n\r\n"
        var reply = Data(head.utf8)
        reply.append(body)
        reply.withUnsafeBytes { bytes in
            guard let base = bytes.baseAddress else { return }
            var sent = 0
            while sent < bytes.count {
                let count = Darwin.send(client, base + sent, bytes.count - sent, 0)
                if count <= 0 { return }
                sent += count
            }
        }
    }
}
