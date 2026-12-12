import UIKit

/// `setSecure`: keeps the words off the app switcher's snapshot, screen recordings and mirroring, by
/// covering the window while the app is not active or the screen is captured. The counterpart of
/// Android's `FLAG_SECURE`, with one difference iOS gives no way around: a screenshot the person
/// takes still shows the screen. Main thread only.
final class ScreenCover: NSObject {
    private weak var window: UIWindow?
    private var cover: UILabel?
    private var secure = false
    private var inactive = false

    override init() {
        super.init()
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(resigned), name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(activated), name: UIApplication.didBecomeActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(update), name: UIScreen.capturedDidChangeNotification, object: nil)
    }

    func setSecure(_ on: Bool, window: UIWindow) {
        self.window = window
        secure = on
        update()
    }

    /// The document that asked for the cover is off the screen.
    func lift() {
        secure = false
        update()
    }

    @objc private func resigned() {
        inactive = true
        update()
    }

    @objc private func activated() {
        inactive = false
        update()
    }

    @objc private func update() {
        guard let window, secure, inactive || window.screen.isCaptured else {
            cover?.removeFromSuperview()
            cover = nil
            return
        }
        // Recording may start or stop while the cover is up: its words follow.
        let text = window.screen.isCaptured ? "Stop screen recording or mirroring to see this." : nil
        if let cover {
            cover.text = text
            return
        }
        let view = UILabel(frame: window.bounds)
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.backgroundColor = .black
        view.textColor = .white
        view.textAlignment = .center
        view.numberOfLines = 0
        view.text = text
        window.addSubview(view)
        cover = view
    }
}
