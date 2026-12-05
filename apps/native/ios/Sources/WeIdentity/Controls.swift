import SwiftUI
import WeFfi

/// `we-input` — a plain text field. `value` is the prop the schema wrote;
/// keystrokes go back as `onInput` events with `{"detail": text}`.
struct InputControl: View {
    let node: FlatNode
    @EnvironmentObject var session: SessionViewModel
    @State private var text: String = ""

    var body: some View {
        TextField(stringProp(node, "placeholder") ?? "", text: $text)
            .textFieldStyle(.roundedBorder)
            .disabled(boolProp(node, "disabled"))
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .onAppear { text = stringProp(node, "value") ?? "" }
            .onChange(of: text) { _, newValue in
                session.dispatch(node.id, handler: "onInput", event: ["detail": newValue])
            }
    }
}

/// `we-select` — `options` as labels, `onChange` reporting `{"detail": value}`.
struct SelectControl: View {
    let node: FlatNode
    @EnvironmentObject var session: SessionViewModel
    @State private var selection: String = ""

    private var options: [String] {
        (jsonProps(node)["options"] as? [[String: Any]])?.compactMap { $0["value"] as? String }
            ?? jsonProps(node)["options"] as? [String]
            ?? []
    }

    var body: some View {
        Picker(stringProp(node, "placeholder") ?? "Choose", selection: $selection) {
            ForEach(options, id: \.self) { Text($0).tag($0) }
        }
        .pickerStyle(.menu)
        .onAppear { selection = stringProp(node, "value") ?? "" }
        .onChange(of: selection) { _, newValue in
            session.dispatch(node.id, handler: "onChange", event: ["detail": newValue])
        }
    }
}

/// `we-checkbox` — `checked` in, `onChange` out.
struct CheckboxControl: View {
    let node: FlatNode
    @EnvironmentObject var session: SessionViewModel
    @State private var checked: Bool = false

    var body: some View {
        Toggle(stringProp(node, "label") ?? "", isOn: $checked)
            .onAppear { checked = boolProp(node, "checked") }
            .onChange(of: checked) { _, newValue in
                session.dispatch(node.id, handler: "onChange", event: ["detail": newValue])
            }
    }
}

/// `CredentialField` — THE secret control. `SecureField` everywhere a
/// password or a seed phrase goes; the value reports to `set_secret`,
/// never to the template. `purpose: "new"` shows the repeat field and the
/// match state comes from `credentialConfirmed`.
struct CredentialControl: View {
    let node: FlatNode
    @EnvironmentObject var session: SessionViewModel
    @State private var value: String = ""
    @State private var confirmation: String = ""

    private var isNew: Bool { stringProp(node, "purpose") == "new" }
    private var placeholder: String {
        stringProp(node, "placeholder") ?? (isNew ? "New password" : "Master password")
    }

    var body: some View {
        VStack(spacing: 8) {
            SecureField(placeholder, text: $value)
                .textFieldStyle(.roundedBorder)
                .textContentType(isNew ? .newPassword : .password)
                .onSubmit { session.dispatch(node.id, handler: "onSubmit") }
            if isNew {
                SecureField("Repeat it", text: $confirmation)
                    .textFieldStyle(.roundedBorder)
                    .textContentType(.newPassword)
            }
        }
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .onChange(of: value) { _, newValue in
            session.setSecret(node.id, newValue)
        }
        .onChange(of: confirmation) { _, newValue in
            session.setSecretConfirmation(node.id, newValue)
        }
    }
}
