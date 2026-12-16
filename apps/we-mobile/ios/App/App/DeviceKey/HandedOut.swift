import Foundation

/// The opened seeds a sealer gave to Rust, kept so `wipe` can zero them. Each is handed out as a
/// `Data` over a buffer this holds, so zeroing the buffer zeroes what was handed out.
///
/// What this cannot reach: the copy uniffi makes to pass the bytes to Rust, and whatever Swift's
/// `Data` or CryptoKit copied on the way. Rust wipes its own copy.
final class HandedOut: @unchecked Sendable {
    private let lock = NSLock()
    private var buffers: [NSMutableData] = []

    /// `plain` in a buffer of this object's.
    func keep(_ plain: Data) -> Data {
        guard !plain.isEmpty, let buffer = NSMutableData(length: plain.count) else { return plain }
        plain.withUnsafeBytes { bytes in
            if let base = bytes.baseAddress { buffer.replaceBytes(in: NSRange(location: 0, length: bytes.count), withBytes: base) }
        }
        lock.withLock { buffers.append(buffer) }
        return Data(bytesNoCopy: buffer.mutableBytes, count: buffer.length, deallocator: .custom { _, _ in
            withExtendedLifetime(buffer) {}
        })
    }

    func wipe() {
        lock.withLock {
            for buffer in buffers {
                _ = memset_s(buffer.mutableBytes, buffer.length, 0, buffer.length)
            }
            buffers.removeAll()
        }
    }
}
