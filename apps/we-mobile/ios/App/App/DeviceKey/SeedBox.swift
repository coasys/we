import CryptoKit
import Foundation

/// The sealed form of a seed:
/// `0x01 ‖ ephemeral public key (65 bytes) ‖ nonce (12) ‖ ciphertext ‖ tag (16)`.
///
/// The AES-256-GCM key is HKDF-SHA256 over an agreement between the sealing key and a fresh
/// ephemeral key, with the label as associated data. The agreement is computed on the sealing key's
/// private side both to seal and to open, so a biometric sealing key asks for the person at a seal
/// too, as Android's does. (The same box could be built from the sealing key's public half and
/// nothing else: it authenticates that a seed was sealed to this key, not by whom. Android's AES key
/// gives both.)
enum SeedBox {
    static let version: UInt8 = 1
    private static let pointBytes = 65
    private static let overhead = 1 + pointBytes + 12 + 16
    private static let info = Data("org.coasys.app.seal.v1".utf8)

    struct NotSealed: Error, CustomStringConvertible {
        var description: String { "not a sealed seed" }
    }

    static func looksSealed(_ sealed: Data) -> Bool {
        sealed.count >= overhead && sealed.first == version
    }

    static func seal(_ plaintext: Data, label: String, with key: SeedKey) throws -> Data {
        let ephemeral = P256.KeyAgreement.PrivateKey().publicKey
        let point = ephemeral.x963Representation
        let box = try AES.GCM.seal(
            plaintext,
            using: try symmetricKey(key, ephemeral, point: point),
            authenticating: Data(label.utf8))
        guard let combined = box.combined else { throw NotSealed() }
        var sealed = Data([version])
        sealed.append(point)
        sealed.append(combined)
        return sealed
    }

    /// The plaintext, in a buffer the caller can zero.
    static func open(_ sealed: Data, label: String, with key: SeedKey) throws -> Data {
        guard looksSealed(sealed) else { throw NotSealed() }
        let point = Data(sealed.dropFirst().prefix(pointBytes))
        let ephemeral = try P256.KeyAgreement.PublicKey(x963Representation: point)
        let box = try AES.GCM.SealedBox(combined: Data(sealed.dropFirst(1 + pointBytes)))
        return try AES.GCM.open(
            box,
            using: try symmetricKey(key, ephemeral, point: point),
            authenticating: Data(label.utf8))
    }

    private static func symmetricKey(
        _ key: SeedKey, _ ephemeral: P256.KeyAgreement.PublicKey, point: Data
    ) throws -> SymmetricKey {
        try key.sharedSecretFromKeyAgreement(with: ephemeral)
            .hkdfDerivedSymmetricKey(using: SHA256.self, salt: point, sharedInfo: info, outputByteCount: 32)
    }
}
