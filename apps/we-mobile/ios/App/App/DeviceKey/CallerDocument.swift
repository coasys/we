import Foundation

/// Which DOCUMENT is loaded in the WebView, as opposed to which address its history shows. The
/// counterpart of Android's `CallerDocument`, with the same rules.
///
/// `WKWebView.url` is the address of the current history entry, and a script on any page of the
/// app's origin can change that with `history.pushState` or `replaceState` without loading
/// anything. So a gate that reads it when a call arrives admits a main-page script that has pushed
/// the identity page's path. This class reads no WebView at all: it is fed by the real navigation
/// callbacks (`didStartProvisionalNavigation`, `didCommit` and `didFinish`, in
/// `CallerNavigation`), which WebKit raises for a navigation that creates a new document and not for
/// pushState, replaceState or a fragment change.
///
/// A load has three steps, and the document is *loading* until the last two have both come for the
/// address the first named. `started`: the navigation began. `committed`: the new document replaced
/// the old one. `finished`: the load ended. While loading, the old document may still be running and
/// posting calls (a page that sets `location` keeps running until it unloads), so a call for the
/// identity page is refused. Only a load that started, committed and finished, all for one address,
/// admits the identity page, and only once the plugin's call queue has drained past the commit
/// (`drained`): every call the old document posted was queued before the commit callback ran, so a
/// barrier posted to the same queue at the commit comes after all of them, and they are refused.
/// Every start bumps a generation; a call is admitted against the document loaded now and carries
/// the `Ticket` it was admitted under, and the plugin asks `holds` after each wait it controls (a
/// prompt, the camera, a link step), which a start in between, even a reload of the same page,
/// voids. A native operation already running is not stopped by it; only its result is refused. A
/// back or forward to another document is a start like any other.
///
/// What a document left open in the app (an identity flow, with the words it holds) goes with it:
/// every start calls `replaced`, so nothing waits for a call of the old page to be refused. What
/// protects the old page's screen stays until that page is really off it: `gone` is called when a
/// new document commits and when the web content process ends.
final class CallerDocument: @unchecked Sendable {
    /// The document a call was admitted against.
    struct Ticket: Equatable {
        fileprivate let generation: Int
    }

    private let lock = NSLock()
    private var replaced: () -> Void
    private var gone: () -> Void = {}
    private var generation = 0
    private var document: String?
    private var isCommitted = false
    private var isFinished = false
    /// The last generation whose commit the plugin's call queue has drained past.
    private var drainedGeneration = -1

    init(replaced: @escaping () -> Void = {}) {
        self.replaced = replaced
    }

    /// What every new document does, set once by an owner that did not exist at `init`.
    func onReplaced(_ action: @escaping () -> Void) {
        lock.withLock { replaced = action }
    }

    /// What the old document's leaving the screen does.
    func onGone(_ action: @escaping () -> Void) {
        lock.withLock { gone = action }
    }

    /// The web content process ended: no document is loaded, and the old one is off the screen.
    func terminated() {
        started(nil)
        lock.withLock { gone }()
    }

    /// A real document load began; `url` is the address the navigation is for.
    func started(_ url: String?) {
        let action: () -> Void = lock.withLock {
            generation += 1
            document = url
            isCommitted = false
            isFinished = false
            return replaced
        }
        // Outside the lock: it cancels flows, whose threads may be asking `holds`.
        action()
    }

    /// The new document committed, with the WebView at `url`: the old one is gone, whatever the
    /// address. The new one counts only if it is the document `started` named; a commit for
    /// anything else leaves the document loading. Returns the generation that committed, for the
    /// barrier the caller posts to the plugin's call queue, which calls `drained` with it; nil when
    /// the commit did not count.
    func committed(_ url: String?) -> Int? {
        lock.withLock { gone }()
        return lock.withLock {
            guard let url, url == document else { return nil }
            isCommitted = true
            return generation
        }
    }

    /// The plugin's call queue ran the barrier posted at `generation`'s commit: no call queued
    /// before it is left.
    func drained(_ generation: Int) {
        lock.withLock { drainedGeneration = max(drainedGeneration, generation) }
    }

    /// The load that began last finished, at `url`. It counts only if it is the document `started`
    /// named: a finish that arrives for anything else leaves the document loading, so it admits
    /// nothing.
    func finished(_ url: String?) {
        lock.withLock {
            if let url, url == document { isFinished = true }
        }
    }

    /// A ticket if the loaded document may make a call that needs the identity page (or any page of
    /// the app); else nil. The identity page is admitted only once its load has committed and
    /// finished, and the call queue has drained past the commit; any page of the app is admitted
    /// while loading too, because WE signs in while it boots, and every such page is already the
    /// app's own origin.
    func admit(identityOnly: Bool) -> Ticket? {
        lock.withLock {
            let loaded = isCommitted && isFinished && drainedGeneration == generation
            let allowed = identityOnly ? loaded && CallerPage.isIdentityPage(document) : CallerPage.isApp(document)
            return allowed ? Ticket(generation: generation) : nil
        }
    }

    /// True while the document the ticket was issued for is still the one loaded.
    func holds(_ ticket: Ticket) -> Bool {
        lock.withLock { ticket.generation == generation && document != nil }
    }

    /// Whether `answer` still reaches the document that asked for it (`holds`). When it does not,
    /// `release` lets go of what the answer names: no page can name it again.
    func holdsOrReleases<T>(_ ticket: Ticket, _ answer: T, release: (T) -> Void) -> Bool {
        let held = holds(ticket)
        if !held { release(answer) }
        return held
    }
}

/// How a result reaches the document that asked for it, and no other. Capacitor answers a call by
/// evaluating script in whatever document the web view holds by then, so a check made natively is
/// always made before the delivery. The check here is part of the delivery: each document names
/// itself with a random mark it keeps on its `window` and sends with every call (`deviceKey.ts`),
/// and the answer's script hands it over only where that mark is. The counterpart of Android's
/// `CallerDelivery`.
enum CallerDelivery {
    /// The `window` property: `DOCUMENT_MARK` in `apps/we-web/src/platform/deviceKey.ts`.
    static let property = "__weDeviceKeyDocument"

    /// 128 bits in lower-case hex, the one shape that goes into the script.
    static func isMark(_ mark: String) -> Bool {
        mark.utf8.count == 32 && mark.utf8.allSatisfy {
            (UInt8(ascii: "0")...UInt8(ascii: "9")).contains($0) || (UInt8(ascii: "a")...UInt8(ascii: "f")).contains($0)
        }
    }

    /// The script that gives `message`, a JSON object as Capacitor's `fromNative` reads it, to the
    /// document marked `mark`; nil when `mark` is not a mark. The script evaluates to `true` when it
    /// gave the message and `false` when the document is not the marked one, so the caller can
    /// release what the answer named: no page will be told of it.
    static func script(mark: String, message: String) -> String? {
        guard isMark(mark) else { return nil }
        return "(function () { if (window.\(property) === \"\(mark)\") "
            + "{ window.Capacitor.fromNative(\(message)); return true; } return false; })();"
    }
}
