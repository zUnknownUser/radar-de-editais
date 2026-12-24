package com.example.radardeeditais

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun RadarSyncStatus(status: String) {
    val palette = catalogPalette()
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        if (status == "Sincronizando" || status.startsWith("Salvando")) {
            CircularProgressIndicator(Modifier.size(13.dp), color = palette.accent, strokeWidth = 1.8.dp)
        } else {
            val dot = if (status == "Sincronizado") Color(0xFF24B46B) else Color(0xFFF3A42F)
            Box(Modifier.size(8.dp).background(dot, CircleShape))
        }
        Text(status, color = palette.muted, fontSize = 13.sp, lineHeight = 18.sp)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AccountPanel(
    identity: AccountIdentity,
    state: AccountViewState?,
    busy: Boolean,
    message: String?,
    labels: Map<String, String>,
    onSignOut: () -> Unit,
    onRetry: () -> Unit,
    onResolve: (String, String, Boolean) -> Unit,
    onClose: () -> Unit
) {
    val palette = catalogPalette()
    val syncing = state?.status == "Sincronizando"
    ModalBottomSheet(
        onDismissRequest = onClose,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        sheetMaxWidth = 540.dp,
        containerColor = palette.card, contentColor = palette.ink,
        scrimColor = AccessScrim.copy(alpha = .48f),
        shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp)
    ) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp).padding(bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp)
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Conta", Modifier.weight(1f).semantics { heading() }, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                IconButton(onClick = onClose, modifier = Modifier.semantics { contentDescription = "Fechar conta" }) {
                    CatalogIcon(CatalogSymbol.Clear, palette.ink, Modifier.size(18.dp))
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Box(Modifier.size(52.dp).background(palette.tint, CircleShape), contentAlignment = Alignment.Center) {
                    val initials = accountInitials(identity.name)
                    if (initials != null) Text(initials, color = palette.accent, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                    else CatalogIcon(CatalogSymbol.Person, palette.accent)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    SelectionContainer {
                        Text(identity.name?.takeIf { it.isNotBlank() } ?: "Conta conectada",
                            fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                    }
                    RadarSyncStatus(state?.status ?: "Carregando conta")
                }
            }
            (message ?: state?.error)?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            if (state?.authIssue == true) {
                Text(RadarNotice.SyncAuth.message, color = palette.muted, fontSize = 14.sp, lineHeight = 20.sp)
            }
            if ((state?.unavailable ?: 0) > 0) {
                Text(RadarNotice.SyncUnavailable.message, color = palette.muted, fontSize = 14.sp, lineHeight = 20.sp)
            }
            state?.conflicts?.forEach { conflict ->
                val entry = conflict.entry
                val kind = if (conflict.kind == "favorites") "Favorito" else "Progresso"
                fun value(checked: Boolean): String = if (conflict.kind == "favorites") {
                    if (checked) "Salvo" else "Não salvo"
                } else if (checked) "Concluído" else "Pendente"
                val remote = entry.conflict ?: return@forEach
                Column(
                    Modifier.fillMaxWidth().background(palette.canvas, RoundedCornerShape(18.dp)).padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(kind, color = palette.accent, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    SelectionContainer {
                        Text(entry.label ?: labels[entry.id] ?: "Item sem título · ${entry.id}",
                            fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    }
                    Text("Neste aparelho, " + value(entry.value) + ". Na conta, " + value(remote.value) + ".",
                        color = palette.muted, fontSize = 13.sp, lineHeight = 18.sp)
                    listOf(true, false).forEach { local ->
                        TextButton(
                            onClick = { onClose(); onResolve(conflict.kind, entry.id, local) },
                            enabled = !busy, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.textButtonColors(containerColor = palette.card, contentColor = palette.accent)
                        ) { Text(if (local) "Manter dispositivo" else "Usar conta", fontSize = 15.sp) }
                    }
                }
            }
            Button(
                onClick = { onClose(); onRetry() },
                enabled = !busy && !syncing, modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(containerColor = AccessAction, contentColor = Color.White)
            ) { Text(if (syncing) "Sincronizando…" else "Sincronizar agora", fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
            TextButton(
                enabled = !busy, onClick = { onClose(); onSignOut() },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            ) { Text("Sair da conta", color = MaterialTheme.colorScheme.error, fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
        }
    }
}
