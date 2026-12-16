import UIKit
import WebKit
import XCTest

@testable import App

/// The two things standing between a page and the plugin, against a real web view: `BridgeGate`
/// drops what a frame or another origin posts, and `CallerNavigation` hears real loads only.
@MainActor
final class WebViewGateTests: XCTestCase {
    private var window: UIWindow?

    override func tearDown() async throws {
        window?.isHidden = true
        window = nil
    }

    // MARK: BridgeGate

    func testOnlyTheMainFrameOfTheAppsOriginIsTheApp() {
        XCTAssertTrue(
            BridgeGate.isAppMainFrame(mainFrame: true, scheme: "capacitor", host: "localhost", port: 0))
        XCTAssertFalse(
            BridgeGate.isAppMainFrame(mainFrame: false, scheme: "capacitor", host: "localhost", port: 0))
        for (scheme, host, port) in [
            ("https", "localhost", 0), ("capacitor", "evil.example", 0), ("capacitor", "localhost", 8443), ("", "", 0),
        ] {
            XCTAssertFalse(BridgeGate.isAppMainFrame(mainFrame: true, scheme: scheme, host: host, port: port))
        }
    }

    func testAPluginNamedByItsClassIsStillGated() {
        let guards = { (id: String) in BridgeGate.reaches(id, name: "DeviceKey", type: DeviceKeyPlugin.self) }
        // The class's Objective-C name, which Capacitor would load a plugin by.
        XCTAssertNotNil(NSClassFromString("DeviceKeyPlugin"))
        for id in ["DeviceKey", "DeviceKeyPlugin"] {
            XCTAssertFalse(BridgeGate.passes(["pluginId": id], fromApp: false, guards: guards), id)
            XCTAssertFalse(BridgeGate.passes(["type": "cordova", "service": id], fromApp: false, guards: guards), id)
            XCTAssertTrue(BridgeGate.passes(["pluginId": id], fromApp: true, guards: guards), id)
        }
        XCTAssertTrue(BridgeGate.passes(["pluginId": "SplashScreen"], fromApp: false, guards: guards))
    }

    func testAFrameOrAnotherOriginCannotReachDeviceKey() async throws {
        let post = { (id: String, who: String) in
            "window.webkit.messageHandlers.bridge.postMessage({pluginId:'\(id)',who:'\(who)'});"
        }
        let framed = { (who: String) in "<script>\(post("DeviceKey", who))\(post("Other", who))</script>" }
        let pages = Pages([
            "capacitor://localhost/": """
                <script>\(post("DeviceKey", "main"))</script>
                <iframe src="capacitor://localhost/frame"></iframe>
                <iframe src="capacitor://evil/frame"></iframe>
                """,
            "capacitor://localhost/frame": framed("frame"),
            "capacitor://evil/frame": framed("foreign"),
        ])
        let heard = Heard()
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(pages, forURLScheme: "capacitor")
        configuration.userContentController.add(
            BridgeGate(next: heard) { $0 == "DeviceKey" }, name: BridgeGate.handlerName)
        let webView = show(configuration)
        webView.load(URLRequest(url: try XCTUnwrap(URL(string: "capacitor://localhost/"))))

        // A frame's `Other` is posted after its `DeviceKey`, so once it is heard the latter was
        // already dropped.
        try await until { heard.messages.count >= 3 }
        XCTAssertEqual(Set(heard.messages), ["DeviceKey main", "Other frame", "Other foreign"])
    }

    // MARK: CallerNavigation

    func testAPushedPathIsNotALoadAndARealLoadIs() async throws {
        let identity = "capacitor://localhost/mobile/identity.html"
        let pages = Pages(["capacitor://localhost/": "<p>main</p>", identity: "<p>identity</p>"])
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(pages, forURLScheme: "capacitor")
        let webView = show(configuration)

        var loads = 0
        let document = CallerDocument { loads += 1 }
        let original = Original()
        let calls = DispatchQueue(label: "calls")
        let navigation = CallerNavigation(forwardingTo: original, document: document) { calls }
        webView.navigationDelegate = navigation

        webView.load(URLRequest(url: try XCTUnwrap(URL(string: "capacitor://localhost/"))))
        try await until { original.finished == 1 }
        XCTAssertNotNil(document.admit(identityOnly: false))

        _ = try await webView.evaluateJavaScript("history.pushState({}, '', '/mobile/identity.html'); 1")
        try await until { webView.url?.absoluteString == identity }
        XCTAssertNil(document.admit(identityOnly: true))
        XCTAssertEqual(loads, 1)

        webView.load(URLRequest(url: try XCTUnwrap(URL(string: identity))))
        try await until { original.finished == 2 && document.admit(identityOnly: true) != nil }
        XCTAssertEqual(loads, 2)
        withExtendedLifetime(navigation) {}
    }

    // MARK: The app

    // MARK: CallerDelivery

    func testAnAnswerReachesTheMarkedDocumentAndNotTheOneThatReplacedIt() async throws {
        let pages = Pages(["capacitor://localhost/": "<p>main</p>"])
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(pages, forURLScheme: "capacitor")
        let webView = show(configuration)
        let original = Original()
        webView.navigationDelegate = original
        let mark = String(repeating: "5e", count: 16)
        let script = try XCTUnwrap(CallerDelivery.script(mark: mark, message: "'words'"))
        let listen = "window.heard = []; window.Capacitor = { fromNative: (m) => window.heard.push(m) };"
        let url = try XCTUnwrap(URL(string: "capacitor://localhost/"))

        webView.load(URLRequest(url: url))
        try await until { original.finished == 1 }
        _ = try await webView.evaluateJavaScript(listen + "window.__weDeviceKeyDocument = '\(mark)'; 1")
        let givenFirst = try await webView.evaluateJavaScript(script)
        XCTAssertEqual(givenFirst as? Bool, true)
        let first = try await webView.evaluateJavaScript("window.heard.length")
        XCTAssertEqual(first as? Int, 1)

        webView.load(URLRequest(url: url))
        try await until { original.finished == 2 }
        _ = try await webView.evaluateJavaScript(listen + "1")
        // Not given, and the script says so: the plugin then releases what the answer named.
        let givenSecond = try await webView.evaluateJavaScript(script)
        XCTAssertEqual(givenSecond as? Bool, false)
        let second = try await webView.evaluateJavaScript("window.heard.length")
        XCTAssertEqual(second as? Int, 0)
    }

    func testTheRunningAppGatesItsWebView() async throws {
        func controller() -> AppViewController? {
            UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .flatMap(\.windows)
                .compactMap { $0.rootViewController as? AppViewController }
                .first
        }
        try await until { controller()?.webView?.navigationDelegate is CallerNavigation }
        let plugin = controller()?.bridge?.plugin(withName: "DeviceKey")
        XCTAssertEqual((plugin as? DeviceKeyPlugin)?.isGated, true)
    }

    // MARK: Support

    private func show(_ configuration: WKWebViewConfiguration) -> WKWebView {
        let webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 480), configuration: configuration)
        let window = UIWindow(frame: webView.frame)
        window.addSubview(webView)
        window.isHidden = false
        self.window = window
        return webView
    }

    private struct TimedOut: Error {}

    private func until(_ condition: () -> Bool) async throws {
        for _ in 0..<1000 {
            if condition() { return }
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        throw TimedOut()
    }
}

/// Serves the given pages under the app's scheme.
private final class Pages: NSObject, WKURLSchemeHandler {
    private let pages: [String: String]

    init(_ pages: [String: String]) {
        self.pages = pages
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let page = pages[url.absoluteString] else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let body = Data("<!doctype html><meta charset=utf-8>\(page)".utf8)
        task.didReceive(
            URLResponse(url: url, mimeType: "text/html", expectedContentLength: body.count, textEncodingName: "utf-8"))
        task.didReceive(body)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// What got past the gate.
private final class Heard: NSObject, WKScriptMessageHandler {
    private(set) var messages: [String] = []

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let id = body["pluginId"] as? String,
              let who = body["who"] as? String
        else { return }
        messages.append("\(id) \(who)")
    }
}

/// Stands where Capacitor's navigation delegate does, to see the callbacks handed on.
private final class Original: NSObject, WKNavigationDelegate {
    private(set) var finished = 0

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        finished += 1
    }
}
