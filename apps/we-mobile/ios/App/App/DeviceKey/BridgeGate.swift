import WebKit

/// Takes the place of Capacitor's `bridge` message handler and drops the messages that would reach
/// `DeviceKey` from anywhere but the main frame of the app's own origin. Capacitor on iOS hands a
/// plugin any frame's message and says nothing about the sender, so the check has to be here, in
/// front of it. The counterpart of Android's `BridgeTransport` and `TransportWebView`.
///
/// Only `DeviceKey` is gated; other plugins' messages pass as before.
final class BridgeGate: NSObject, WKScriptMessageHandler {
    static let handlerName = "bridge"

    private let next: WKScriptMessageHandler
    /// Whether a plugin id of a message would reach the gated plugin.
    private let guards: (String) -> Bool

    init(next: WKScriptMessageHandler, guards: @escaping (String) -> Bool) {
        self.next = next
        self.guards = guards
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        let fromApp = Self.isAppMainFrame(
            mainFrame: message.frameInfo.isMainFrame, scheme: origin.protocol, host: origin.host,
            port: origin.port)
        guard Self.passes(message.body, fromApp: fromApp, guards: guards) else { return }
        next.userContentController(controller, didReceive: message)
    }

    /// Whether Capacitor would hand a message naming `id` to the plugin of this JS name and class. A
    /// message may name a plugin by its class too: Capacitor then loads a fresh instance of that
    /// class under that name.
    nonisolated static func reaches(_ id: String, name: String, type: AnyClass) -> Bool {
        id == name || NSClassFromString(id) == type
    }

    nonisolated static func isAppMainFrame(mainFrame: Bool, scheme: String, host: String, port: Int) -> Bool {
        mainFrame && scheme == CallerPage.appScheme && host == CallerPage.appHost && port == 0
    }

    /// A message names its plugin as `pluginId` (a Capacitor call) or `service` (a Cordova one).
    nonisolated static func passes(_ body: Any, fromApp: Bool, guards: (String) -> Bool) -> Bool {
        if fromApp { return true }
        guard let message = body as? [String: Any] else { return true }
        return !["pluginId", "service"].contains { key in
            (message[key] as? String).map(guards) ?? false
        }
    }
}
