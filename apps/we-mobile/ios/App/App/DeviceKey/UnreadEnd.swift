import Foundation

/// When a link whose native side ended may be closed although no call has read its end. The end (the
/// last step, or why the link failed) waits inside the link for the next `linkNext`, so closing it at
/// once loses it. It is kept for a while, then closed for a page that never asks. The counterpart of
/// Android's `UnreadEnd`.
final class UnreadEnd: @unchecked Sendable {
    private let keep: TimeInterval
    private let now: () -> TimeInterval
    private let lock = NSLock()
    private var seenAt: TimeInterval?

    init(keep: TimeInterval = 5 * 60, now: @escaping () -> TimeInterval = { ProcessInfo.processInfo.systemUptime }) {
        self.keep = keep
        self.now = now
    }

    /// Whether the link may be closed, `ended` being what its native side says now.
    func due(_ ended: Bool) -> Bool {
        if !ended { return false }
        return lock.withLock {
            let first = seenAt ?? now()
            seenAt = first
            return now() - first >= keep
        }
    }
}
