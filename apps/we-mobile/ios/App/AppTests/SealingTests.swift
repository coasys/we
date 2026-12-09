import CryptoKit
import Foundation
import LocalAuthentication
import Security
import XCTest

@testable import App

/// The person's biometric for the tests, which cannot enroll the Simulator: it records the titles it
/// was asked to show and answers as told.
final class TestUnlocking: MasterUnlocking {
    var isEnrolled = true
    var domainState: Data? = Data("first enrolment".utf8)
    var refusal: MasterSealError?
    private(set) var titles: [String] = []

    func unlock(_ control: SecAccessControl, title: String) throws -> LAContext {
        titles.append(title)
        if let refusal { throw refusal }
        return LAContext()
    }
}

/// A software sealing key under its own Keychain service, with no access control flags: the
/// Simulator has no Secure Enclave and no enrolled biometric to unlock one with.
func testKeyStore(_ name: String = "key") -> SeedKeyStore {
    SeedKeyStore(alias: "org.coasys.app.tests.\(name).\(UUID().uuidString)", useEnclave: false)
}

private let signLabel = "coasys:phone-seed:sign:1"
private let encLabel = "coasys:phone-seed:enc:1"

final class SealingTests: XCTestCase {
    private var stores: [SeedKeyStore] = []

    override func tearDown() {
        stores.forEach { $0.delete() }
        stores = []
    }

    private func newStore() -> SeedKeyStore {
        let store = testKeyStore()
        stores.append(store)
        return store
    }

    private func seed() -> Data { Data((1...32).map { UInt8($0) }) }

    // MARK: SeedBox

    func testASealedSeedOpensOnlyUnderItsOwnLabelKeyAndUntampered() throws {
        let key = P256.KeyAgreement.PrivateKey()
        let sealed = try SeedBox.seal(seed(), label: signLabel, with: key)
        XCTAssertEqual(sealed.count, 1 + 65 + 12 + 32 + 16)
        XCTAssertEqual(sealed.first, 1)
        XCTAssertEqual(try SeedBox.open(sealed, label: signLabel, with: key), seed())
        XCTAssertNotEqual(try SeedBox.seal(seed(), label: signLabel, with: key), sealed)

        XCTAssertThrowsError(try SeedBox.open(sealed, label: encLabel, with: key))
        XCTAssertThrowsError(try SeedBox.open(sealed, label: signLabel, with: P256.KeyAgreement.PrivateKey()))
        for index in [0, 20, 70, sealed.count - 1] {
            var tampered = sealed
            tampered[index] ^= 1
            XCTAssertThrowsError(try SeedBox.open(tampered, label: signLabel, with: key), "byte \(index)")
        }
        XCTAssertThrowsError(try SeedBox.open(Data(count: 10), label: signLabel, with: key))
    }

    // MARK: SeedKeyStore

    func testAKeyIsKeptInTheKeychainUntilDeleted() throws {
        let store = newStore()
        XCTAssertNil(try store.about())
        let made = try store.create()
        XCTAssertEqual(made.home, .software)
        XCTAssertEqual(made.home.protection, "software")
        XCTAssertEqual(try store.about(), made)

        let key = try store.load(made)
        XCTAssertEqual(
            try store.load(made).publicKey.x963Representation, key.publicKey.x963Representation)

        // A new key forgets the old one.
        _ = try store.create()
        XCTAssertNotEqual(
            try store.load(made).publicKey.x963Representation, key.publicKey.x963Representation)

        store.delete()
        XCTAssertNil(try store.about())
        XCTAssertThrowsError(try store.load(made))
    }

    func testTheEnrolledSetIsKeptWithTheKey() throws {
        let store = newStore()
        try store.create(domainState: Data("set".utf8))
        XCTAssertEqual(try store.about()?.domainState, Data("set".utf8))
    }

    // MARK: AesGcmSealer

    func testTheDeviceSealerMakesItsKeyAtTheFirstSealAndOpensWhatItSealed() throws {
        let sealer = AesGcmSealer(store: newStore())
        XCTAssertEqual(sealer.protection(), "none")
        XCTAssertThrowsError(try sealer.open(label: signLabel, sealed: Data(count: 126)))
        let sealed = try sealer.seal(label: signLabel, plaintext: seed())
        XCTAssertEqual(sealer.protection(), "software")
        XCTAssertEqual(try sealer.open(label: signLabel, sealed: sealed), seed())
        XCTAssertThrowsError(try sealer.open(label: encLabel, sealed: sealed)) {
            XCTAssertNotNil($0 as? SealError)
        }
    }

    func testSeedsSealedUnderOneKeyDoNotOpenUnderAnother() throws {
        let sealed = try AesGcmSealer(store: newStore()).seal(label: signLabel, plaintext: seed())
        let other = AesGcmSealer(store: newStore())
        _ = try other.seal(label: signLabel, plaintext: seed())
        XCTAssertThrowsError(try other.open(label: signLabel, sealed: sealed))
    }

    func testWipeZeroesWhatOpenHandedOut() throws {
        let sealer = AesGcmSealer(store: newStore())
        let sealed = try sealer.seal(label: signLabel, plaintext: seed())
        let opened = try sealer.open(label: signLabel, sealed: sealed)
        XCTAssertEqual(opened, seed())
        sealer.wipe()
        XCTAssertEqual(opened, Data(count: 32))
    }

    // MARK: BiometricMasterSealer

    func testAMasterKeyIsSealedAndOpenedOnlyAfterThePersonIsAskedEachTime() throws {
        let unlocking = TestUnlocking()
        let sealer = BiometricMasterSealer(unlocking: unlocking, store: newStore())
        let sealed = try sealer.seal(label: "master", plaintext: seed(), prompt: "to keep it")
        let opened = try sealer.open(label: "master", sealed: sealed, prompt: "to use it")
        XCTAssertEqual(opened, seed())
        XCTAssertEqual(unlocking.titles, ["to keep it", "to use it"])
        sealer.wipe()
        XCTAssertEqual(opened, Data(count: 32))
    }

    func testARefusedPromptIsTheAnswer() throws {
        let unlocking = TestUnlocking()
        let sealer = BiometricMasterSealer(unlocking: unlocking, store: newStore())
        let sealed = try sealer.seal(label: "master", plaintext: seed(), prompt: "p")
        unlocking.refusal = .Cancelled
        XCTAssertThrowsError(try sealer.open(label: "master", sealed: sealed, prompt: "p")) {
            XCTAssertEqual($0 as? MasterSealError, .Cancelled)
        }
        XCTAssertThrowsError(try sealer.seal(label: "master", plaintext: seed(), prompt: "p")) {
            XCTAssertEqual($0 as? MasterSealError, .Cancelled)
        }
    }

    func testWithNoBiometricEnrolledNothingIsAskedAndNoKeyMade() throws {
        let unlocking = TestUnlocking()
        unlocking.isEnrolled = false
        let store = newStore()
        let sealer = BiometricMasterSealer(unlocking: unlocking, store: store)
        XCTAssertFalse(sealer.canAuthenticate())
        XCTAssertEqual(sealer.protection(), "none")
        XCTAssertThrowsError(try sealer.seal(label: "master", plaintext: seed(), prompt: "p")) {
            XCTAssertEqual($0 as? MasterSealError, .NoBiometrics)
        }
        XCTAssertEqual(unlocking.titles, [])
        XCTAssertNil(try store.about())
    }

    func testANewEnrolmentEndsTheKeyAndTheNextSealMakesANewOne() throws {
        let unlocking = TestUnlocking()
        let sealer = BiometricMasterSealer(unlocking: unlocking, store: newStore())
        let sealed = try sealer.seal(label: "master", plaintext: seed(), prompt: "p")
        unlocking.domainState = Data("another face".utf8)
        XCTAssertThrowsError(try sealer.open(label: "master", sealed: sealed, prompt: "p")) {
            XCTAssertEqual($0 as? MasterSealError, .Invalidated)
        }
        XCTAssertEqual(unlocking.titles, ["p"])

        let again = try sealer.seal(label: "master", plaintext: seed(), prompt: "p")
        XCTAssertEqual(try sealer.open(label: "master", sealed: again, prompt: "p"), seed())
        XCTAssertThrowsError(try sealer.open(label: "master", sealed: sealed, prompt: "p")) {
            guard case .Failed = $0 as? MasterSealError else { return XCTFail("\($0)") }
        }
    }

    func testWhatIsNoSealedMasterKeyIsRefusedWithoutAPrompt() {
        let unlocking = TestUnlocking()
        let sealer = BiometricMasterSealer(unlocking: unlocking, store: newStore())
        XCTAssertThrowsError(try sealer.open(label: "master", sealed: Data(count: 10), prompt: "p")) {
            guard case .Failed = $0 as? MasterSealError else { return XCTFail("\($0)") }
        }
        XCTAssertEqual(unlocking.titles, [])
    }

    func testTheBiometricKeyIsBoundToTheCurrentEnrolment() throws {
        let sealer = SeedKeyStore(alias: "unused", flags: [.biometryCurrentSet], useEnclave: true)
        XCTAssertNoThrow(try sealer.accessControl(for: .enclave))
        XCTAssertNoThrow(try sealer.accessControl(for: .software))
    }
}
