import Foundation

/// The identity steps' screens and inputs (ad4m's `ad4m-phone-custody/src/steps.rs`) as the JSON the
/// phone's screens send and read: the same as Android's `IdentityStepsJson`. A screen is
/// `{screen: "<name>", …}`, an input is `{input: "<name>", …}`; the names are the Rust variants' in
/// kebab case, and an absent value is `null`.
///
/// The words cross here as plain strings, which Swift cannot wipe: the plugin holds no copy past the
/// call, and the page shows them with the screen covered (`ScreenCover`).
enum IdentityStepsJson {
    /// Why an input was refused, in the sentence to show.
    struct BadInput: Error, Equatable {
        let message: String
    }

    static func screenJson(_ screen: PhoneScreen) -> [String: Any] {
        switch screen {
        case .showWords(let words):
            return named("show-words", ["words": words])
        case .confirmWords(let positions, let error):
            return named("confirm-words", ["positions": positions.map { Int($0) }, "error": orNull(error)])
        case .nameDevice:
            return named("name-device", [:])
        case .enterWords(let purpose, let error, let position):
            return named("enter-words", [
                "purpose": purpose, "error": orNull(error), "position": orNull(position.map { Int($0) }),
            ])
        case .restoreDevices(let did, let devices, let note):
            return named("restore-devices", [
                "did": did, "devices": devices.map(deviceJson), "note": orNull(note),
            ])
        case .identityReady(let did, let keyId, let note):
            return named("identity-ready", ["did": did, "keyId": keyId, "note": orNull(note)])
        case .makeStopped(let did, let reason, let pending):
            return named("make-stopped", ["did": orNull(did), "reason": reason, "pending": pending])
        case .restored(let did, let name, let keyId, let revoked, let note):
            return named("restored", [
                "did": did, "name": name, "keyId": keyId, "revoked": revoked, "note": orNull(note),
            ])
        case .restoreNotLinked(let did, let revoked, let reason):
            return named("restore-not-linked", ["did": did, "revoked": revoked, "reason": reason])
        case .rotatedNotRevoked(let index, let keyIds, let names, let reason):
            // The phone holds the words for the flow: a retry asks for none.
            return named("rotated-not-revoked", [
                "index": Int(index), "keyIds": keyIds, "names": names.map { orNull($0) }, "reason": reason,
                "needsWords": false,
            ])
        case .masterReplaced(let index, let revoked, let note):
            return named("master-replaced", ["index": Int(index), "revoked": revoked, "note": orNull(note)])
        case .masterNotKept(let index, let revoked, let reason, let note):
            return named("master-not-kept", [
                "index": Int(index), "revoked": revoked, "reason": reason, "note": orNull(note),
            ])
        }
    }

    /// The input `json` names; `BadInput` when it names none, or leaves out what its input needs.
    /// Whether it answers the screen shown is the flow's to say (`WrongInput`).
    static func input(of json: [String: Any]?) throws -> PhoneInput {
        guard let json else { throw BadInput(message: "the step needs its input") }
        let kind = json["input"] as? String ?? ""
        switch kind {
        case "words-written": return .wordsWritten
        case "confirm-words":
            return .confirmWords(first: try required(json, "first"), second: try required(json, "second"))
        case "name-device": return .nameDevice(name: json["name"] as? String)
        case "twelve-words": return .twelveWords(words: try required(json, "words"))
        case "lock-out":
            let ids = json["keyIds"] as? [Any] ?? []
            let keyIds = try ids.map { id -> String in
                guard let id = id as? String else { throw BadInput(message: "keyIds are strings") }
                return id
            }
            return .lockOut(keyIds: keyIds, name: json["name"] as? String)
        case "try-again": return .tryAgain
        case "": throw BadInput(message: "the step needs its input")
        default: throw BadInput(message: "\"\(kind)\" is not an input of the identity steps")
        }
    }

    static func orNull<T>(_ value: T?) -> Any {
        if let value { return value }
        return NSNull()
    }

    private static func named(_ screen: String, _ fields: [String: Any]) -> [String: Any] {
        fields.merging(["screen": screen]) { _, name in name }
    }

    private static func deviceJson(_ device: RestoreDeviceView) -> [String: Any] {
        [
            "keyId": device.keyId, "name": orNull(device.name), "kind": orNull(device.kind),
            "lockOut": device.lockOut,
        ]
    }

    private static func required(_ json: [String: Any], _ key: String) throws -> String {
        guard let value = json[key] as? String else { throw BadInput(message: "the input needs \"\(key)\"") }
        return value
    }
}
