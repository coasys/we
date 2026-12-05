import SwiftUI
import WeFfi

/// One flat-list row, rendered recursively — the node ids in `children`
/// walk back through `nodesById`. Unknown and placeholder types render as
/// labelled stand-ins, never crash.
struct NodeView: View {
    let id: String
    @EnvironmentObject var session: SessionViewModel

    private var node: FlatNode? { session.nodesById[id] }

    var body: some View {
        if let node {
            view(for: node)
        }
    }

    @ViewBuilder
    private func view(for node: FlatNode) -> some View {
        switch node.ty {
        case "Column":
            VStack(alignment: .leading, spacing: CGFloat(intProp(node, "gap") ?? 0) * 2) {
                childViews(node)
            }
        case "Row":
            HStack(spacing: CGFloat(intProp(node, "gap") ?? 0) * 2) {
                childViews(node)
            }
        case "we-scroll-area":
            ScrollView { VStack(alignment: .leading) { childViews(node) } }
        case "we-text", "text":
            Text(node.text ?? stringProp(node, "text") ?? "")
                .font(textFont(node))
                .lineLimit(boolProp(node, "truncate") ? 1 : nil)
        case "we-code":
            Text(node.text ?? stringProp(node, "text") ?? "")
                .font(.system(.body, design: .monospaced))
                .padding(8)
                .background(.quaternary, in: .rect(cornerRadius: 6))
        case "we-image":
            AsyncImage(url: URL(string: stringProp(node, "src") ?? "")) { image in
                image.resizable().aspectRatio(contentMode: .fit)
            } placeholder: {
                Image(systemName: "app.fill")
            }
            .frame(width: dimensionProp(node, "width"), height: dimensionProp(node, "height"))
        case "we-icon":
            Image(systemName: iconName(node))
                .imageScale(.medium)
        case "we-animated-icon":
            ProgressView()
        case "we-avatar":
            Circle()
                .fill(.tint.opacity(0.2))
                .frame(width: 36, height: 36)
                .overlay {
                    Text(initials(node)).font(.caption.bold())
                }
        case "we-button":
            Button(action: { session.dispatch(node.id, handler: "onClick") }) {
                HStack {
                    if boolProp(node, "loading") { ProgressView() }
                    childViews(node)
                    if let text = stringProp(node, "text") { Text(text) }
                }
            }
            .disabled(boolProp(node, "disabled"))
        case "we-link":
            if let url = URL(string: stringProp(node, "href") ?? "") {
                Link(destination: url) { childViews(node) }
            } else {
                Button(action: { session.dispatch(node.id, handler: "onClick") }) {
                    childViews(node)
                }
            }
        case "we-form-field":
            VStack(alignment: .leading, spacing: 4) {
                if let label = stringProp(node, "label") {
                    Text(label).font(.caption).foregroundStyle(.secondary)
                }
                childViews(node)
                if let error = stringProp(node, "error") {
                    Text(error).font(.caption).foregroundStyle(.red)
                }
                if let description = stringProp(node, "description") {
                    Text(description).font(.caption2).foregroundStyle(.secondary)
                }
            }
        case "we-input":
            InputControl(node: node)
        case "we-select":
            SelectControl(node: node)
        case "we-checkbox":
            CheckboxControl(node: node)
        case "CredentialField":
            CredentialControl(node: node)
        case "EditableImage":
            // PhotosPicker, once the create-account flow lands — a picker
            // stand-in keeps the step readable.
            Image(systemName: "person.crop.circle.badge.plus")
                .resizable().frame(width: 64, height: 64).foregroundStyle(.secondary)
        case "we-alert":
            Label {
                childViews(node)
            } icon: {
                Image(systemName: stringProp(node, "tone") == "danger" ? "exclamationmark.triangle" : "info.circle")
            }
            .padding(8)
            .background(toneColor(node).opacity(0.12), in: .rect(cornerRadius: 8))
        case "we-badge":
            Text(node.text ?? stringProp(node, "text") ?? "")
                .font(.caption2).padding(.horizontal, 6).padding(.vertical, 2)
                .background(.quaternary, in: Capsule())
        case "we-modal":
            // Sheets need presentation state — render inline until the
            // form flow gets its own surface.
            childViews(node)
        case "we-progress-bar":
            ProgressView(value: doubleProp(node, "value"), total: doubleProp(node, "max") ?? 1)
        case "Combobox":
            InputControl(node: node)
        case "we-tooltip":
            childViews(node)
        case "$part":
            // Host parts — the native app's own screens mount here.
            PartView(node: node)
        default:
            Text(node.ty).font(.caption).foregroundStyle(.tertiary)
        }
    }

    @ViewBuilder
    private func childViews(_ node: FlatNode) -> some View {
        ForEach(node.children, id: \.self) { NodeView(id: $0) }
    }
}

/// The `$part` placeholder — `props.id` names the host part. The identity
/// app's own sign-in form and account switcher live here; the stand-in
/// keeps the seam visible while they're built out.
private struct PartView: View {
    let node: FlatNode

    var body: some View {
        Text("host part: \(stringProp(node, "id") ?? "?")")
            .font(.callout)
            .foregroundStyle(.secondary)
            .frame(maxWidth: .infinity)
            .padding()
    }
}

// MARK: - prop decoding — `props` is one JSON object string.

func jsonProps(_ node: FlatNode) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: Data(node.props.utf8))) as? [String: Any] ?? [:]
}

func stringProp(_ node: FlatNode, _ key: String) -> String? {
    jsonProps(node)[key] as? String
}

func boolProp(_ node: FlatNode, _ key: String) -> Bool {
    jsonProps(node)[key] as? Bool ?? false
}

func intProp(_ node: FlatNode, _ key: String) -> Int? {
    if let value = jsonProps(node)[key] {
        if let int = value as? Int { return int }
        if let number = value as? Double { return Int(number) }
        if let string = value as? String { return Int(string) }
    }
    return nil
}

func doubleProp(_ node: FlatNode, _ key: String) -> Double? {
    if let value = jsonProps(node)[key] {
        if let number = value as? Double { return number }
        if let int = value as? Int { return Double(int) }
        if let string = value as? String { return Double(string) }
    }
    return nil
}

/// "28px", "100%", a token — px values parse, the rest collapse to nil.
func dimensionProp(_ node: FlatNode, _ key: String) -> CGFloat? {
    guard let raw = stringProp(node, key),
          let points = Double(raw.replacingOccurrences(of: "px", with: ""))
    else { return nil }
    return CGFloat(points)
}

func iconName(_ node: FlatNode) -> String {
    // Phosphor names → SF Symbols, the nearest glyph per name used here.
    let map = [
        "spinner": "arrow.triangle.2.circlepath",
        "check-circle": "checkmark.circle",
        "warning": "exclamationmark.triangle",
        "pause-circle": "pause.circle",
        "key": "key",
        "plus": "plus",
        "download": "arrow.down.circle",
        "cpu": "cpu",
        "hard-drives": "externaldrive",
        "x": "xmark",
        "user-plus": "person.badge.plus",
        "eye": "eye",
        "eye-slash": "eye.slash",
        "list-checks": "checklist",
        "sparkle": "sparkle",
    ]
    return map[stringProp(node, "name") ?? ""] ?? "questionmark"
}

func initials(_ node: FlatNode) -> String {
    let name = stringProp(node, "name") ?? stringProp(node, "label") ?? "?"
    return String(name.split(separator: " ").compactMap(\.first).prefix(2)).uppercased()
}

func textFont(_ node: FlatNode) -> Font {
    switch stringProp(node, "variant") {
    case "heading-md": .title2.bold()
    case "heading-sm": .headline
    case "label": .subheadline
    default: .body
    }
}

func toneColor(_ node: FlatNode) -> Color {
    switch stringProp(node, "tone") {
    case "danger": .red
    case "warning": .orange
    case "success": .green
    default: .blue
    }
}
