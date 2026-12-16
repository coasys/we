import Capacitor
import UIKit

/// `DeviceKey` on iOS: the phone's device key, enc key and (when it holds one) master key, to WE's
/// web build. The keys are made and kept by ad4m's `ad4m-phone-custody` (Rust, through uniffi): the
/// device seeds sealed by `AesGcmSealer`, a master seed by the biometric-gated
/// `BiometricMasterSealer`. Only public keys, the identity's DID, signed statements, match codes and
/// progress come back; nothing here takes or returns a secret.
///
/// The methods, arguments, results and error codes are those of Android's `DeviceKeyPlugin`, listed
/// in its documentation and in `apps/we-mobile/README.md`; the TypeScript side is
/// `apps/we-web/src/platform/deviceKey.ts`.
///
/// Who may call: only the main frame of the app's own page (`BridgeGate`, and refused everywhere
/// until it is installed), and `CallerDocument` tracks which document real navigations brought in
/// (`CallerNavigation`). Everything that links, sends the master key, renames, revokes or answers is
/// the identity page's alone; reads of public state and the sign-in are open to the app's other
/// pages, and the sign-in is confirmed by the person each time. The document is checked when the
/// worker starts, after each prompt, dialog or camera wait, before a link starts and before each
/// `linkNext` poll, and when the result is delivered, which only the document that made the call can
/// receive (`CallerDelivery`). A native operation already running is not cancelled by a
/// navigation: only its result is refused.
///
/// Every call runs off the main thread, on a queue of the plugin's own: a link's `linkNext` waits
/// minutes for the other device, and must not hold up a key login behind it.
@objc(DeviceKeyPlugin)
final class DeviceKeyPlugin: CAPPlugin, CAPBridgedPlugin, @unchecked Sendable {
    let identifier = "DeviceKeyPlugin"
    let jsName = "DeviceKey"
    let pluginMethods: [CAPPluginMethod] = [
        "pageReady", "status", "create", "join", "waitJoined", "cancelJoin", "signSession", "identityStatus",
        "takeMaster", "askForMaster", "masterWaiting", "requests", "answer", "devices", "rename",
        "revoke", "scanDevice", "linkNext", "linkConfirm", "linkCancel", "startMake", "startRestore",
        "startRotate", "identityStep", "identityCancel", "pendingIdentity", "finishPending",
        "retryMasterPushes", "setSecure", "scanCode",
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    /// What the code of a device to add starts with.
    private static let deviceCodePrefix = "coasys:device:1:"

    /// Which document is loaded, from real loads only. A new one ends the flows of the old.
    let document = CallerDocument()
    /// Set once `BridgeGate` holds the bridge's message handler. Until then every call is refused.
    var isGated = false

    private let pool = DispatchQueue(label: "device-key", attributes: .concurrent)
    /// Guards `opened`, `openedIdentity`, `openedClaims`, `links`, `inUse` and `flows`. Never held across a wait.
    private let lock = NSRecursiveLock()
    private var opened: DeviceKeys?
    private var openedIdentity: PhoneIdentity?
    private var openedClaims: ClaimPoll?
    private var links: [String: Held] = [:]
    /// Link ids a call is inside a method on: `sweepLinks` must not drop one under the call.
    private var inUse: [String: Int] = [:]
    /// The identity flows the page is in, by the id `startFlow` gave it.
    private var flows: [String: IdentitySteps] = [:]

    private let sealer = AesGcmSealer()
    private lazy var promptHost = PromptHost { [weak self] in self?.bridge?.viewController }
    private lazy var prompt = ActionPrompt(host: promptHost)
    private lazy var dialogs = Dialogs(host: promptHost)
    private lazy var master = BiometricMasterSealer(unlocking: DeviceUnlock(host: promptHost))
    private lazy var cover = ScreenCover()

    /// Runs on the main thread when the plugin is registered, before any call: the lazy parts are
    /// made here, so no two calls make them at once.
    override func load() {
        _ = prompt
        _ = dialogs
        _ = master
        _ = cover
        document.onReplaced { [weak self] in self?.endFlows() }
        // On the main thread, as both navigation callbacks that raise it are. A page that asked
        // for the cover and went cannot ask for it to be lifted: its ticket no longer holds.
        document.onGone { [weak self] in self?.cover.lift() }
    }

    deinit {
        links.values.forEach { $0.link.cancel() }
        flows.values.forEach { $0.cancel() }
    }

    // MARK: - The device key and key login

    /// Whether the identity page would be admitted now. Its script runs before its load has finished
    /// and the call queue has drained, so it asks this before its first call. Asking admits nothing:
    /// every call is still checked.
    @objc func pageReady(_ call: CAPPluginCall) {
        run(call, .app) { _ in ["ready": self.document.admit(identityOnly: true) != nil] }
    }

    @objc func status(_ call: CAPPluginCall) {
        run(call, .app) { _ in
            var out = DeviceKeyJson.status(try self.keys().status())
            out["protection"] = self.sealer.protection()
            return out
        }
    }

    @objc func create(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            var out = DeviceKeyJson.publicKeys(try self.keys().create())
            out["protection"] = self.sealer.protection()
            return out
        }
    }

    @objc func join(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            guard let link = call.getString("link") else { throw Refusal("Invalid", "join needs the offer link") }
            let keys = try self.keys()
            let prepared = try keys.prepareClaim(link: link, hint: call.getString("hint"))
            // Not sent, or not answered: the claim stays pending, and waitJoined sends it again.
            let progress = try self.claims().join(
                offerId: prepared.offerId, claimUrl: prepared.claimUrl, body: prepared.body)
            return [
                "did": prepared.did, "matchCode": prepared.matchCode,
                "progress": DeviceKeyJson.progress(progress),
            ]
        }
    }

    @objc func waitJoined(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            let seconds = min(max(call.getInt("seconds") ?? 60, 0), 600)
            do {
                return ["progress": DeviceKeyJson.progress(try self.claims().wait(seconds: seconds))]
            } catch is ClaimPoll.NoClaim {
                throw Refusal("NoClaim", "This phone isn't waiting to join. Start again.")
            }
        }
    }

    /// Drops the pending claim. None pending is fine.
    @objc func cancelJoin(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            try self.keys().cancelClaim()
            return [:]
        }
    }

    /// Signs a session for one address, after the person has confirmed it in a prompt that names the
    /// address. A page of the app's own origin may ask (WE signs in at boot), but it is the person
    /// who allows each signing: a script on the page cannot sign for an address behind their back.
    @objc func signSession(_ call: CAPPluginCall) {
        run(call, .app) { ticket in
            let purpose: SessionPurpose
            switch call.getString("purpose") {
            case "login": purpose = .login
            case "renew": purpose = .renew
            default: throw Refusal("Invalid", "purpose is login or renew")
            }
            guard let executor = call.getString("executor") else { throw Refusal("Invalid", "executor is missing") }
            guard let url = call.getString("url") else { throw Refusal("Invalid", "url is missing") }
            guard let challenge = call.getString("challenge") else {
                throw Refusal("Invalid", "challenge is missing")
            }
            let request = SessionRequest(
                purpose: purpose, executor: executor, url: url, challenge: challenge, grant: call.getString("grant"))
            guard let origin = PromptText.origin(of: url) else {
                throw Refusal("Invalid", "url is not a web address")
            }
            try self.approve(PromptText.signIn(renew: purpose == .renew, origin: origin), ticket)
            let signed = try self.keys().signSession(request: request)
            guard let out = try JSONSerialization.jsonObject(with: Data(signed.utf8)) as? [String: Any] else {
                throw Refusal("Failed", "the signed statement is not an object")
            }
            return out
        }
    }

    // MARK: - The identity through the store

    @objc func identityStatus(_ call: CAPPluginCall) {
        run(call, .app) { _ in
            var out = DeviceKeyJson.identity(try self.identity().status())
            out["biometrics"] = self.master.canAuthenticate()
            return out
        }
    }

    /// Takes the master key waiting in the inbox. A phone with no biometric is refused before
    /// anything is read. A phone with no Secure Enclave (`software`, as on a Simulator) keeps it only
    /// once the person has agreed; declining leaves the key in the inbox, untaken.
    @objc func takeMaster(_ call: CAPPluginCall) {
        run(call, .identityPage) { ticket in
            try self.requireBiometrics()
            let identity = try self.identity()
            let taken: MasterTaken?
            do {
                taken = try identity.takeMaster(allowWeakProtection: false)
            } catch PhoneKeyError.WeakProtection(let message) {
                if !self.dialogs.agreeToWeakProtection() || !self.document.holds(ticket) {
                    throw Refusal("WeakProtection", message)
                }
                taken = try identity.takeMaster(allowWeakProtection: true)
            }
            return ["taken": IdentityStepsJson.orNull(taken.map(DeviceKeyJson.taken))]
        }
    }

    @objc func askForMaster(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in DeviceKeyJson.asked(try self.identity().askForMaster()) }
    }

    @objc func masterWaiting(_ call: CAPPluginCall) {
        run(call, .app) { _ in
            let identity = try self.identity()
            let waiting = try identity.masterWaiting()
            // The two facts are apart: a mark that cannot be read now must not hide a key known to wait.
            let owed = (try? identity.recordOwed()) ?? false
            return ["waiting": waiting, "owed": owed]
        }
    }

    @objc func requests(_ call: CAPPluginCall) {
        run(call, .app) { _ in ["requests": try self.identity().requests().map(DeviceKeyJson.request)] }
    }

    @objc func answer(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            guard let id = call.getString("id") else { throw Refusal("Invalid", "answer needs the request's id") }
            return DeviceKeyJson.answer(try self.identity().answer(id: id))
        }
    }

    @objc func devices(_ call: CAPPluginCall) {
        run(call, .app) { _ in ["devices": try self.identity().devices().map(DeviceKeyJson.device)] }
    }

    @objc func rename(_ call: CAPPluginCall) {
        run(call, .identityPage) { ticket in
            guard let keyId = call.getString("keyId") else {
                throw Refusal("Invalid", "rename needs the device's keyId")
            }
            guard let name = Self.trimmed(call.getString("name")) else {
                throw Refusal("Invalid", "Enter a name for the device.")
            }
            let current = Self.trimmed(try self.identity().devices().first { $0.keyId == keyId }?.name) ?? keyId
            try self.approve(PromptText.rename(current: current, name: name), ticket)
            try self.identity().rename(keyId: keyId, name: name)
            return [:]
        }
    }

    @objc func revoke(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            guard let keyIds = call.getArray("keyIds", String.self), !keyIds.isEmpty else {
                throw Refusal("Invalid", "revoke needs the keyIds of the devices")
            }
            return ["note": IdentityStepsJson.orNull(try self.identity().revoke(keyIds: keyIds))]
        }
    }

    // MARK: - Linking a device

    /// Reads the code of the device to add from the camera, and starts linking it. The code never
    /// comes from the page: a script that could hand one in could enrol a device of its own.
    @objc func scanDevice(_ call: CAPPluginCall) {
        run(call, .identityPage, undelivered: { out in
            if let id = out["link"] as? String { self.cancelLink(id) }
        }) { ticket in
            let text = try self.scan(prefix: Self.deviceCodePrefix, title: "Scan the code on the new device")
            // Before the link is started: a page that navigated while the camera was open gets none.
            try self.stillHolds(ticket)
            let link = try self.identity().scanDevice(code: text)
            if !self.document.holds(ticket) {
                link.cancel()
                throw Self.pageChanged
            }
            let id = UUID().uuidString.lowercased()
            self.lock.withLock { self.links[id] = Held(link) }
            return ["link": id]
        }
    }

    @objc func linkNext(_ call: CAPPluginCall) {
        run(call, .identityPage) { ticket in
            try self.withLink(call) { id, held in
                do {
                    // Before each poll, which may send the ticket on to the store.
                    try self.stillHolds(ticket)
                    let step = try held.link.next()
                    if case .claimed(let code, let hint, _) = step {
                        self.lock.withLock { held.claim = Claim(code: code, hint: hint) }
                    }
                    if case .linked = step { self.lock.withLock { _ = self.links.removeValue(forKey: id) } }
                    return DeviceKeyJson.step(step)
                } catch {
                    self.drop(id, held)
                    throw error
                }
            }
        }
    }

    /// Adds the device. Two things are asked of the person here, in prompts the page cannot answer:
    /// the code the other device shows, typed in and compared with the one this plugin derived from
    /// the claim (`MatchCode`); and, when the master key goes with it, a biometric of its own that
    /// names the device. Anything but both yes ends the link and adds nothing.
    @objc func linkConfirm(_ call: CAPPluginCall) {
        run(call, .identityPage) { ticket in
            try self.withLink(call) { id, held in
                do {
                    guard let claim = self.lock.withLock({ held.claim }) else {
                        throw Refusal("NotClaimed", "The other device hasn't answered yet.")
                    }
                    let name = Self.trimmed(call.getString("name"))
                    let keepMaster = call.getBool("keepMaster") ?? false
                    guard let typed = try self.dialogs.askForMatchCode(device: claim.hint ?? name) else {
                        throw Refusal("Cancelled", "Nothing was added.")
                    }
                    if !MatchCode.matches(derived: claim.code, typed: typed) {
                        throw Refusal("Mismatch", "The codes didn't match, so nothing was added. Start again.")
                    }
                    try self.stillHolds(ticket)
                    if keepMaster {
                        try self.approve(
                            PromptText.sendMaster(device: name ?? claim.hint ?? "the new device"), ticket,
                            strongBiometricOnly: true)
                    }
                    try self.stillHolds(ticket)
                    try held.link.confirm(name: name, keepMaster: keepMaster)
                    return [:]
                } catch {
                    self.drop(id, held)
                    throw error
                }
            }
        }
    }

    @objc func linkCancel(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            guard let id = call.getString("link") else { throw Refusal("Invalid", "linkCancel needs the link") }
            // Removed here: the entry does not wait for a linkNext that may never come. A `next` in
            // flight on it keeps the native link alive through its own reference.
            self.cancelLink(id)
            return [:]
        }
    }

    // MARK: - Make, restore and replace the master key

    @objc func startMake(_ call: CAPPluginCall) {
        start(call) { try $0.startMake(allowWeakProtection: $1) }
    }

    @objc func startRestore(_ call: CAPPluginCall) {
        start(call) { try $0.startRestore(allowWeakProtection: $1) }
    }

    @objc func startRotate(_ call: CAPPluginCall) {
        start(call) { try $0.startRotate(allowWeakProtection: $1) }
    }

    @objc func identityStep(_ call: CAPPluginCall) {
        // The page that held the flow's id is gone: the next starts its own.
        run(call, .identityPage, undelivered: { _ in
            if let id = call.getString("flow") { self.endFlow(id) }
        }) { _ in
            guard let id = call.getString("flow") else { throw Refusal("Invalid", "the step needs its flow") }
            let input: PhoneInput
            do {
                input = try IdentityStepsJson.input(of: call.getObject("input"))
            } catch let bad as IdentityStepsJson.BadInput {
                // The page drops the flow's id on any refusal but `WrongInput`: the flow ends with it.
                self.endFlow(id)
                throw Refusal("Invalid", bad.message)
            }
            guard let flow = self.lock.withLock({ self.flows[id] }) else {
                throw Refusal("Ended", "This step has ended. Start again.")
            }
            do {
                let screen = try flow.step(input: input)
                let ended = flow.ended()
                if ended { self.endFlow(id) }
                return ["screen": IdentityStepsJson.screenJson(screen), "ended": ended]
            } catch let error as PhoneKeyError {
                if case .WrongInput = error {} else { self.endFlow(id) }
                throw error
            }
        }
    }

    @objc func identityCancel(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            guard let id = call.getString("flow") else {
                throw Refusal("Invalid", "identityCancel needs the flow")
            }
            self.endFlow(id)
            return [:]
        }
    }

    @objc func pendingIdentity(_ call: CAPPluginCall) {
        run(call, .app) { _ in ["did": IdentityStepsJson.orNull(try self.identity().pendingIdentity())] }
    }

    @objc func finishPending(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in ["did": IdentityStepsJson.orNull(try self.identity().finishPending())] }
    }

    @objc func retryMasterPushes(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            ["note": IdentityStepsJson.orNull(try self.identity().retryMasterPushes())]
        }
    }

    // MARK: - The screen and the camera

    /// Covers the window from capture and the app switcher (`on: true`) while words are on screen,
    /// and stops (`ScreenCover`). Answered once set, on the main thread.
    @objc func setSecure(_ call: CAPPluginCall) {
        let ticket: CallerDocument.Ticket
        do { ticket = try requireCaller(.identityPage) } catch { return reject(call, error) }
        guard let on = call.getBool("on") else {
            return reject(call, Refusal("Invalid", "setSecure needs on: true or false"))
        }
        DispatchQueue.main.async {
            // A document that loaded while this waited for the main thread did not ask for this.
            guard self.document.holds(ticket) else { return self.reject(call, Self.pageChanged) }
            guard let window = self.bridge?.viewController?.view.window else {
                return self.reject(call, Refusal("Unavailable", "the app has no window"))
            }
            self.cover.setSecure(on, window: window)
            call.resolve()
        }
    }

    /// Opens the camera on a QR code whose text starts with `prefix`; the text, uninterpreted.
    @objc func scanCode(_ call: CAPPluginCall) {
        run(call, .identityPage) { _ in
            guard let prefix = call.getString("prefix"), prefix.hasPrefix("coasys:") else {
                throw Refusal("Invalid", "scanCode needs the prefix of the code it reads")
            }
            return ["text": try self.scan(prefix: prefix, title: call.getString("title"))]
        }
    }

    // MARK: - Inside

    /// Which pages a method answers.
    private enum Caller {
        /// The identity page alone: everything that signs for the person's identity, links, sends the
        /// master key or changes a device.
        case identityPage
        /// Any page of the app: reads of public state, and the sign-in, which the person confirms.
        case app
    }

    private struct Refusal: Error {
        let code: String
        let message: String

        init(_ code: String, _ message: String) {
            self.code = code
            self.message = message
        }
    }

    private struct Claim {
        let code: String
        let hint: String?
    }

    /// A link this phone runs, with the claim the other device made on it, once it has.
    private final class Held {
        let link: HolderLink
        var claim: Claim?
        let end = UnreadEnd()

        init(_ link: HolderLink) {
            self.link = link
        }
    }

    private static let pageChanged = Refusal("NotAllowed", "The page changed. Start again.")

    private static func trimmed(_ text: String?) -> String? {
        let out = text?.trimmingCharacters(in: .whitespacesAndNewlines)
        return out?.isEmpty == false ? out : nil
    }

    /// The key file lives in a directory left out of every backup: the sealed seeds are useless
    /// without this phone's Keychain key, and are kept off other machines anyway. The master key's
    /// sealed file is beside it. Rust makes `device-keys` itself.
    private func keys() throws -> DeviceKeys {
        try lock.withLock {
            if let opened { return opened }
            var parent = try FileManager.default.url(
                for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
                .appendingPathComponent("no-backup", isDirectory: true)
            try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try parent.setResourceValues(values)
            let made = try DeviceKeys.open(
                dir: parent.appendingPathComponent("device-keys", isDirectory: true).path, sealer: sealer)
            opened = made
            return made
        }
    }

    /// The join's asks of the store; one for the phone, so a wait can send the claim a join could not.
    private func claims() throws -> ClaimPoll {
        let keys = try keys()
        return lock.withLock {
            if let openedClaims { return openedClaims }
            let made = ClaimPoll(keys: keys)
            openedClaims = made
            return made
        }
    }

    private func identity() throws -> PhoneIdentity {
        let keys = try keys()
        return try lock.withLock {
            if let openedIdentity { return openedIdentity }
            let made = try PhoneIdentity(
                keys: keys, transport: StoreTransportHttp(), master: master, store: StoreBuildConfig.read())
            openedIdentity = made
            return made
        }
    }

    private func requireBiometrics() throws {
        if !master.canAuthenticate() {
            throw Refusal("NoBiometrics", "Set up fingerprint or face unlock to keep the master key on this phone.")
        }
    }

    /// Runs `body` off the main thread and answers `call` with what it returned, or why not. The
    /// document the call comes from is checked first, here on the bridge's queue before the hop to the
    /// pool (the nearest point to the call's arrival a plugin can reach), against what `access`
    /// allows, and the ticket it is admitted under is handed to `body` for the checks after each
    /// wait. An answer that does not reach its document, because it has gone by the end or because
    /// the script finds another one by then, is given to `undelivered`, which releases what `body`
    /// left behind for that page.
    private func run(
        _ call: CAPPluginCall,
        _ access: Caller,
        undelivered: @escaping ([String: Any]) -> Void = { _ in },
        _ body: @escaping (CallerDocument.Ticket) throws -> [String: Any]
    ) {
        let ticket: CallerDocument.Ticket
        do {
            // Before any native work: a call whose answer cannot be delivered must not have effects.
            guard CallerDelivery.isMark(call.getString("document") ?? "") else {
                throw Refusal("Invalid", "the call needs the document's mark")
            }
            ticket = try requireCaller(access)
        } catch { return reject(call, error) }
        pool.async {
            do {
                // Between the admission on the bridge's queue and here the page may have navigated.
                try self.stillHolds(ticket)
                self.sweepLinks()
                let out = try body(ticket)
                // On the main thread, where navigations are heard: none can start between the
                // check in `deliver` and the script it sends.
                DispatchQueue.main.async { self.deliver(call, out, ticket, undelivered) }
            } catch {
                self.reject(call, error)
            }
        }
    }

    /// Answers `call` with `out` in the document that made it, and nowhere else (`CallerDelivery`).
    /// What `body` left behind for a page that has gone is released. Main thread only.
    private func deliver(
        _ call: CAPPluginCall,
        _ out: [String: Any],
        _ ticket: CallerDocument.Ticket,
        _ undelivered: @escaping ([String: Any]) -> Void
    ) {
        guard document.holdsOrReleases(ticket, out, release: undelivered) else {
            return reject(call, Self.pageChanged)
        }
        let callbackId: String = call.callbackId
        let method: String = call.methodName
        let message: [String: Any] = [
            "callbackId": callbackId, "pluginId": jsName, "methodName": method, "save": false,
            "success": true, "data": out,
        ]
        guard let webView = bridge?.webView, JSONSerialization.isValidJSONObject(message),
              let json = try? JSONSerialization.data(withJSONObject: message),
              let script = CallerDelivery.script(
                  mark: call.getString("document") ?? "", message: String(decoding: json, as: UTF8.self))
        else {
            undelivered(out)
            return reject(call, Refusal("Invalid", "the answer can't be given to this page"))
        }
        // The script gives the answer only where the window's mark is, checked as it runs. When it
        // did not (another document by then) or failed, no page is told of what the answer named.
        webView.evaluateJavaScript(script) { result, error in
            if error != nil || (result as? Bool) != true { undelivered(out) }
        }
    }

    /// Rejects `call` with the code its failure carries.
    private func reject(_ call: CAPPluginCall, _ error: Error) {
        switch error {
        case let refusal as Refusal:
            call.reject(refusal.message, refusal.code)
        case let unavailable as PromptUnavailable:
            call.reject(unavailable.message, "NoBiometrics")
        case let refused as PhoneKeyError:
            let (code, message) = DeviceKeyJson.refusal(refused)
            call.reject(message, code)
        case let sealed as SealError:
            call.reject(String(describing: sealed), "Sealer")
        default:
            call.reject(error.localizedDescription, "Failed", error)
        }
    }

    /// Admits the call against the document real loads brought in, never the history address; refuses
    /// with `NotAllowed` otherwise. The ticket is what a wait checks again with `stillHolds`. Without
    /// `BridgeGate` a frame of the page could post a call as the page, so every call is refused.
    private func requireCaller(_ access: Caller) throws -> CallerDocument.Ticket {
        guard isGated, let ticket = document.admit(identityOnly: access == .identityPage) else {
            throw Refusal("NotAllowed", "This page can't use the device key.")
        }
        return ticket
    }

    /// Refuses when a new document has loaded since the call was admitted, so the step after it is
    /// not taken.
    private func stillHolds(_ ticket: CallerDocument.Ticket) throws {
        if !document.holds(ticket) { throw Self.pageChanged }
    }

    /// The person's yes to `words`, in a prompt that shows them; a no ends the call as `Cancelled`.
    /// The document is checked again after the wait, so a page that loaded meanwhile gets nothing
    /// signed.
    private func approve(
        _ words: PromptText.Words, _ ticket: CallerDocument.Ticket, strongBiometricOnly: Bool = false
    ) throws {
        if try !prompt.confirm(words, strongBiometricOnly: strongBiometricOnly) {
            throw Refusal("Cancelled", "Cancelled.")
        }
        try stillHolds(ticket)
    }

    private func scan(prefix: String, title: String?) throws -> String {
        let outcome: PromptHost.Outcome<ScanCode.Result> = promptHost.ask { answer in
            ScanViewController(prefix: prefix, title: title, finish: answer)
        }
        guard case .answered(let result) = outcome else {
            throw Refusal("Unavailable", "The app isn't on screen to ask.")
        }
        switch result {
        case .text(let text): return text
        case .denied: throw Refusal("CameraDenied", "Allow camera access to scan, or paste the code.")
        case .noCamera: throw Refusal("NoCamera", "Can't start the camera. Paste the code instead.")
        case .cancelled: throw Refusal("Cancelled", "the scan was cancelled")
        }
    }

    /// Runs `body` with the call's link, the id marked in use so `sweepLinks`, which runs on every
    /// plugin call, cannot drop the link under it.
    private func withLink<T>(_ call: CAPPluginCall, _ body: (String, Held) throws -> T) throws -> T {
        guard let id = call.getString("link") else { throw Refusal("Invalid", "the call needs the link") }
        let held: Held? = lock.withLock {
            inUse[id, default: 0] += 1
            return links[id]
        }
        // Overlapping calls on one link: it stays marked until the last of them exits.
        defer {
            lock.withLock {
                let left = (inUse[id] ?? 1) - 1
                inUse[id] = left > 0 ? left : nil
            }
        }
        guard let held else { throw Refusal("Ended", "This link has ended. Start again.") }
        return try body(id, held)
    }

    /// Ends a link that is not going on: out of the map and cancelled.
    private func drop(_ id: String, _ held: Held) {
        let removed: Bool = lock.withLock {
            guard links[id] === held else { return false }
            links[id] = nil
            return true
        }
        if removed { held.link.cancel() }
    }

    private func cancelLink(_ id: String) {
        lock.withLock { links.removeValue(forKey: id) }?.link.cancel()
    }

    /// Removes the links whose native side ended (expired, errored, cancelled or linked) and whose
    /// end no `linkNext` read in the time `UnreadEnd` keeps it. A call that reads an end removes the
    /// link itself. One pass over the map on each plugin call.
    private func sweepLinks() {
        lock.withLock {
            for (id, held) in links where inUse[id] == nil && held.end.due(held.link.ended()) {
                links[id] = nil
            }
        }
    }

    /// Starts a flow and answers its first screen with the flow's id. The protection question is
    /// asked here, before any word is made or typed: a phone with no biometric is refused, and one
    /// with no Secure Enclave only goes on once the person has agreed.
    private func start(_ call: CAPPluginCall, _ begin: @escaping (PhoneIdentity, Bool) throws -> IdentitySteps) {
        run(call, .identityPage, undelivered: { out in
            if let id = out["flow"] as? String { self.endFlow(id) }
        }) { ticket in
            try self.requireBiometrics()
            let identity = try self.identity()
            let flow: IdentitySteps
            do {
                flow = try begin(identity, false)
            } catch PhoneKeyError.WeakProtection(let message) {
                if !self.dialogs.agreeToWeakProtection() { throw Refusal("WeakProtection", message) }
                try self.stillHolds(ticket)
                flow = try begin(identity, true)
            }
            let id = UUID().uuidString.lowercased()
            // Registered only while the page still holds: the check is made under the lock
            // `endFlows` takes, so a navigation either voids the ticket first or finds the flow.
            let registered = self.lock.withLock { () -> Bool in
                guard self.document.holds(ticket) else { return false }
                self.flows[id] = flow
                return true
            }
            if !registered {
                flow.cancel()
                throw Self.pageChanged
            }
            do {
                let screen = try flow.next()
                let ended = flow.ended()
                if ended { self.endFlow(id) }
                return ["flow": id, "screen": IdentityStepsJson.screenJson(screen), "ended": ended]
            } catch {
                self.endFlow(id)
                throw error
            }
        }
    }

    /// Ends every flow: the page that holds their ids is going.
    private func endFlows() {
        let all = lock.withLock { () -> [IdentitySteps] in
            defer { flows.removeAll() }
            return Array(flows.values)
        }
        all.forEach { $0.cancel() }
    }

    /// Removes the flow `id` names, if it is still going, and cancels it (its thread wipes what it
    /// holds).
    private func endFlow(_ id: String) {
        lock.withLock { flows.removeValue(forKey: id) }?.cancel()
    }
}
