import Foundation

/// Which QR codes a scan accepts, and how a scan can end. Apart from the camera, so tests reach it.
enum ScanCode {
    enum Result: Equatable {
        case text(String)
        case denied
        case cancelled
        case noCamera
    }

    /// Whether a QR code's text is a code of the step: the code itself (`coasys:device:1:…`), or a
    /// link carrying it after its `#`, as an offer link does (`https://…/o#coasys:offer:1:…`). The
    /// text goes back whole; the Rust crate parses it.
    static func carries(_ text: String, prefix: String) -> Bool {
        guard !prefix.isEmpty else { return false }
        if text.hasPrefix(prefix) { return true }
        guard let hash = text.firstIndex(of: "#") else { return false }
        return text[text.index(after: hash)...].hasPrefix(prefix)
    }
}
