package com.example.radardeeditais

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun CatalogDetail(
    opportunity: Opportunity,
    isFavorite: Boolean,
    done: Set<String>,
    onBack: () -> Unit,
    onFavorite: () -> Unit,
    onTopic: (String) -> Unit,
    syncStatus: String,
    modifier: Modifier = Modifier
) {
    val palette = catalogPalette()
    val topics = remember(opportunity) { opportunity.sections.flatMap { it.topics } }
    val completed = topics.count { it.id in done }
    key(opportunity.id) {
        LazyColumn(
            modifier.fillMaxSize().background(palette.canvas),
            horizontalAlignment = Alignment.CenterHorizontally,
            contentPadding = PaddingValues(bottom = 18.dp)
        ) {
            item {
                DetailHeading(opportunity, isFavorite, onBack, onFavorite)
                StudyProgress(completed, topics.size, syncStatus)
            }
            opportunity.summary?.let { summary ->
                item { EditorialSummary(summary) }
            }
            item {
                Column(
                    Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp)
                        .padding(top = 26.dp, bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    Text("Conteúdo do edital", Modifier.semantics { heading() },
                        color = palette.ink, fontSize = 22.sp, lineHeight = 27.sp, fontWeight = FontWeight.Bold)
                    Text(if (topics.isEmpty()) "Este edital ainda não tem tópicos." else "Marque os tópicos que já estudou.",
                        color = palette.muted, fontSize = 15.sp, lineHeight = 20.sp)
                }
            }
            items(opportunity.sections, key = { it.id }) { section ->
                StudySection(section, done, onTopic)
            }
        }
    }
}

@Composable
private fun EditorialSummary(summary: OpportunitySummary) {
    val palette = catalogPalette()
    Column(
        Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp).padding(top = 22.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("Resumo do edital", Modifier.semantics { heading() }, color = palette.ink,
            fontSize = 20.sp, fontWeight = FontWeight.Bold)
        summary.role?.let { CitedRow("Cargo", it.value, it.page) }
        summary.salary?.let { CitedRow("Remuneração", it.value, it.page) }
        summary.examDate?.let { CitedRow("Data da prova", it.value.formattedDate() ?: it.value, it.page) }
    }
}

@Composable
private fun CitedRow(label: String, value: String, page: Int) {
    val palette = catalogPalette()
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text("$label · página $page", color = palette.accent, fontWeight = FontWeight.SemiBold,
            fontSize = 13.sp, lineHeight = 18.sp)
        Text(value, color = palette.ink, fontSize = 16.sp, lineHeight = 22.sp)
    }
}

@Composable
private fun DetailHeading(item: Opportunity, saved: Boolean, onBack: () -> Unit, onFavorite: () -> Unit) {
    val handler = LocalUriHandler.current
    val feedback = LocalRadarFeedback.current
    var showSource by rememberSaveable(item.id) { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth().background(AccessPetroleum), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp)
                .padding(top = 8.dp, bottom = 16.dp)
        ) {
            Row(Modifier.fillMaxWidth().padding(bottom = 18.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) {
                    CatalogIcon(CatalogSymbol.Back, Color.White, Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Voltar", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                }
                Spacer(Modifier.weight(1f))
                IconButton(onClick = onFavorite, modifier = Modifier.semantics {
                    contentDescription = if (saved) "Remover dos salvos" else "Salvar edital"
                }) {
                    Box(Modifier.size(44.dp).background(Color.White.copy(alpha = .13f), CircleShape),
                        contentAlignment = Alignment.Center) {
                        CatalogIcon(if (saved) CatalogSymbol.Saved else CatalogSymbol.Bookmark,
                            if (saved) AccessMint else Color.White)
                    }
                }
            }
            Text(item.area.uppercase(), color = AccessMint, fontSize = 12.sp, lineHeight = 16.sp,
                letterSpacing = 1.sp, fontWeight = FontWeight.Bold)
            Text(item.title, Modifier.padding(top = 8.dp).semantics { heading() }, color = Color.White,
                fontSize = 26.sp, lineHeight = 32.sp, letterSpacing = (-.5).sp, fontWeight = FontWeight.Bold)
            Text(item.organization, Modifier.padding(top = 6.dp), color = Color.White.copy(alpha = .86f),
                fontSize = 15.sp, lineHeight = 20.sp)
            Row(
                Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                TextButton(
                    onClick = {
                        try {
                            handler.openUri(requireNotNull(item.sourceUrl))
                        } catch (_: Exception) {
                            showSource = true
                            feedback.show(RadarNotice.SourceFailed)
                        }
                    },
                    modifier = Modifier.weight(1f, fill = false), contentPadding = PaddingValues(0.dp)
                ) {
                    Text("Abrir documento", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.width(7.dp))
                    CatalogIcon(CatalogSymbol.Forward, Color.White, Modifier.size(18.dp).rotate(-45f))
                }
                IconButton(onClick = { showSource = !showSource }, modifier = Modifier.semantics {
                    contentDescription = if (showSource) "Ocultar dados da fonte" else "Ver dados da fonte"
                }) {
                    Canvas(Modifier.size(20.dp)) {
                        drawCircle(Color.White, radius = size.width * .45f, style = Stroke(1.8.dp.toPx()))
                        drawCircle(Color.White, 1.2.dp.toPx(), center - Offset(0f, 3.8.dp.toPx()))
                        drawLine(Color.White, center, center + Offset(0f, 4.dp.toPx()), 2.dp.toPx(), StrokeCap.Round)
                    }
                }
            }
            if (showSource) {
                SelectionContainer {
                    Column(
                        Modifier.fillMaxWidth().background(Color.White.copy(alpha = .12f),
                            RoundedCornerShape(14.dp)).padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        item.sourcePage?.let { Text("Página $it", fontWeight = FontWeight.Bold, color = Color.White, fontSize = 13.sp) }
                        item.sourceUrl?.let { Text(it, color = Color.White, fontSize = 13.sp, lineHeight = 18.sp) }
                        item.sourceSha?.let { Text("SHA-256: $it", color = Color.White, fontSize = 13.sp, lineHeight = 18.sp) }
                    }
                }
            }
        }
    }
}

@Composable
private fun StudyProgress(completed: Int, total: Int, status: String) {
    val palette = catalogPalette()
    val shape = RoundedCornerShape(22.dp)
    val percent = completed * 100 / maxOf(total, 1)
    val progress by animateFloatAsState(completed.toFloat() / maxOf(total, 1), label = "Progresso")
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
        Box(Modifier.fillMaxWidth().height(40.dp).background(AccessPetroleum))
        Column(
            Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp)
                .background(palette.card, shape).border(1.dp, palette.border, shape).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Seu progresso", Modifier.weight(1f), color = palette.ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                Text("$percent%", color = palette.accent, fontSize = 22.sp, lineHeight = 27.sp, fontWeight = FontWeight.Bold)
            }
            Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(palette.track)) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(progress.coerceIn(0f, 1f)).background(palette.accent, CircleShape))
            }
            val count = if (total == 1) "$completed de 1 tópico" else "$completed de $total tópicos"
            BoxWithConstraints(Modifier.fillMaxWidth()) {
                if (maxWidth < 290.dp || LocalDensity.current.fontScale > 1.12f || status.length > 15) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(count, color = palette.muted, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        RadarSyncStatus(status)
                    }
                } else {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(count, color = palette.muted, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        RadarSyncStatus(status)
                    }
                }
            }
        }
    }
}

@Composable
private fun StudySection(section: Section, done: Set<String>, onTopic: (String) -> Unit) {
    val palette = catalogPalette()
    Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp)) {
        HorizontalDivider(color = palette.border)
        Text(
            section.title, Modifier.padding(top = 20.dp, bottom = 6.dp).semantics { heading() },
            color = palette.ink, fontSize = 18.sp, lineHeight = 23.sp, fontWeight = FontWeight.Bold
        )
        section.topics.forEachIndexed { index, topic ->
            val checked = topic.id in done
            val pages = if (topic.pageStart == topic.pageEnd) "Página ${topic.pageStart}"
                else "Páginas ${topic.pageStart}–${topic.pageEnd}"
            if (index > 0) HorizontalDivider(Modifier.padding(start = 34.dp), color = palette.border)
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp)
                    .toggleable(value = checked, role = Role.Checkbox, onValueChange = { onTopic(topic.id) })
                    .padding(vertical = 13.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Canvas(Modifier.size(22.dp)) {
                    if (checked) {
                        drawCircle(palette.accent)
                        val join = Offset(size.width * .43f, size.height * .66f)
                        val stroke = 2.dp.toPx()
                        drawLine(palette.canvas, Offset(size.width * .26f, center.y), join, stroke, StrokeCap.Round)
                        drawLine(palette.canvas, join, Offset(size.width * .75f, size.height * .34f), stroke, StrokeCap.Round)
                    } else drawCircle(palette.muted, center.x - 1.dp.toPx(), style = Stroke(1.7.dp.toPx()))
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(topic.title, color = palette.ink, fontSize = 16.sp, lineHeight = 22.sp)
                    Text(pages, color = palette.muted, fontSize = 12.sp, lineHeight = 16.sp)
                }
            }
        }
    }
}
