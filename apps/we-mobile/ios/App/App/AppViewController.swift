import Capacitor
import UIKit

/// Capacitor's view controller with `DeviceKey` registered, and the two things the plugin needs of
/// the web view before it answers anyone: `BridgeGate` in front of the bridge, and
/// `CallerNavigation` watching what the web view loads. The counterpart of Android's `MainActivity`.
@objc(AppViewController)
class AppViewController: CAPBridgeViewController {
    private var navigation: CallerNavigation?

    override open func capacitorDidLoad() {
        guard let bridge = bridge as? CapacitorBridge, let webView else { return }
        let plugin = DeviceKeyPlugin()
        bridge.registerPluginInstance(plugin)

        let handler = bridge.webViewDelegationHandler
        let content = handler.contentController
        let name = plugin.jsName
        let gate = BridgeGate(next: handler) { id in
            BridgeGate.reaches(id, name: name, type: DeviceKeyPlugin.self)
        }
        content.removeScriptMessageHandler(forName: BridgeGate.handlerName)
        content.add(gate, name: BridgeGate.handlerName)

        let watch = CallerNavigation(forwardingTo: handler, document: plugin.document) { [weak bridge] in
            bridge?.dispatchQueue
        }
        webView.navigationDelegate = watch
        navigation = watch
        plugin.isGated = true
    }
}
