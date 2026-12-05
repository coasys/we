package we.identity

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Badge
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Warning
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import org.json.JSONArray
import org.json.JSONObject
import uniffi.we_ffi.FlatNode

/// One flat-list row, rendered recursively — the node ids in `children`
/// walk back through `nodesById`. Unknown and placeholder types render as
/// labelled stand-ins, never crash.
@Composable
fun NodeView(id: String, session: SessionHolder) {
    val node = session.nodesById[id] ?: return
    NodeBody(node = node, session = session)
}

@Composable
private fun NodeBody(node: FlatNode, session: SessionHolder) {
    when (node.ty) {
        "Column" -> Column(verticalArrangement = Arrangement.spacedBy(gapDp(node))) {
            ChildViews(node, session)
        }
        "Row" -> Row(horizontalArrangement = Arrangement.spacedBy(gapDp(node))) {
            ChildViews(node, session)
        }
        "we-scroll-area" -> Column(Modifier.verticalScroll(rememberScrollState())) {
            ChildViews(node, session)
        }
        "we-text", "text" -> Text(
            text = node.text ?: stringProp(node, "text") ?: "",
            style = textStyle(node),
            maxLines = if (boolProp(node, "truncate")) 1 else Int.MAX_VALUE,
            overflow = TextOverflow.Ellipsis,
        )
        "we-code" -> Surface(shape = RoundedCornerShape(6.dp), tonalElevation = 2.dp) {
            Text(
                text = node.text ?: stringProp(node, "text") ?: "",
                fontFamily = FontFamily.Monospace,
                modifier = Modifier.padding(8.dp),
            )
        }
        "we-image" -> AsyncImage(
            model = stringProp(node, "src"),
            contentDescription = stringProp(node, "alt") ?: "",
            modifier = Modifier.size(dimensionDp(node, "width") ?: 32.dp),
        )
        "we-icon" -> Icon(imageVector = iconFor(stringProp(node, "name")), contentDescription = null)
        "we-animated-icon" -> CircularProgressIndicator(Modifier.size(24.dp))
        "we-avatar" -> Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer) {
            Text(
                text = initials(node),
                modifier = Modifier.padding(10.dp),
                fontWeight = FontWeight.Bold,
            )
        }
        "we-button" -> Button(
            onClick = { session.dispatch(node.id, "onClick") },
            enabled = !boolProp(node, "disabled"),
        ) {
            if (boolProp(node, "loading")) {
                CircularProgressIndicator(Modifier.size(16.dp).padding(end = 6.dp))
            }
            ChildViews(node, session)
            stringProp(node, "text")?.let { Text(it) }
        }
        "we-link" -> TextButton(onClick = { session.dispatch(node.id, "onClick") }) {
            ChildViews(node, session)
        }
        "we-form-field" -> Column {
            stringProp(node, "label")?.let {
                Text(it, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            ChildViews(node, session)
            stringProp(node, "error")?.let {
                Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.error)
            }
            stringProp(node, "description")?.let {
                Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        "we-input" -> InputControl(node, session)
        "we-select" -> SelectControl(node, session)
        "we-checkbox" -> CheckboxControl(node, session)
        "CredentialField" -> CredentialControl(node, session)
        "EditableImage" -> Icon(Icons.Default.Person, contentDescription = "avatar", modifier = Modifier.size(64.dp))
        "we-alert" -> Surface(
            shape = RoundedCornerShape(8.dp),
            color = toneColor(node).copy(alpha = 0.12f),
        ) {
            Row(Modifier.padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    if (stringProp(node, "tone") == "danger") Icons.Default.Warning else Icons.Default.Info,
                    contentDescription = null,
                    tint = toneColor(node),
                    modifier = Modifier.padding(end = 8.dp),
                )
                ChildViews(node, session)
            }
        }
        "we-badge" -> Badge { Text(node.text ?: stringProp(node, "text") ?: "") }
        "we-modal" -> ChildViews(node, session)
        "we-progress-bar" -> LinearProgressIndicator(
            progress = { ((doubleProp(node, "value") ?: 0.0) / (doubleProp(node, "max") ?: 1.0)).toFloat() },
            modifier = Modifier.fillMaxWidth(),
        )
        "Combobox" -> InputControl(node, session)
        "we-tooltip" -> ChildViews(node, session)
        "$part" -> PartView(node)
        else -> Text(node.ty, style = MaterialTheme.typography.labelSmall, color = Color.Gray)
    }
}

@Composable
private fun ChildViews(node: FlatNode, session: SessionHolder) {
    for (child in node.children) {
        NodeView(id = child, session = session)
    }
}

/// The `$part` placeholder — `props.id` names the host part. The identity
/// app's own sign-in form and account switcher live here; the stand-in
/// keeps the seam visible while they're built out.
@Composable
private fun PartView(node: FlatNode) {
    Text(
        "host part: ${stringProp(node, "id") ?: "?"}",
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.fillMaxWidth().padding(16.dp),
    )
}

/// `we-input` — `value` in, `onInput` with `{"detail": text}` out.
@Composable
private fun InputControl(node: FlatNode, session: SessionHolder) {
    var text by remember { mutableStateOf(stringProp(node, "value") ?: "") }
    OutlinedTextField(
        value = text,
        onValueChange = {
            text = it
            session.dispatch(node.id, "onInput", """{"detail":${JSONObject.quote(it)}}""")
        },
        placeholder = { Text(stringProp(node, "placeholder") ?: "") },
        enabled = !boolProp(node, "disabled"),
        singleLine = true,
    )
}

/// `we-select` — `options` as a menu, `onChange` reporting `{"detail": value}`.
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SelectControl(node: FlatNode, session: SessionHolder) {
    var expanded by remember { mutableStateOf(false) }
    var selection by remember { mutableStateOf(stringProp(node, "value") ?: "") }
    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
        OutlinedTextField(
            value = selection,
            onValueChange = {},
            readOnly = true,
            modifier = Modifier.menuAnchor(),
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            for (option in options(node)) {
                DropdownMenuItem(
                    text = { Text(option) },
                    onClick = {
                        selection = option
                        expanded = false
                        session.dispatch(node.id, "onChange", """{"detail":${JSONObject.quote(option)}}""")
                    },
                )
            }
        }
    }
}

/// `we-checkbox` — `checked` in, `onChange` out.
@Composable
private fun CheckboxControl(node: FlatNode, session: SessionHolder) {
    var checked by remember { mutableStateOf(boolProp(node, "checked")) }
    Checkbox(
        checked = checked,
        onCheckedChange = {
            checked = it
            session.dispatch(node.id, "onChange", """{"detail":$it}""")
        },
    )
}

/// `CredentialField` — THE secret control. `PasswordVisualTransformation`
/// everywhere a password or a seed phrase goes; the value reports to
/// `setSecret`, never to the template. `purpose: "new"` shows the repeat
/// field; match state comes from `credentialConfirmed`.
@Composable
private fun CredentialControl(node: FlatNode, session: SessionHolder) {
    val isNew = stringProp(node, "purpose") == "new"
    var value by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            value = value,
            onValueChange = {
                value = it
                session.setSecret(node.id, it)
            },
            placeholder = { Text(stringProp(node, "placeholder") ?: if (isNew) "New password" else "Master password") },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
        )
        if (isNew) {
            OutlinedTextField(
                value = confirmation,
                onValueChange = {
                    confirmation = it
                    session.setSecretConfirmation(node.id, it)
                },
                placeholder = { Text("Repeat it") },
                visualTransformation = PasswordVisualTransformation(),
                singleLine = true,
            )
        }
    }
}

// MARK: - prop decoding — `props` is one JSON object string.

private fun jsonProps(node: FlatNode): JSONObject =
    try {
        JSONObject(node.props)
    } catch (_: Exception) {
        JSONObject()
    }

private fun stringProp(node: FlatNode, key: String): String? =
    jsonProps(node).optString(key).takeIf { it.isNotEmpty() }

private fun boolProp(node: FlatNode, key: String): Boolean =
    jsonProps(node).optBoolean(key)

private fun doubleProp(node: FlatNode, key: String): Double? =
    jsonProps(node).optDouble(key).takeIf { !it.isNaN() }

private fun options(node: FlatNode): List<String> {
    val array = jsonProps(node).optJSONArray("options") ?: return emptyList()
    return (0 until array.length()).map {
        when (val item = array.get(it)) {
            is JSONObject -> item.optString("value")
            is String -> item
            else -> item.toString()
        }
    }
}

private fun gapDp(node: FlatNode) = (doubleProp(node, "gap")?.toInt()?.div(100) ?: 2).dp

private fun dimensionDp(node: FlatNode, key: String) =
    stringProp(node, key)?.removeSuffix("px")?.toFloatOrNull()?.dp

private fun initials(node: FlatNode): String =
    (stringProp(node, "name") ?: stringProp(node, "label") ?: "?")
        .split(" ").mapNotNull { it.firstOrNull() }.take(2).joinToString("").uppercase()

private fun textStyle(node: FlatNode) = when (stringProp(node, "variant")) {
    "heading-md" -> MaterialTheme.typography.titleLarge
    "heading-sm" -> MaterialTheme.typography.titleSmall
    "label" -> MaterialTheme.typography.labelLarge
    else -> MaterialTheme.typography.bodyMedium
}

private fun toneColor(node: FlatNode) = when (stringProp(node, "tone")) {
    "danger" -> MaterialTheme.colorScheme.error
    "warning" -> MaterialTheme.colorScheme.tertiary
    "success" -> MaterialTheme.colorScheme.primary
    else -> MaterialTheme.colorScheme.primary
}

private fun iconFor(name: String?) = when (name) {
    "key" -> Icons.Default.Key
    "warning" -> Icons.Default.Warning
    "check-circle" -> Icons.Default.CheckCircle
    else -> Icons.Default.Info
}
