package com.example.radardeeditais

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.net.URI
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

internal fun LazyListScope.documentResults(results: SourceDocuments) {
    items(results.items, key = { "document-" + it.id }) { document -> SourceDocumentCard(document) }
    val error = results.error
    when {
        results.requestedOffset != null -> item { CatalogMessage("Consultando documentos não revisados…") }
        error != null -> item { CatalogMessage(error, "Tentar novamente", results::requestNext) }
        results.items.isEmpty() && !results.expired -> item {
            CatalogMessage("Nenhum documento novo encontrado nas fontes consultadas. A cobertura é limitada.")
        }
        results.next != null -> item {
            TextButton(onClick = results::requestNext) { Text("Mais documentos não revisados") }
        }
    }
}

@Composable
private fun SourceDocumentCard(doc: SourceDocument) {
    val palette = catalogPalette()
    val shape = RoundedCornerShape(18.dp)
    val handler = LocalUriHandler.current
    val feedback = LocalRadarFeedback.current
    var showUrl by remember(doc.url) { mutableStateOf(false) }
    fun openSource(url: String) {
        try {
            handler.openUri(url)
        } catch (_: Exception) {
            showUrl = true
            feedback.show(RadarNotice.SourceFailed)
        }
    }
    Column(
        Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp)
            .background(palette.card, shape).border(1.dp, palette.border, shape).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text("Não revisado", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = palette.accent)
        Text(doc.title, Modifier.semantics { heading() }, color = palette.ink, fontSize = 17.sp,
            lineHeight = 22.sp, fontWeight = FontWeight.Bold)
        Text("${doc.organization} · ${doc.notice}", color = palette.muted, fontSize = 14.sp, lineHeight = 19.sp)
        doc.publishedOn.formattedDate()?.let { date ->
            Text("Publicação no portal em $date", color = palette.muted, fontSize = 13.sp, lineHeight = 18.sp)
        }
        doc.observedAt?.let { instant ->
            val date = SimpleDateFormat("dd/MM/yyyy 'às' HH:mm", Locale.forLanguageTag("pt-BR")).format(Date(instant))
            Text("Fonte consultada em $date", color = palette.muted, fontSize = 13.sp, lineHeight = 18.sp)
        }
        for (evidence in doc.evidence) {
            Text("${evidence.label} · página ${evidence.citation.page}", color = palette.accent,
                fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold)
            Text(evidence.citation.value, color = palette.ink, fontSize = 15.sp, lineHeight = 20.sp)
        }
        val caveat = if (doc.laterPublication)
            "Há publicação posterior. Confira as alterações e os prazos no portal do órgão."
            else "Confira prazos e condições na fonte. A busca não confirma inscrições abertas."
        Text(caveat, color = palette.muted, fontSize = 13.sp, lineHeight = 18.sp)
        Text("${URI(doc.url).host} · página ${doc.page}", color = palette.muted,
            fontSize = 13.sp, lineHeight = 18.sp)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(18.dp)) {
            TextButton(onClick = { openSource(doc.url) }, contentPadding = PaddingValues(0.dp)) {
                Text("Abrir PDF", color = palette.accent, fontWeight = FontWeight.Bold)
            }
            doc.originUrl?.let { origin ->
                TextButton(onClick = { openSource(origin) }, modifier = Modifier.weight(1f, fill = false),
                    contentPadding = PaddingValues(0.dp)) {
                    Text("Página de origem", color = palette.accent, fontWeight = FontWeight.Bold)
                }
            }
        }
        TextButton(onClick = { showUrl = !showUrl }, contentPadding = PaddingValues(0.dp)) {
            Text(if (showUrl) "Ocultar links e hash" else "Ver links e hash", color = palette.accent)
        }
        if (showUrl) SelectionContainer {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(doc.url, color = palette.ink, fontSize = 13.sp)
                doc.originUrl?.let { Text(it, color = palette.ink, fontSize = 13.sp) }
                Text("SHA-256 · ${doc.sha256}", color = palette.muted, fontSize = 13.sp)
            }
        }
    }
}
