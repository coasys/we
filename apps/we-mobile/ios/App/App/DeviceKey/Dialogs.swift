import UIKit

/// The two questions the plugin asks in dialogs of its own, with Android's words. Both block the
/// calling (worker) thread until the person answers.
struct Dialogs {
    let host: PromptHost

    /// The one question asked before a master key is kept below secure hardware; anything but "Keep
    /// anyway" is a no.
    func agreeToWeakProtection() -> Bool {
        let outcome: PromptHost.Outcome<Bool> = host.ask { answer in
            let alert = UIAlertController(
                title: "Keep master key without a secure chip?",
                message: "This phone doesn't keep keys in a secure chip. Anyone who can read this app's files "
                    + "could use your master key without your fingerprint.\n\n"
                    + "Keep it here only on a phone you use for testing.",
                preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Don't keep", style: .cancel) { _ in answer(false) })
            alert.addAction(UIAlertAction(title: "Keep anyway", style: .destructive) { _ in answer(true) })
            return alert
        }
        if case .answered(let agreed) = outcome { return agreed }
        return false
    }

    /// Asks for the code the other device shows; nil when closed without one. What is typed is
    /// compared by `MatchCode`, not by the page.
    func askForMatchCode(device: String?) throws -> String? {
        let named = device.map { PromptText.plain($0) } ?? ""
        let who = named.isEmpty ? "the other device" : named
        let outcome: PromptHost.Outcome<String?> = host.ask { answer in
            let alert = UIAlertController(
                title: "Type the code from \(who)",
                message: "Type the code it shows. They must be the same.",
                preferredStyle: .alert)
            alert.addTextField { field in
                field.placeholder = "Code"
                field.autocapitalizationType = .allCharacters
                field.autocorrectionType = .no
                field.spellCheckingType = .no
            }
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in answer(nil) })
            alert.addAction(UIAlertAction(title: "Check", style: .default) { [weak alert] _ in
                answer(alert?.textFields?.first?.text ?? "")
            })
            return alert
        }
        switch outcome {
        case .answered(let typed): return typed
        case .notOnScreen: throw PromptUnavailable(message: "The app isn't on screen to ask.")
        case .timedOut: return nil
        }
    }
}
