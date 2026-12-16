import CryptoKit
import Foundation
import LocalAuthentication
import Security

/// The person's biometric, as the master sealer needs it. `DeviceUnlock` is the phone's; tests pass
/// their own, because the Simulator cannot be enrolled from a test.
protocol MasterUnlocking {
    /// Whether a biometric is enrolled, which the key needs to be made or used.
    var isEnrolled: Bool { get }
    /// Changes when a face or finger is added or removed; nil when it cannot be read.
    var domainState: Data? { get }
    /// Asks for the person, once, showing `title`: a context on which `control` is unlocked. Blocks
    /// the calling thread (never the main one). Throws `MasterSealError`.
    func unlock(_ control: SecAccessControl, title: String) throws -> LAContext
}

/// Seals and opens a master key's seed under a key that needs the person's biometric, one prompt per
/// use. The counterpart of Android's `BiometricMasterSealer` over `MasterKeystoreKey`; the form is
/// `SeedBox`'s. The prompt's title is the sentence the Rust side passes, which says what the master
/// key is about to do ("Confirm it's you to link a device").
///
/// The key is made with `.biometryCurrentSet`, so a new face or finger ends it. The enrolled set is
/// also recorded when the key is made, to answer `Invalidated` rather than a prompt that fails.
final class BiometricMasterSealer: MasterSealer, @unchecked Sendable {
    private let store: SeedKeyStore
    private let unlocking: MasterUnlocking
    private let lock = NSLock()
    private let handedOut = HandedOut()

    init(
        unlocking: MasterUnlocking,
        store: SeedKeyStore = SeedKeyStore(alias: SeedKeyStore.masterAlias, flags: [.biometryCurrentSet])
    ) {
        self.unlocking = unlocking
        self.store = store
    }

    func canAuthenticate() -> Bool { unlocking.isEnrolled }

    func protection() -> String {
        do {
            return try lock.withLock {
                if let about = try store.about() { return about.home.protection }
                guard unlocking.isEnrolled else { return "none" }
                return try store.create(domainState: unlocking.domainState).home.protection
            }
        } catch {
            return "unknown"
        }
    }

    func seal(label: String, plaintext: Data, prompt: String) throws -> Data {
        try masterErrors {
            guard unlocking.isEnrolled else { throw MasterSealError.NoBiometrics }
            // A key a new enrolment ended cannot seal again, and what it sealed cannot open any more
            // either: it is forgotten and a new key made.
            let about = try lock.withLock {
                if let about = try store.about(), !isStale(about) { return about }
                return try store.create(domainState: unlocking.domainState)
            }
            return try SeedBox.seal(plaintext, label: label, with: try unlockedKey(about, title: prompt))
        }
    }

    func open(label: String, sealed: Data, prompt: String) throws -> Data {
        try masterErrors {
            guard SeedBox.looksSealed(sealed) else { throw MasterSealError.Failed(reason: "not a sealed master key") }
            guard unlocking.isEnrolled else { throw MasterSealError.NoBiometrics }
            guard let about = try lock.withLock({ try store.about() }), !isStale(about) else {
                throw MasterSealError.Invalidated
            }
            let key = try unlockedKey(about, title: prompt)
            do {
                return handedOut.keep(try SeedBox.open(sealed, label: label, with: key))
            } catch CryptoKitError.authenticationFailure {
                throw MasterSealError.Failed(reason: "the sealed master key does not open under this label")
            }
        }
    }

    func wipe() { handedOut.wipe() }

    private func isStale(_ about: SeedKeyStore.About) -> Bool {
        guard let made = about.domainState, let now = unlocking.domainState else { return false }
        return made != now
    }

    private func unlockedKey(_ about: SeedKeyStore.About, title: String) throws -> SeedKey {
        let context = try unlocking.unlock(try store.accessControl(for: about.home), title: title)
        return try store.load(about, context: context)
    }

    /// The callback may throw only `MasterSealError`.
    private func masterErrors<T>(_ body: () throws -> T) throws -> T {
        do {
            return try body()
        } catch let error as MasterSealError {
            throw error
        } catch {
            throw MasterSealError.Failed(reason: String(describing: error))
        }
    }
}
