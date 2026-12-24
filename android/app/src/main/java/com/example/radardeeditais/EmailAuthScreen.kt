package com.example.radardeeditais
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
private val AuthViolet = Color(0xFF4030D1)
private val AuthInk = Color(0xFF151A33)
private val AuthLime = Color(0xFFCCFA4D)
@Composable
fun EmailAuthScreen(busy: Boolean, message: String?, onSubmit: (String, String, Boolean) -> Unit, onReset: (String) -> Unit, onClose: () -> Unit, note: String = "Favoritos e progresso do convidado ficam neste dispositivo, separados da conta.") {
    Dialog(onDismissRequest = { if (!busy) onClose() }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        MaterialTheme(colorScheme = lightColorScheme(primary = AuthViolet, onSurface = AuthInk)) {
            Column(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Color(0xFF103BC7), AuthViolet, Color(0xFF6342D9)))).verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
                Column(Modifier.widthIn(max = 520.dp).fillMaxWidth().padding(horizontal = 16.dp)) {
                    Row(Modifier.fillMaxWidth().padding(top = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("◉  Radar de Editais", color = Color.White, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        TextButton(onClick = onClose, enabled = !busy) { Text("Fechar", color = Color.White) }
                    }
                    Box(Modifier.fillMaxWidth().height(170.dp).clearAndSetSemantics { }, contentAlignment = Alignment.Center) {
                        Box(Modifier.size(160.dp).border(1.dp, Color.White.copy(alpha = 0.22f), CircleShape))
                        Box(Modifier.size(120.dp).border(1.dp, Color.White.copy(alpha = 0.18f), CircleShape))
                        Box(Modifier.offset(x = 75.dp, y = 40.dp).size(10.dp).background(Color(0xFF9CE8CB), CircleShape))
                        Surface(Modifier.width(150.dp).rotate(-8f), shape = RoundedCornerShape(22.dp), color = Color.White, shadowElevation = 12.dp) {
                            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                                Text("▤  ✦", color = AuthViolet, style = MaterialTheme.typography.titleLarge)
                                Text("RADAR", color = AuthInk, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                                Box(Modifier.width(82.dp).height(5.dp).background(AuthViolet.copy(alpha = 0.28f), CircleShape))
                                Box(Modifier.width(62.dp).height(5.dp).background(AuthLime, CircleShape))
                            }
                        }
                    }
                    Surface(Modifier.fillMaxWidth().padding(bottom = 28.dp), shape = RoundedCornerShape(30.dp), color = Color.White, shadowElevation = 10.dp) {
                        Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("Acesse sua conta com e-mail e senha.", style = MaterialTheme.typography.bodyMedium, color = AuthInk.copy(alpha = 0.7f))
                            Text(note, style = MaterialTheme.typography.bodySmall, color = AuthInk.copy(alpha = 0.7f))
                            EmailAuthForm(busy = busy, onSubmit = onSubmit, onReset = onReset)
                            if (busy) CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
                            if (message != null) Text(message, style = MaterialTheme.typography.bodySmall, color = AuthInk)
                        }
                    }
                }
            }
        }
    }
}
