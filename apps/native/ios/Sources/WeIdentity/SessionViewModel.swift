import Foundation
import WeFfi

/// Owns the FFI session and the latest flat node list. `wake()` lands on
/// whatever thread produced it — everything mutating hops to MainActor.
@MainActor
final class SessionViewModel: ObservableObject {
    /// node id → row. Children address each other by id.
    @Published private(set) var nodesById: [String: FlatNode] = [:]
    /// Root rows — parent == nil — in list order.
    @Published private(set) var rootIds: [String] = []
    @Published var error: String?

    private var session: WeSession?

    /// Loads `coasys.bundle.json` from the app resource and mounts the
    /// boot screen. Call once, from a `.task`.
    func start() {
        guard session == nil else { return }
        do {
            guard let url = Bundle.main.url(forResource: "coasys.bundle", withExtension: "json"),
                  let json = try? String(contentsOf: url, encoding: .utf8)
            else {
                error = "coasys.bundle.json not in the app resources"
                return
            }
            let session = try WeSession.loadBootScreen(bundleJson: json, snapshotJson: nil)
            try session.setWaker(listener: WakeOnMain { [weak self] in try? self?.refresh() })
            self.session = session
            try refresh()
        } catch {
            self.error = "\(error)"
        }
    }

    /// `poll` then `resolve` when dirty — the loop the waker drives.
    func refresh() throws {
        guard let session else { return }
        if try session.poll().dirty {
            publish(try session.resolve())
        }
    }

    /// A widget event: the node id, the handler prop name, and the event
    /// JSON the schema's `$event` reads expect.
    func dispatch(_ nodeId: String, handler: String, event: [String: Any] = [:]) {
        guard let session,
              let data = try? JSONSerialization.data(withJSONObject: event),
              let json = String(data: data, encoding: .utf8)
        else { return }
        try? session.dispatch(node: nodeId, handler: handler, eventJson: json)
        try? refresh()
    }

    /// Secret keystrokes — straight to Rust. Never dispatch them, never
    /// put them in a prop.
    func setSecret(_ nodeId: String, _ value: String) {
        try? session?.setSecret(node: nodeId, value: value)
        try? refresh()
    }

    func setSecretConfirmation(_ nodeId: String, _ value: String) {
        try? session?.setSecretConfirmation(node: nodeId, value: value)
        try? refresh()
    }

    func secretFlags(_ nodeId: String) -> SecretFlags {
        (try? session?.secretFlags(node: nodeId)) ?? SecretFlags(entered: false, confirmed: false)
    }

    func takeSecret(_ nodeId: String) -> Bool {
        (try? session?.takeSecret(node: nodeId)) ?? false
    }

    private func publish(_ nodes: [FlatNode]) {
        nodesById = Dictionary(uniqueKeysWithValues: nodes.map { ($0.id, $0) })
        rootIds = nodes.filter { $0.parent == nil }.map(\.id)
    }
}

/// The callback interface — `wake()` arrives off-main, so hop before the
/// view model's state moves.
private final class WakeOnMain: WakeListener {
    let body: @MainActor () -> Void

    init(body: @escaping @MainActor () -> Void) { self.body = body }

    func wake() {
        Task { await body() }
    }
}
