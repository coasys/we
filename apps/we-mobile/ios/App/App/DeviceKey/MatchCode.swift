import Foundation

/// The match code of a link, compared here and never by the page: the plugin keeps the code it
/// derived from the claim, the person types the one the other device shows into a native prompt, and
/// only this decides whether they are the same. A script on the page can show or hide the code, but
/// it cannot say that they matched. The counterpart of Android's `MatchCode`.
enum MatchCode {
    /// Letters and digits only, upper case: spaces, dashes and case in what was typed do not matter.
    static func normalise(_ text: String) -> String {
        String(text.filter { $0.isLetter || $0.isNumber }).uppercased()
    }

    /// Whether `typed` is the code the plugin derived. An empty code never matches. The time taken
    /// does not depend on where the two differ.
    static func matches(derived: String, typed: String) -> Bool {
        let a = Array(normalise(derived).utf8)
        let b = Array(normalise(typed).utf8)
        if a.isEmpty || b.isEmpty || a.count != b.count { return false }
        return zip(a, b).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
    }
}
