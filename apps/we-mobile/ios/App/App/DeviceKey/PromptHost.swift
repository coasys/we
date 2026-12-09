import UIKit

/// Shows a dialog over the app from a worker thread and waits for its answer.
final class PromptHost: @unchecked Sendable {
    enum Outcome<T> {
        case answered(T)
        case notOnScreen
        case timedOut
    }

    /// The app's view controller, read on the main thread.
    private let root: () -> UIViewController?

    init(root: @escaping () -> UIViewController?) {
        self.root = root
    }

    /// The view controller to present over, and only while the app is the one on screen. Main thread.
    func top() -> UIViewController? {
        guard UIApplication.shared.applicationState == .active, var top = root(), top.view.window != nil else {
            return nil
        }
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }

    /// Presents what `make` builds and blocks until it calls `answer`, or for `timeout`. Never to be
    /// called on the main thread.
    func ask<T>(
        timeout: TimeInterval? = nil,
        _ make: @escaping (_ answer: @escaping (T) -> Void) -> UIViewController
    ) -> Outcome<T> {
        dispatchPrecondition(condition: .notOnQueue(.main))
        let done = DispatchSemaphore(value: 0)
        let box = Box<T>()
        DispatchQueue.main.async {
            guard let host = self.top() else {
                box.outcome = .notOnScreen
                done.signal()
                return
            }
            let controller = make { value in
                box.outcome = .answered(value)
                done.signal()
            }
            box.shown = controller
            host.present(controller, animated: true)
            if controller.presentingViewController == nil {
                box.outcome = .notOnScreen
                done.signal()
            }
        }
        let deadline: DispatchTime = timeout.map { .now() + $0 } ?? .distantFuture
        if done.wait(timeout: deadline) == .timedOut {
            DispatchQueue.main.async { box.shown?.dismiss(animated: true) }
            return .timedOut
        }
        return box.outcome
    }

    /// Written on the main thread before `done` is signalled, read after it.
    private final class Box<T>: @unchecked Sendable {
        var outcome: Outcome<T> = .notOnScreen
        weak var shown: UIViewController?
    }
}
