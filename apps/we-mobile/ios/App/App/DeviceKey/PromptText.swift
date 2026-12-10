import Foundation

/// The words of each confirmation, built from what is about to be done and nothing else: the title
/// names the action and whom it is for, so the person is told what their face or finger authorises.
/// Names and addresses come from the page or the other device, so they are cut to a length that fits
/// and stripped of line breaks, control characters and bidirectional controls before they are shown. The counterpart of Android's
/// `PromptText`, with the same sentences.
enum PromptText {
    /// A title and a description.
    struct Words: Equatable {
        let title: String
        let description: String
    }

    private static let maxName = 40

    /// `text` as one short line a person can read: no control characters, line or paragraph
    /// separators or bidirectional controls (which reorder the words around them), cut with an
    /// ellipsis.
    static func plain(_ text: String, max: Int = maxName) -> String {
        var line = String.UnicodeScalarView()
        line.append(contentsOf: text.unicodeScalars.filter {
            switch $0.properties.generalCategory {
            case .control, .lineSeparator, .paragraphSeparator: return false
            default: return !$0.properties.isBidiControl
            }
        })
        let trimmed = String(line).trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.count <= max ? trimmed : String(trimmed.prefix(max - 1)) + "…"
    }

    /// The longest host DNS allows; a longer one is no destination to sign for.
    private static let maxHost = 253

    /// The origin a session is signed for: the same string Rust signs (`session::origin_of` in
    /// ad4m's `ad4m-phone-custody`), by the same steps, so what the person reads is what is signed.
    /// `scheme://host` or `scheme://host:port`: `ws`/`wss` as `http`/`https`, the scheme and host
    /// lower-case, the scheme's default port left out. Nil, and the call refused, never shortened, if
    /// it is no http(s)/ws(s) address, names a user, has a non-ASCII host (an internationalised name
    /// must be given in its punycode `xn--` form: converting it here would show one name and sign
    /// another), a host that is not a plain name or address, a port that is not 1 to 65535 without a
    /// leading zero, or a host longer than 253. ad4m's
    /// `ad4m-phone-custody/tests/origin_vectors.json` holds the implementations to the same answers.
    static func origin(of url: String) -> String? {
        // Scalars throughout: a combining mark after a delimiter must not hide the delimiter.
        var rest = Substring(url).unicodeScalars
        while let first = rest.first, first.properties.isWhitespace { rest.removeFirst() }
        while let last = rest.last, last.properties.isWhitespace { rest.removeLast() }
        let text = String(Substring(rest))

        let scalars = Array(text.unicodeScalars)
        guard let at = scalars.indices.first(where: {
            $0 + 2 < scalars.count && scalars[$0] == ":" && scalars[$0 + 1] == "/" && scalars[$0 + 2] == "/"
        }) else { return nil }
        let scheme: String
        let defaultPort: String
        switch string(scalars[..<at]).lowercased() {
        case "http", "ws": (scheme, defaultPort) = ("http", "80")
        case "https", "wss": (scheme, defaultPort) = ("https", "443")
        default: return nil
        }
        let authority = scalars[(at + 3)...].prefix(while: { $0 != "/" && $0 != "?" && $0 != "#" })
        if authority.isEmpty || authority.contains("@") || authority.contains(where: { $0.value > 0x7f }) {
            return nil
        }
        let lower = Array(string(authority).lowercased().unicodeScalars)
        var host = lower[...]
        var port: String?
        if let colon = lower.lastIndex(of: ":"), !lower[colon...].contains("]") {
            host = lower[..<colon]
            port = string(lower[(colon + 1)...])
        }
        if host.isEmpty || host.count > maxHost || !isPlainHost(host) { return nil }
        if let port, !isCanonicalPort(port) { return nil }
        if let port, port != defaultPort { return "\(scheme)://\(string(host)):\(port)" }
        return "\(scheme)://\(string(host))"
    }

    private static func string(_ scalars: ArraySlice<Unicode.Scalar>) -> String {
        var view = String.UnicodeScalarView()
        view.append(contentsOf: scalars)
        return String(view)
    }

    /// `a-z`, digits, `.`, `-`, `_`, or a bracketed IPv6 address; the host is already lower-case.
    private static func isPlainHost(_ host: ArraySlice<Unicode.Scalar>) -> Bool {
        if host.first == "[" {
            return host.count > 2 && host.last == "]" && host.dropFirst().dropLast().allSatisfy {
                ("0"..."9").contains($0) || ("a"..."f").contains($0) || $0 == ":" || $0 == "."
            }
        }
        return host.allSatisfy {
            ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "." || $0 == "-" || $0 == "_"
        }
    }

    private static func isCanonicalPort(_ port: String) -> Bool {
        guard !port.isEmpty, port.count <= 5, port.first != "0",
              port.unicodeScalars.allSatisfy({ ("0"..."9").contains($0) }),
              let number = Int(port)
        else { return false }
        return number <= 65535
    }

    /// The sign-in prompt. The origin is shown in full, never cut by `plain`: it is the destination
    /// the person authorises, and a cut would show only a trusted-looking prefix of a longer host. It
    /// is in the title and again in the description, which wraps.
    static func signIn(renew: Bool, origin: String) -> Words {
        renew
            ? Words(title: "Stay signed in to \(origin)",
                    description: "This phone will renew its sign-in at \(origin) with its device key.")
            : Words(title: "Sign in to \(origin)",
                    description: "This phone will sign in at \(origin) with its device key.")
    }

    static func sendMaster(device: String) -> Words {
        Words(title: "Send your master key to \(plain(device))",
              description: "That device will be able to act as you. Only continue if you trust it.")
    }

    static func rename(current: String, name: String) -> Words {
        Words(title: "Rename \(plain(current)) to \(plain(name))", description: "Only continue if you asked for this.")
    }
}
