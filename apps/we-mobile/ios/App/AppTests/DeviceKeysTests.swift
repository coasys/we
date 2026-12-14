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
        server.stop()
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
        XCTAssertEqual(try identity.pendingIdentity(), did)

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

        for screen in [shown, confirm, enter, devices, ready, stopped, restored, notRevoked, notLinked, replaced, notKept] {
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
        let isFirst: Bool = lock.withLock {
            defer { isStopped = true }
            return !isStopped
        }
        guard isFirst else { return }
        // A connection of our own wakes `accept`.
        let wake = socket(AF_INET, SOCK_STREAM, 0)
        guard wake >= 0 else { return }
        defer { close(wake) }
        var address = port
        _ = withUnsafePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { raw in
                connect(wake, raw, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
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
