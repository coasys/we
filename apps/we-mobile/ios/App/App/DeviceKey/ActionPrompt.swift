import LocalAuthentication
import UIKit

/// The app could not ask the person; the call rejects `NoBiometrics` with this sentence.
struct PromptUnavailable: Error {
    let message: String
}

/// The person's yes to one action, in a prompt that says what it is. The counterpart of Android's
/// `ActionPrompt`.
///
/// Touch ID shows the prompt's words in its own sheet, and the finger on the sensor is the yes.
/// Face ID's sheet shows neither a title nor the words, and matches the moment it appears, so on a
/// phone without Touch ID the words are shown first in an alert the person has to accept: the
/// counterpart of Android's `setConfirmationRequired`.
final class ActionPrompt: @unchecked Sendable {
    private static let timeout: TimeInterval = 2 * 60
    private let host: PromptHost

    init(host: PromptHost) {
        self.host = host
    }

    /// True when the person confirmed, false when they cancelled or the prompt timed out. With
    /// `strongBiometricOnly` the passcode is not accepted, which is what sending the master key asks
    /// for. Blocks the calling thread, which must not be the main one.
    func confirm(_ words: PromptText.Words, strongBiometricOnly: Bool = false) throws -> Bool {
        let context = LAContext()
        let policy: LAPolicy = strongBiometricOnly ? .deviceOwnerAuthenticationWithBiometrics : .deviceOwnerAuthentication
        var unavailable: NSError?
        guard context.canEvaluatePolicy(policy, error: &unavailable) else {
            if unavailable?.code == LAError.Code.biometryLockout.rawValue {
                throw PromptUnavailable(message: "Biometrics are locked. Lock the phone, unlock it with your passcode, then try again.")
            }
            throw PromptUnavailable(message: strongBiometricOnly
                ? "Set up fingerprint or face unlock to do this."
                : "Set up a screen lock or fingerprint to do this.")
        }
        context.localizedCancelTitle = "Cancel"
        if strongBiometricOnly { context.localizedFallbackTitle = "" }

        if context.biometryType != .touchID {
            switch host.ask(timeout: Self.timeout, Self.alert(words)) {
            case .answered(let yes): if !yes { return false }
            case .timedOut: return false
            case .notOnScreen: throw PromptUnavailable(message: "The app isn't on screen to ask.")
            }
        }

        let done = DispatchSemaphore(value: 0)
        let result = Result()
        context.evaluatePolicy(policy, localizedReason: "\(words.title). \(words.description)") { passed, error in
            result.passed = passed
            result.error = error
            done.signal()
        }
        if done.wait(timeout: .now() + Self.timeout) == .timedOut {
            context.invalidate()
            return false
        }
        if result.passed { return true }
        let error = result.error as NSError?
        switch error.flatMap({ LAError.Code(rawValue: $0.code) }) {
        case .userCancel, .systemCancel, .appCancel, .userFallback:
            return false
        default:
            throw PromptUnavailable(
                message: "The prompt ended: \(error?.localizedDescription ?? "no detail") (\(error?.code ?? 0))")
        }
    }

    /// The words, with Continue and Cancel.
    static func alert(_ words: PromptText.Words) -> (@escaping (Bool) -> Void) -> UIViewController {
        { answer in
            let alert = UIAlertController(title: words.title, message: words.description, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in answer(false) })
            alert.addAction(UIAlertAction(title: "Continue", style: .default) { _ in answer(true) })
            return alert
        }
    }

    /// Written by the reply before `done` is signalled, read after it.
    private final class Result: @unchecked Sendable {
        var passed = false
        var error: Error?
    }
}
