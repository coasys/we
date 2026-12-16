import Foundation

/// Which page of the WebView a plugin call comes from. The counterpart of Android's `CallerPage`.
///
/// Every page WE shows is the same origin, and WE runs installed modules and cartridges in it, so
/// "a call from this app" says nothing about who made it. The calls that sign, link a device, send
/// the master key, rename or revoke are the identity page's alone: a page of its own that runs no
/// template, module or store code (`apps/we-mobile/src/identity`). The plugin reads the WebView's
/// address natively and refuses the rest; a script cannot name its own page.
///
/// Compared as text, so nothing a URL parser normalises (an escaped path, a default port, a user
/// name before the host) can pass for the app's own address.
enum CallerPage {
    /// The identity page's path: `IDENTITY_PAGE` in `apps/we-web/src/platform/phoneCustody.ts`.
    static let identityPath = "/mobile/identity.html"

    /// The origin Capacitor serves the app under on iOS. WKWebView takes no scheme handler for
    /// https, so it is not Android's `https://localhost`.
    static let appScheme = "capacitor"
    static let appHost = "localhost"

    private static let appOrigin = "\(appScheme)://\(appHost)"

    /// An address of the app's own origin: `capacitor://localhost`, no port, no credentials.
    static func isApp(_ url: String?) -> Bool { afterOrigin(url) != nil }

    /// The identity page, exactly: its path, with any query or fragment.
    static func isIdentityPage(_ url: String?) -> Bool {
        guard let rest = afterOrigin(url) else { return false }
        return rest.prefix(while: { $0 != "?" && $0 != "#" }).elementsEqual(identityPath.unicodeScalars)
    }

    /// What follows the app's origin in `url`; nil when `url` is not under it.
    private static func afterOrigin(_ url: String?) -> Substring.UnicodeScalarView? {
        guard let url, url.unicodeScalars.starts(with: appOrigin.unicodeScalars) else { return nil }
        let rest = Substring(url).unicodeScalars.dropFirst(appOrigin.unicodeScalars.count)
        if let next = rest.first, next != "/", next != "?", next != "#" { return nil }
        return rest
    }
}
