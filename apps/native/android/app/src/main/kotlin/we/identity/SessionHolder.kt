package we.identity

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import uniffi.we_ffi.FlatNode
import uniffi.we_ffi.SecretFlags
import uniffi.we_ffi.WakeListener
import uniffi.we_ffi.WeSession

/// Owns the FFI session and the latest flat node list. `wake()` lands on
/// whatever thread produced it — everything mutating hops to Main.
class SessionHolder(app: Application) : AndroidViewModel(app) {
    var nodesById by mutableStateOf<Map<String, FlatNode>>(emptyMap())
        private set
    var rootIds by mutableStateOf<List<String>>(emptyList())
        private set
    var error by mutableStateOf<String?>(null)
        private set

    private var session: WeSession? = null

    init {
        try {
            val json = app.assets.open("coasys.bundle.json").bufferedReader().use { it.readText() }
            val s = WeSession.loadBootScreen(json, null)
            s.setWaker(object : WakeListener {
                override fun wake() {
                    viewModelScope.launch(Dispatchers.Main) { refresh() }
                }
            })
            session = s
            refresh()
        } catch (e: Exception) {
            error = e.toString()
        }
    }

    /** `poll` then `resolve` when dirty — the loop the waker drives. */
    fun refresh() {
        val s = session ?: return
        try {
            if (s.poll().dirty) {
                val nodes = s.resolve()
                nodesById = nodes.associateBy { it.id }
                rootIds = nodes.filter { it.parent == null }.map { it.id }
            }
        } catch (e: Exception) {
            error = e.toString()
        }
    }

    fun dispatch(nodeId: String, handler: String, eventJson: String = "{}") {
        try {
            session?.dispatch(nodeId, handler, eventJson)
            refresh()
        } catch (e: Exception) {
            error = e.toString()
        }
    }

    /** Secret keystrokes — straight to Rust. Never dispatch, never a prop. */
    fun setSecret(nodeId: String, value: String) {
        try {
            session?.setSecret(nodeId, value)
            refresh()
        } catch (e: Exception) {
            error = e.toString()
        }
    }

    fun setSecretConfirmation(nodeId: String, value: String) {
        try {
            session?.setSecretConfirmation(nodeId, value)
            refresh()
        } catch (e: Exception) {
            error = e.toString()
        }
    }

    fun secretFlags(nodeId: String): SecretFlags =
        try {
            session?.secretFlags(nodeId)
        } catch (_: Exception) {
            null
        } ?: SecretFlags(entered = false, confirmed = false)

    fun takeSecret(nodeId: String): Boolean =
        try {
            session?.takeSecret(nodeId) ?: false
        } catch (_: Exception) {
            false
        }

    override fun onCleared() {
        session?.close()
        session = null
    }
}
