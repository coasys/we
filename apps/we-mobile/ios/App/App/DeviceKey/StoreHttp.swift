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
    static func post(_ url: String, json: String) throws -> Answer {
        try exchange("POST", url, headers: [("Content-Type", "application/json")], body: Data(json.utf8),
                     limit: maxClaimBody)
    }

    /// A claim's poll.
    static func get(_ url: String) throws -> Answer {
        try exchange("GET", url, headers: [], body: nil, limit: maxClaimBody)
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
