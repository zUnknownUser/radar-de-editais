package com.example.radardeeditais
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
@Composable
fun EmailAuthForm(busy: Boolean, onSubmit: (String, String, Boolean) -> Unit, onReset: (String) -> Unit) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var creating by rememberSaveable { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(if (creating) "Criar conta" else "Entrar no Radar", style = MaterialTheme.typography.titleMedium)
        OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("E-mail") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth(), enabled = !busy)
        OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Senha") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth(), enabled = !busy)
        if (creating) Text("Use uma senha com pelo menos 6 caracteres.", style = MaterialTheme.typography.bodySmall)
        Button(onClick = { val submitted = password; password = ""; onSubmit(email.trim(), submitted, creating) },
            enabled = !busy && email.isNotBlank() && password.isNotEmpty(), modifier = Modifier.fillMaxWidth()) {
            Text(if (creating) "Criar conta" else "Entrar")
        }
        TextButton(onClick = { creating = !creating; password = "" }, enabled = !busy) {
            Text(if (creating) "Já tenho conta" else "Criar conta")
        }
        TextButton(onClick = { onReset(email.trim()) }, enabled = !busy && email.isNotBlank()) {
            Text("Esqueci minha senha")
        }
    }
}
