package com.example.radardeeditais
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
@Composable
fun AccountPanel(identity: AccountIdentity?, configured: Boolean, state: AccountViewState?,
                 busy: Boolean, message: String?, labels: Map<String, String>,
                 onEmailAuth: (String, String, Boolean) -> Unit, onResetPassword: (String) -> Unit, onSignOut: () -> Unit, onRetry: () -> Unit,
                 onResolve: (String, String, Boolean) -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    Row(Modifier.statusBarsPadding().fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.End) {
        TextButton(onClick = { open = true }) {
            Text(if (identity == null) "Conta" else "Conta \u2022 ${state?.status ?: "Carregando"}")
        }
    }
    if (open && identity == null && configured) EmailAuthScreen(busy = busy, message = message, onSubmit = onEmailAuth, onReset = onResetPassword, onClose = { open = false })
    else if (open) AlertDialog(
        onDismissRequest = { open = false },
        title = { Text("Conta") },
        text = {
            Column(Modifier.heightIn(max = 400.dp).verticalScroll(rememberScrollState()),
                   verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (identity == null) {
                    Text("Favoritos e progresso est\u00e3o neste dispositivo. Os dados da conta ficam separados.")
                    if (!configured) Text("A conta ainda n\u00e3o foi configurada.")
                    else EmailAuthForm(busy = busy, onSubmit = onEmailAuth, onReset = onResetPassword)
                } else {
                    Text(identity.name ?: "Conta conectada", style = MaterialTheme.typography.titleMedium)
                    Text(state?.status ?: "Carregando conta")
                    state?.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    TextButton(onClick = onRetry) { Text("Sincronizar agora") }
                    state?.conflicts?.forEach { conflict ->
                        val entry = conflict.entry
                        val remote = entry.conflict
                        val kind = if (conflict.kind == "favorites") "Favorito" else "Progresso"
                        fun value(v: Boolean): String = if (v) "marcado" else "desmarcado"
                        HorizontalDivider()
                        Text("$kind: ${labels[entry.id] ?: entry.id}", style = MaterialTheme.typography.titleSmall)
                        Text("Neste dispositivo: ${value(entry.value)}; na conta: ${remote?.let { value(it.value) } ?: "indispon\u00edvel"}")
                        Row {
                            TextButton(onClick = { onResolve(conflict.kind, entry.id, true) }) { Text("Manter dispositivo") }
                            TextButton(onClick = { onResolve(conflict.kind, entry.id, false) }) { Text("Usar conta") }
                        }
                    }
                    TextButton(enabled = !busy, onClick = onSignOut) { Text("Sair da conta") }
                }
                message?.let { Text(it, color = MaterialTheme.colorScheme.onSurface) }
            }
        },
        confirmButton = { TextButton(onClick = { open = false }) { Text("Fechar") } }
    )
}
