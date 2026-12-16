import Capacitor
import WebKit

/// Tells `CallerDocument` about every document the web view loads, and hands every callback on to
/// Capacitor's own navigation delegate. The counterpart of Android's `CallerWebViewClient`.
///
/// Only real loads raise these callbacks: `history.pushState` and a change of fragment do not, so a
/// script cannot rename the document it runs in. The web view holds its delegate weakly, so the
/// view controller keeps this one.
final class CallerNavigation: NSObject, WKNavigationDelegate {
    private let original: NSObject & WKNavigationDelegate
    private let document: CallerDocument
    private let queue: () -> DispatchQueue?

    /// `queue` is the bridge's call queue: a call posted by the old document may still be on it when
    /// the new one commits, so the new one is admitted only once the queue has drained past that.
    init(
        forwardingTo original: NSObject & WKNavigationDelegate,
        document: CallerDocument,
        queue: @escaping () -> DispatchQueue?
    ) {
        self.original = original
        self.document = document
        self.queue = queue
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        document.started(webView.url?.absoluteString)
        original.webView?(webView, didStartProvisionalNavigation: navigation)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        original.webView?(webView, didCommit: navigation)
        if let generation = document.committed(webView.url?.absoluteString) {
            let drained = { [document] in document.drained(generation) }
            if let calls = queue() {
                calls.async(execute: drained)
            }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        original.webView?(webView, didFinish: navigation)
        document.finished(webView.url?.absoluteString)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        document.terminated()
        original.webViewWebContentProcessDidTerminate?(webView)
    }

    // Every other delegate method (the navigation policy, failures, challenges) is Capacitor's.
    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || original.responds(to: selector)
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        original.responds(to: selector) ? original : super.forwardingTarget(for: selector)
    }
}
