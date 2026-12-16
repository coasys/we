import CryptoKit
import Foundation
import LocalAuthentication
import Security

/// A P-256 key agreement key that seals seeds: the Secure Enclave's, or (where there is no Secure
/// Enclave) one in software.
protocol SeedKey {
    var publicKey: P256.KeyAgreement.PublicKey { get }
    func sharedSecretFromKeyAgreement(with publicKeyShare: P256.KeyAgreement.PublicKey) throws -> SharedSecret
}

extension P256.KeyAgreement.PrivateKey: SeedKey {}
extension SecureEnclave.P256.KeyAgreement.PrivateKey: SeedKey {}

struct KeychainError: Error, CustomStringConvertible {
    let operation: String
    let status: OSStatus

    var description: String {
        let message = SecCopyErrorMessageString(status, nil) as String? ?? "no detail"
        return "the Keychain could not \(operation): \(message) (\(status))"
    }
}

/// One sealing key and how it is kept. The counterpart of Android's `KeystoreKey` (no `flags`) and
/// `MasterKeystoreKey` (`.biometryCurrentSet`: the key works only after the person's biometric, and
/// stops working when the enrolled set changes).
///
/// With a Secure Enclave the private key never leaves it: the Keychain holds only the Enclave's
/// opaque blob for it, which no other device can use. Without one (the Simulator) the private key
/// itself is a Keychain item, under the same access control. Items are `ThisDeviceOnly`, so they are
/// in no backup that can be restored elsewhere. Unlike Android's Keystore keys, Keychain items
/// outlive the app being deleted; the next install seals under the same key.
///
/// Two generic-password items under the service `alias`: `key` (the blob, behind the access control
/// when it is a software key) and `about` (how it is kept and the biometric set it was made under),
/// which is readable without a prompt.
struct SeedKeyStore {
    enum Home: UInt8 {
        case enclave = 1
        case software = 2

        /// The word `status()` and `identityStatus()` report: Android's for its TEE and software keys.
        var protection: String { self == .enclave ? "tee" : "software" }
    }

    struct About: Equatable {
        let home: Home
        /// `LAContext.evaluatedPolicyDomainState` when a biometric key was made; nil for others.
        let domainState: Data?
    }

    static let deviceAlias = "org.coasys.app.device-seeds.v1"
    static let masterAlias = "org.coasys.app.master-seeds.v1"

    let alias: String
    let flags: SecAccessControlCreateFlags
    let useEnclave: Bool

    init(alias: String, flags: SecAccessControlCreateFlags = [], useEnclave: Bool = SecureEnclave.isAvailable) {
        self.alias = alias
        self.flags = flags
        self.useEnclave = useEnclave
    }

    /// The access control a key in `home` is made under.
    func accessControl(for home: Home) throws -> SecAccessControl {
        var all = flags
        if home == .enclave { all.insert(.privateKeyUsage) }
        var error: Unmanaged<CFError>?
        guard let control = SecAccessControlCreateWithFlags(
            kCFAllocatorDefault, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, all, &error)
        else {
            let detail = error.map { String(describing: $0.takeRetainedValue()) } ?? "no detail"
            throw KeychainError(operation: "make an access control (\(detail))", status: errSecParam)
        }
        return control
    }

    /// What is kept under this alias, without a prompt; nil when there is no key.
    func about() throws -> About? {
        var query = item("about")
        query[kSecReturnData] = true
        query[kSecMatchLimit] = kSecMatchLimitOne
        guard let data = try read(query) else { return nil }
        guard let first = data.first, let home = Home(rawValue: first) else {
            throw KeychainError(operation: "read what a key is", status: errSecDecode)
        }
        let rest = Data(data.dropFirst())
        return About(home: home, domainState: rest.isEmpty ? nil : rest)
    }

    /// Makes a new key, forgetting any under this alias and what it sealed.
    @discardableResult
    func create(domainState: Data? = nil) throws -> About {
        delete()
        let home: Home = useEnclave ? .enclave : .software
        let blob: Data
        switch home {
        case .enclave:
            blob = try SecureEnclave.P256.KeyAgreement.PrivateKey(
                compactRepresentable: true, accessControl: try accessControl(for: home)).dataRepresentation
        case .software:
            blob = P256.KeyAgreement.PrivateKey().rawRepresentation
        }
        var key = item("key")
        key[kSecValueData] = blob
        if home == .software, !flags.isEmpty {
            key[kSecAttrAccessControl] = try accessControl(for: home)
        } else {
            key[kSecAttrAccessible] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        }
        try add(key)

        var about = item("about")
        about[kSecValueData] = Data([home.rawValue]) + (domainState ?? Data())
        about[kSecAttrAccessible] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        try add(about)
        return About(home: home, domainState: domainState)
    }

    /// The key itself. `context` is an `LAContext` the person has authenticated, for a biometric key.
    func load(_ about: About, context: LAContext? = nil) throws -> SeedKey {
        var query = item("key")
        query[kSecReturnData] = true
        query[kSecMatchLimit] = kSecMatchLimitOne
        if let context { query[kSecUseAuthenticationContext] = context }
        guard let blob = try read(query) else {
            throw KeychainError(operation: "find the sealing key", status: errSecItemNotFound)
        }
        switch about.home {
        case .enclave:
            return try SecureEnclave.P256.KeyAgreement.PrivateKey(
                dataRepresentation: blob, authenticationContext: context)
        case .software:
            return try P256.KeyAgreement.PrivateKey(rawRepresentation: blob)
        }
    }

    func delete() {
        SecItemDelete(item("about") as CFDictionary)
        SecItemDelete(item("key") as CFDictionary)
    }

    private func item(_ account: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: alias, kSecAttrAccount: account]
    }

    private func add(_ attributes: [CFString: Any]) throws {
        let status = SecItemAdd(attributes as CFDictionary, nil)
        guard status == errSecSuccess else { throw KeychainError(operation: "keep a key", status: status) }
    }

    private func read(_ query: [CFString: Any]) throws -> Data? {
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else {
            throw KeychainError(operation: "read a key", status: status)
        }
        return data
    }
}
