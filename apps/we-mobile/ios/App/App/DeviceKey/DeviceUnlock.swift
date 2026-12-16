import LocalAuthentication
import Security
import UIKit

/// The phone's biometric for the master key: `LAContext.evaluateAccessControl` on the key's own
/// access control, so the context it returns unlocks that key without a second prompt. The prompt
/// half of Android's `BiometricMasterSealer`.
///
/// As in `ActionPrompt`, a phone without Touch ID shows the sentence in an alert first, because
/// Face ID's sheet does not.
final class DeviceUnlock: MasterUnlocking, @unchecked Sendable {
    private static let timeout: TimeInterval = 3 * 60
    private let host: PromptHost

    init(host: PromptHost) {
        self.host = host
    }

    var isEnrolled: Bool {
        var error: NSError?
        if LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) { return true }
        // Locked after failed attempts is still enrolled: the prompt says what is wrong.
        return error?.code == LAError.Code.biometryLockout.rawValue
    }

    var domainState: Data? {
        let context = LAContext()
        // `evaluatedPolicyDomainState` is filled in by this.
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        return context.evaluatedPolicyDomainState
    }

    func unlock(_ control: SecAccessControl, title: String) throws -> LAContext {
        let context = LAContext()
        var unavailable: NSError?
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &unavailable)
        context.localizedCancelTitle = "Cancel"
        context.localizedFallbackTitle = ""

        if context.biometryType != .touchID {
            switch host.ask(timeout: Self.timeout, ActionPrompt.alert(PromptText.Words(title: title, description: ""))) {
            case .answered(let yes): if !yes { throw MasterSealError.Cancelled }
            case .timedOut: throw MasterSealError.Cancelled
            case .notOnScreen: throw MasterSealError.Failed(reason: "the app is not on screen to ask")
            }
        }

        let done = DispatchSemaphore(value: 0)
        let result = Result()
        context.evaluateAccessControl(control, operation: .useKeyKeyExchange, localizedReason: title) { passed, error in
            result.passed = passed
            result.error = error
            done.signal()
        }
        if done.wait(timeout: .now() + Self.timeout) == .timedOut {
            context.invalidate()
            throw MasterSealError.Cancelled
        }
        if result.passed { return context }
        throw Self.refusal(result.error as NSError?)
    }

    static func refusal(_ error: NSError?) -> MasterSealError {
        switch error.flatMap({ LAError.Code(rawValue: $0.code) }) {
        case .userCancel, .systemCancel, .appCancel, .userFallback:
            return .Cancelled
        case .biometryNotEnrolled, .biometryNotAvailable, .passcodeNotSet:
            return .NoBiometrics
        default:
            return .Failed(
                reason: "the biometric prompt ended: \(error?.localizedDescription ?? "no detail") (\(error?.code ?? 0))")
        }
    }

    private final class Result: @unchecked Sendable {
        var passed = false
        var error: Error?
    }
}
