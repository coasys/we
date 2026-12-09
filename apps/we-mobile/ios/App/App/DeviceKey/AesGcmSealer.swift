import Foundation
import Security

/// Seals the phone's device and enc seeds under a Secure Enclave key that needs no biometric (the
/// phone being unlocked is enough). The counterpart of Android's `AesGcmSealer` over `KeystoreKey`;
/// the form is `SeedBox`'s.
final class AesGcmSealer: Sealer, @unchecked Sendable {
    private let store: SeedKeyStore
    private let lock = NSLock()
    private let handedOut = HandedOut()

    init(store: SeedKeyStore = SeedKeyStore(alias: SeedKeyStore.deviceAlias)) {
        self.store = store
    }

    /// How the seeds are kept: `tee`, `software`, `none` before there is a key, `unknown` when the
    /// Keychain does not say.
    func protection() -> String {
        do { return try store.about()?.home.protection ?? "none" } catch { return "unknown" }
    }

    func seal(label: String, plaintext: Data) throws -> Data {
        do {
            return try lock.withLock {
                let about = try store.about() ?? store.create()
                return try SeedBox.seal(plaintext, label: label, with: try store.load(about))
            }
        } catch {
            throw SealError.Failed(reason: String(describing: error))
        }
    }

    func open(label: String, sealed: Data) throws -> Data {
        do {
            return try lock.withLock {
                guard SeedBox.looksSealed(sealed) else { throw SeedBox.NotSealed() }
                guard let about = try store.about() else {
                    throw KeychainError(operation: "find the sealing key", status: errSecItemNotFound)
                }
                return handedOut.keep(try SeedBox.open(sealed, label: label, with: try store.load(about)))
            }
        } catch {
            throw SealError.Failed(reason: String(describing: error))
        }
    }

    func wipe() { handedOut.wipe() }
}
