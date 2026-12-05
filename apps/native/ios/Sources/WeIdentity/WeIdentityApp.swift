import SwiftUI

/// The app entry point — one session, one view model, one recursive
/// renderer over the flat node list.
@main
struct WeIdentityApp: App {
    @StateObject private var session = SessionViewModel()

    var body: some Scene {
        WindowGroup {
            IdentityRootView()
                .environmentObject(session)
        }
    }
}

/// Every mounted root — the boot screen mounts one node; the shell splits
/// it into the views the flat list describes.
struct IdentityRootView: View {
    @EnvironmentObject var session: SessionViewModel

    var body: some View {
        Group {
            if let error = session.error {
                Text(error).foregroundStyle(.red).padding()
            } else {
                ForEach(session.rootIds, id: \.self) { NodeView(id: $0) }
            }
        }
        .task { session.start() }
    }
}
