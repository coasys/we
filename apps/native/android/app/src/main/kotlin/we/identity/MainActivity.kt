package we.identity

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { IdentityRoot() }
    }
}

@Composable
fun IdentityRoot(session: SessionHolder = viewModel()) {
    val error = session.error
    if (error != null) {
        Text(error, color = Color.Red, modifier = Modifier.padding(16.dp))
    } else {
        Column {
            for (id in session.rootIds) {
                NodeView(id = id, session = session)
            }
        }
    }
}
