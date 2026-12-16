import Foundation

/// The plugin's requests to an identity store, over `URLSession`, so the platform's TLS and the app's
/// transport security apply. What the store answered, any status, goes back to the Rust side to
/// read; only a request that got no answer throws. The counterpart of Android's `StoreHttp`.
///
/// It holds to `ad4m-identity-client`'s `HttpClient` contract (the trait's docs in `store.rs`):
/// - HTTPS only, except http to the phone's own loopback in a debug build.
/// - No redirect is followed: a 3xx is no answer. The URL the Rust side built is the store's.
/// - The answer is read with a cap and the read fails past it; a declared length past the cap is
///   refused before a byte is read.
/// - A timeout on a silent connection (`URLSession` has no separate connect timeout) and a deadline
///   on the whole call.
/// - Nothing is logged or cached, no cookie is kept, and no error carries a header or a body.
enum StoreHttp {
    struct Answer {
        let status: Int
        let headers: [(String, String)]
        let body: Data
    }

    struct Failure: Error, CustomStringConvertible {
        let description: String
        init(_ description: String) { self.description = description }
    }

    /// Past the store's longest held answer (8 s for a `state`, the same for a request's wait).
    private static let silenceTimeout: TimeInterval = 20
    /// The whole call, connect to the last byte: a store that trickles must not hold a flow.
    static let deadline: TimeInterval = 60
    /// A claim's answers are small.
    private static let maxClaimBody = 64 * 1024
    /// One page of a log, the largest answer the store gives: `ad4m_ldk::identity::MAX_LOG_PAGE_BYTES`,
    /// (256 events + 1) × 64 KiB. The Rust side refuses a body past it, so the cap is not lower.
    static let maxBody = (256 + 1) * 64 * 1024

    private static let methods: Set<String> = ["GET", "POST", "PUT", "DELETE"]
    private static let loopback: Set<String> = ["127.0.0.1", "localhost", "[::1]", "::1"]

    private static var isDebug: Bool {
        #if DEBUG
        return true
        #else
        return false
        #endif
    }

    /// https anywhere; http only to the loopback, and only in a debug build.
    static func allowed(_ url: URL, debug: Bool = isDebug) -> Bool {
        switch url.scheme?.lowercased() {
        case "https": return true
        case "http": return debug && loopback.contains(url.host?.lowercased() ?? "")
        default: return false
        }
    }

    /// A claim's POST.
    static func post(_ url: String, json: String, deadline: TimeInterval = StoreHttp.deadline) throws -> Answer {
        try exchange("POST", url, headers: [("Content-Type", "application/json")], body: Data(json.utf8),
                     limit: maxClaimBody, deadline: deadline)
    }

    /// A claim's poll.
    static func get(_ url: String, deadline: TimeInterval = StoreHttp.deadline) throws -> Answer {
        try exchange("GET", url, headers: [], body: nil, limit: maxClaimBody, deadline: deadline)
    }

    /// One request and its answer. Blocks the calling thread, which must not be the main one.
    static func exchange(
        _ method: String,
        _ url: String,
        headers: [(String, String)],
        body: Data?,
        limit: Int,
        deadline: TimeInterval = StoreHttp.deadline
    ) throws -> Answer {
        guard let target = URL(string: url), allowed(target) else { throw Failure("not an https URL") }
        guard methods.contains(method) else { throw Failure("not a store method: \(method)") }
        var request = URLRequest(url: target, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: silenceTimeout)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        if let body, !body.isEmpty { request.httpBody = body }

        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForRequest = silenceTimeout
        configuration.timeoutIntervalForResource = deadline

        let collector = Collector(limit: limit)
        let session = URLSession(configuration: configuration, delegate: collector, delegateQueue: nil)
        // The session holds its delegate until it is invalidated.
        defer { session.invalidateAndCancel() }
        session.dataTask(with: request).resume()
        if collector.done.wait(timeout: .now() + deadline) == .timedOut {
            throw Failure("no whole answer within \(Int(deadline)) s")
        }
        return try collector.result()
    }

    /// Reads one answer under the cap and refuses to follow a redirect.
    private final class Collector: NSObject, URLSessionDataDelegate, @unchecked Sendable {
        let done = DispatchSemaphore(value: 0)
        private let limit: Int
        private let lock = NSLock()
        private var response: HTTPURLResponse?
        private var body = Data()
        private var failure: Failure?

        init(limit: Int) {
            self.limit = limit
        }

        func result() throws -> Answer {
            try lock.withLock {
                if let failure { throw failure }
                guard let response else { throw Failure("no answer") }
                if (300..<400).contains(response.statusCode) { throw redirected }
                let headers = response.allHeaderFields.map { (String(describing: $0.key), String(describing: $0.value)) }
                return Answer(status: response.statusCode, headers: headers, body: body)
            }
        }

        private var redirected: Failure { Failure("the store answered a redirect, which is not followed") }
        private var tooBig: Failure { Failure("the store's answer is over \(limit) bytes") }

        func urlSession(
            _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
        ) {
            lock.withLock { failure = redirected }
            completionHandler(nil)
        }

        func urlSession(
            _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
            completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
        ) {
            let allow: Bool = lock.withLock {
                self.response = response as? HTTPURLResponse
                if response.expectedContentLength > Int64(limit) {
                    failure = tooBig
                    return false
                }
                return true
            }
            completionHandler(allow ? .allow : .cancel)
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
            let over: Bool = lock.withLock {
                if body.count + data.count > limit {
                    failure = tooBig
                    return true
                }
                body.append(data)
                return false
            }
            if over { dataTask.cancel() }
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            lock.withLock {
                if let error, failure == nil {
                    failure = Failure("URLError \((error as NSError).code): \(error.localizedDescription)")
                }
            }
            done.signal()
        }
    }
}

/// A join's asks of the store: the claim's POST, and the polls of `waitJoined`. The counterpart of
/// the two methods of Android's `DeviceKeyPlugin`, with three differences, each a gap there:
/// - A claim whose POST got no answer is sent again by the wait, before it polls: a poll alone
///   never makes a claim the store has not heard (the same bytes again are a repeat to the store,
///   not a second claim).
/// - A wait is for the offer it began with: if that claim is cancelled or replaced, it ends as a
///   missing claim, and sends nothing for the new one.
/// - Each request and each backoff is held to what is left of the wait.
final class ClaimPoll: @unchecked Sendable {
    /// The claim is not pending, or not the one this wait began with.
    struct NoClaim: Error {}

    typealias Post = (_ url: String, _ json: String, _ deadline: TimeInterval) throws -> StoreHttp.Answer
    typealias Get = (_ url: String, _ deadline: TimeInterval) throws -> StoreHttp.Answer

    /// The store holds a `state` answer at most 8 seconds.
    static let stateWaitSeconds: TimeInterval = 8
    /// What a request may take beyond the time the store is asked to hold its answer.
    static let slack: TimeInterval = 5
    /// How long a failed request waits before the next.
    static let backoff: TimeInterval = 1

    private struct Unsent {
        let offerId: String
        let url: String
        let json: String
    }

    private let keys: DeviceKeys
    private let post: Post
    private let get: Get
    private let sleep: (TimeInterval) -> Void
    private let uptime: () -> TimeInterval
    private let lock = NSLock()
    private var unsent: Unsent?
    /// Counts the joins; a join's late failure writes the retry data only while it is still the latest.
    private var attempt = 0

    init(
        keys: DeviceKeys,
        post: @escaping Post = { try StoreHttp.post($0, json: $1, deadline: $2) },
        get: @escaping Get = { try StoreHttp.get($0, deadline: $1) },
        sleep: @escaping (TimeInterval) -> Void = { Thread.sleep(forTimeInterval: $0) },
        uptime: @escaping () -> TimeInterval = { ProcessInfo.processInfo.systemUptime }
    ) {
        self.keys = keys
        self.post = post
        self.get = get
        self.sleep = sleep
        self.uptime = uptime
    }

    /// Sends the claim just prepared. A POST the store did not take (no answer, or a non-2xx answer
    /// that leaves the claim waiting, such as 503) leaves the claim pending, and `wait` sends it again.
    func join(offerId: String, claimUrl: String, body: String) throws -> ClaimProgress {
        let mine: Int = lock.withLock {
            attempt += 1
            unsent = nil
            return attempt
        }
        // A later join owns the slot now: this one's failure is not its to record.
        let keep = {
            self.lock.withLock {
                if self.attempt == mine { self.unsent = Unsent(offerId: offerId, url: claimUrl, json: body) }
            }
        }
        let answer: StoreHttp.Answer
        do {
            answer = try post(claimUrl, body, StoreHttp.deadline)
        } catch is StoreHttp.Failure {
            keep()
            return .waiting(state: "unreachable")
        }
        let progress = try answered(offerId, answer)
        if Self.notTaken(answer, progress) { keep() }
        return progress
    }

    /// The store answered at once without taking the request: a non-2xx answer that leaves the
    /// claim waiting (a 5xx, a 429, an answer it could not read). A 2xx answer took the claim, and
    /// an ended claim needs no resend.
    private static func notTaken(_ answer: StoreHttp.Answer, _ progress: ClaimProgress) -> Bool {
        guard case .waiting = progress else { return false }
        return !(200..<300).contains(answer.status)
    }

    /// Clears the retry data when it is the claim `offerId`'s; another claim's is left.
    private func clearUnsent(of offerId: String) {
        lock.withLock { if unsent?.offerId == offerId { unsent = nil } }
    }

    /// Asks the store how the pending claim stands, for up to `seconds`. Returns when it is no longer
    /// waiting, or the time is up. Throws `NoClaim` when the claim is cancelled or replaced.
    func wait(seconds: Int) throws -> ClaimProgress {
        let deadline = uptime() + TimeInterval(seconds)
        guard let first = try keys.status().pending else { throw NoClaim() }
        let offerId = first.offerId
        var progress: ClaimProgress
        var waiting: Bool
        repeat {
            guard let pending = try keys.status().pending, pending.offerId == offerId else {
                clearUnsent(of: offerId)
                throw NoClaim()
            }
            let remaining = max(deadline - uptime(), 0)
            var refused = false
            do {
                if let again = lock.withLock({ unsent?.offerId == offerId ? unsent : nil }) {
                    let answer = try post(again.url, again.json, min(StoreHttp.deadline, remaining + Self.slack))
                    progress = try answered(offerId, answer)
                    refused = Self.notTaken(answer, progress)
                    if !refused { clearUnsent(of: offerId) }
                } else {
                    let hold = min(remaining, Self.stateWaitSeconds)
                    let answer = try get("\(pending.stateUrl)&wait=\(Int(hold))", hold + Self.slack)
                    progress = try answered(offerId, answer)
                    refused = Self.notTaken(answer, progress)
                }
            } catch is StoreHttp.Failure {
                refused = true
                progress = .waiting(state: "unreachable")
            }
            if case .waiting = progress { waiting = true } else { waiting = false }
            // A failed request, or a store that answers at once without taking it, is not asked
            // again at once; a long poll that simply timed out is.
            if waiting && refused { sleep(min(Self.backoff, max(deadline - uptime(), 0))) }
        } while waiting && uptime() < deadline
        // Cancelled or replaced while the last request was out: the claim this wait is for is gone.
        if case .waiting = progress {
            guard let pending = try keys.status().pending, pending.offerId == offerId else {
                clearUnsent(of: offerId)
                throw NoClaim()
            }
        }
        return progress
    }

    /// The store's answer to the claim of `offerId`; the crate refuses it when another claim has
    /// replaced that one.
    private func answered(_ offerId: String, _ answer: StoreHttp.Answer) throws -> ClaimProgress {
        try keys.claimAnswer(
            offerId: offerId, status: UInt16(clamping: answer.status),
            body: String(decoding: answer.body, as: UTF8.self))
    }
}

/// The identity store as the Rust side's HTTP. Blocking: the Rust side calls it on the thread that
/// called into Rust, which is never the main thread.
final class StoreTransportHttp: StoreTransport, Sendable {
    func send(request: StoreRequest) throws -> StoreReply {
        do {
            let answer = try StoreHttp.exchange(
                request.method,
                request.url,
                headers: request.headers.map { ($0.name, $0.value) },
                body: request.body,
                limit: StoreHttp.maxBody)
            return StoreReply(
                status: UInt16(clamping: answer.status),
                headers: answer.headers.map { Header(name: $0.0, value: $0.1) },
                body: answer.body)
        } catch {
            throw TransportError.Failed(reason: String(describing: error))
        }
    }
}
