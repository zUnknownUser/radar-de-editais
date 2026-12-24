package com.example.radardeeditais
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
@Composable
fun StandaloneAccount() {
    val context = LocalContext.current
    val auth = remember(context) { FirebaseAccount.configured(context) }
    val scope = rememberCoroutineScope()
    var identity by remember(auth) { mutableStateOf(auth?.current) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var open by rememberSaveable { mutableStateOf(false) }
    DisposableEffect(auth) {
        val remove = auth?.listen { identity = it }
        onDispose { remove?.invoke() }
    }
    Row(Modifier.statusBarsPadding().fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.End) {
        TextButton(onClick = { open = true }) { Text(if (identity == null) "Conta" else "Conta conectada") }
    }
    if (open && auth != null && identity == null) EmailAuthScreen(message = message, busy = busy, onSubmit = { email, password, create ->
                if (!busy) {
                    busy = true; message = null
                    scope.launch {
                        try { identity = if (create) auth.registerEmail(email, password) else auth.signInEmail(email, password) }
                        catch (e: CancellationException) { throw e }
                        catch (e: Exception) { message = "Não foi possível concluir. Confira os dados e a conexão." }
                        finally { busy = false }
                    }
                }
            }, onReset = { email ->
                if (!busy) {
                    busy = true; message = null
                    scope.launch {
                        try { auth.resetPassword(email); message = "Se houver uma conta para esse e-mail, verifique sua caixa de entrada." }
                        catch (e: CancellationException) { throw e }
                        catch (e: Exception) { message = "Não foi possível solicitar a redefinição. Confira o e-mail e a conexão." }
                        finally { busy = false }
                    }
                }
            }, onClose = { open = false }, note = "Modo demonstração: dados fictícios e progresso local não são sincronizados.")
    else if (open) AlertDialog(onDismissRequest = { open = false }, title = { Text("Conta") }, text = {
        Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Modo demonstração: dados fictícios e progresso local não são sincronizados.")
            if (auth == null) Text("Conta ainda não configurada.")
            
            else {
                Text(identity?.name ?: "Conta conectada", style = MaterialTheme.typography.titleMedium)
                Text("Sincronização ainda não configurada.")
                TextButton(enabled = !busy, onClick = {
                    busy = true; message = null
                    scope.launch {
                        try { auth.signOut(context); identity = auth.current }
                        catch (e: CancellationException) { throw e }
                        catch (e: Exception) { message = "Não foi possível sair da conta." }
                        finally { busy = false }
                    }
                }) { Text("Sair da conta") }
            }
            message?.let { Text(it) }
        }
    }, confirmButton = { TextButton(onClick = { open = false }) { Text("Fechar") } })
}
