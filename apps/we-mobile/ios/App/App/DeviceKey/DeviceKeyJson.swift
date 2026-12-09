import Foundation

/// The Rust views as the JSON `apps/we-web/src/platform/deviceKey.ts` reads: the same field names
/// and the same `null`s as Android's plugin.
enum DeviceKeyJson {
    private static func orNull<T>(_ value: T?) -> Any { IdentityStepsJson.orNull(value) }

    static func publicKeys(_ keys: DevicePublic) -> [String: Any] {
        ["sign": keys.sign, "enc": keys.enc, "didKey": keys.didKey]
    }

    /// `status()` without its `protection`, which is the sealer's to say.
    static func status(_ status: KeyStatus) -> [String: Any] {
        [
            "keys": orNull(status.keys.map(publicKeys)),
            "identity": orNull(status.identity.map { member -> [String: Any] in
                ["scid": member.scid, "did": member.did, "seq": orNull(member.seq)]
            }),
            "pending": orNull(status.pending.map { pending -> [String: Any] in
                [
                    "did": pending.did, "offerId": pending.offerId, "store": pending.store,
                    "matchCode": pending.matchCode,
                ]
            }),
        ]
    }

    static func progress(_ progress: ClaimProgress) -> [String: Any] {
        switch progress {
        case .waiting(let state):
            return ["state": "waiting", "detail": state]
        case .joined(let member):
            return ["state": "joined", "did": member.did, "scid": member.scid, "seq": orNull(member.seq)]
        case .ended(let reason):
            return ["state": "ended", "reason": reason]
        }
    }

    static func identity(_ view: IdentityView) -> [String: Any] {
        [
            "did": view.did, "keyId": orNull(view.keyId), "fingerprint": view.fingerprint,
            "revoked": orNull(view.revoked), "masterIndex": orNull(view.masterIndex),
            "protection": view.protection, "store": view.store, "head": orNull(view.head),
        ]
    }

    static func taken(_ view: MasterTaken) -> [String: Any] {
        ["did": view.did, "index": view.index, "note": orNull(view.note)]
    }

    static func asked(_ view: AskedView) -> [String: Any] {
        [
            "requestId": view.requestId, "keyId": view.keyId, "fingerprint": view.fingerprint,
            "code": view.code,
        ]
    }

    static func request(_ view: RequestView) -> [String: Any] {
        [
            "id": view.id, "kind": view.kind, "by": view.by, "device": view.device,
            "fingerprint": view.fingerprint, "code": view.code, "targets": view.targets,
            "targetKeys": view.targetKeys, "rotate": view.rotate, "expires": view.expires,
            "problem": orNull(view.problem),
        ]
    }

    static func answer(_ view: AnswerView) -> [String: Any] {
        ["kind": view.kind, "device": view.device, "note": orNull(view.note)]
    }

    static func device(_ view: DeviceView) -> [String: Any] {
        [
            "keyId": view.keyId, "fingerprint": view.fingerprint, "name": view.name,
            "kind": orNull(view.kind), "addedSeq": view.addedSeq, "revokedSeq": orNull(view.revokedSeq),
            "thisDevice": view.thisDevice, "holdsMaster": view.holdsMaster,
            "masterIndex": orNull(view.masterIndex), "mayKeepMaster": view.mayKeepMaster, "bot": view.bot,
        ]
    }

    static func step(_ step: LinkStep) -> [String: Any] {
        switch step {
        case .ticketSent(let expires):
            return ["step": "ticket-sent", "expires": expires]
        case .claimed(let code, let hint, let canKeepMaster):
            return ["step": "claimed", "code": code, "hint": orNull(hint), "canKeepMaster": canKeepMaster]
        case .linked(let keyId, let seq, let masterSent, let note):
            return ["step": "linked", "keyId": keyId, "seq": seq, "masterSent": masterSent, "note": orNull(note)]
        }
    }

    /// The code and sentence a refusal from Rust rejects with: the variant's name, as Android's.
    static func refusal(_ error: PhoneKeyError) -> (code: String, message: String) {
        switch error {
        case .NoKeys(let message): return ("NoKeys", message)
        case .KeysExist(let message): return ("KeysExist", message)
        case .NoIdentity(let message): return ("NoIdentity", message)
        case .AlreadyJoined(let message): return ("AlreadyJoined", message)
        case .NoClaim(let message): return ("NoClaim", message)
        case .Sealer(let message): return ("Sealer", message)
        case .Mismatch(let message): return ("Mismatch", message)
        case .Damaged(let message): return ("Damaged", message)
        case .Invalid(let message): return ("Invalid", message)
        case .Io(let message): return ("Io", message)
        case .Unavailable(let message): return ("Unavailable", message)
        case .Refused(let message): return ("Refused", message)
        case .Cancelled(let message): return ("Cancelled", message)
        case .NoBiometrics(let message): return ("NoBiometrics", message)
        case .KeyInvalidated(let message): return ("KeyInvalidated", message)
        case .WeakProtection(let message): return ("WeakProtection", message)
        case .NoMasterKey(let message): return ("NoMasterKey", message)
        case .NotAKeeper(let message): return ("NotAKeeper", message)
        case .NeedsWords(let message): return ("NeedsWords", message)
        case .Ended(let message): return ("Ended", message)
        case .WrongInput(let message): return ("WrongInput", message)
        }
    }
}
