package com.example.radardeeditais

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.cos
import kotlin.math.sin

@Composable
internal fun RadarStudy(
    entry: Opportunity,
    done: Set<String>,
    saved: Boolean,
    loadingProgress: Boolean,
    onFavorite: () -> Unit,
    onOpen: () -> Unit
) {
    val total = entry.sections.sumOf { it.topics.size }
    val completed = entry.sections.sumOf { section -> section.topics.count { it.id in done } }
    val showDial = LocalDensity.current.fontScale <= 1.2f
    Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(top = 8.dp, bottom = 26.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Edital em foco", Modifier.weight(1f), color = AccessMint,
                fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
            SaveBookmark(entry, saved, onFavorite, onPetroleum = true)
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f)) {
                Text(entry.title, Modifier.semantics { heading() }, color = Color.White,
                    fontSize = 28.sp, lineHeight = 33.sp, fontWeight = FontWeight.Bold, letterSpacing = (-.65).sp)
                Text(entry.organization, Modifier.padding(top = 7.dp), color = Color.White.copy(alpha = .84f),
                    fontSize = 15.sp, lineHeight = 20.sp)
                if (loadingProgress) {
                    Text("Carregando…", Modifier.padding(top = 16.dp), color = Color.White.copy(alpha = .84f),
                        fontSize = 15.sp, lineHeight = 20.sp)
                } else if (total > 0) {
                    val count = if (total == 1) "$completed de 1 tópico" else "$completed de $total tópicos"
                    Text(if (showDial) count else "$count · ${completed * 100 / total}%",
                        Modifier.padding(top = 16.dp), color = Color.White,
                        fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium)
                }
            }
            if (showDial && loadingProgress) {
                Box(Modifier.size(110.dp).clearAndSetSemantics { }, contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(22.dp), color = AccessMint, strokeWidth = 2.dp)
                }
            } else if (showDial && total > 0) StudyDial(completed, total)
        }
        Spacer(Modifier.height(24.dp))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 54.dp).clip(RoundedCornerShape(14.dp))
                .background(AccessMint).clickable(role = Role.Button, onClick = onOpen)
                .padding(horizontal = 18.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                when {
                    completed == 0 -> "Abrir edital"
                    completed == total -> "Revisar edital"
                    else -> "Continuar estudo"
                },
                Modifier.weight(1f), color = AccessPetroleumLight, fontWeight = FontWeight.SemiBold,
                fontSize = 17.sp, lineHeight = 22.sp
            )
            CatalogIcon(CatalogSymbol.Forward, AccessPetroleumLight)
        }
    }
}

@Composable
private fun StudyDial(completed: Int, total: Int) {
    val sweep by animateFloatAsState(360f * completed / total, tween(240), label = "Progresso do edital")
    val percent = "${completed * 100 / total}%"
    Box(Modifier.size(110.dp).clearAndSetSemantics { contentDescription = "Progresso, $percent" },
        contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val unit = 1.dp.toPx()
            val radius = 46 * unit
            val line = Stroke(5 * unit, cap = StrokeCap.Round)
            drawCircle(AccessMint.copy(alpha = .10f), 89 * unit, style = Stroke(unit))
            drawCircle(AccessMint.copy(alpha = .15f), 66 * unit, style = Stroke(unit))
            drawCircle(AccessMint, 2.5f * unit, center + Offset(-40f, -52.5f) * unit)
            drawCircle(AccessMint.copy(alpha = .7f), 2 * unit, center + Offset(48f, 45f) * unit)
            drawCircle(Color.White.copy(alpha = .17f), radius, style = line)
            if (sweep > 0f) drawArc(AccessMint, -90f, sweep, false,
                center - Offset(radius, radius), Size(2 * radius, 2 * radius), style = line)
            repeat(48) { i ->
                val radians = i * Math.PI / 24
                val direction = Offset(cos(radians).toFloat(), sin(radians).toFloat()) * unit
                val inner = if (i % 4 == 0) 33f else 36f
                drawLine(AccessMint.copy(alpha = .53f), center + direction * inner, center + direction * 39f, unit)
            }
        }
        Text(percent, color = Color.White, fontSize = if (completed == total) 20.sp else 24.sp,
            lineHeight = 28.sp, letterSpacing = (-.8).sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
internal fun SaveBookmark(entry: Opportunity, saved: Boolean, onClick: () -> Unit, onPetroleum: Boolean = false) {
    val palette = catalogPalette()
    val tint = if (onPetroleum) {
        if (saved) AccessMint else Color.White
    } else if (saved) palette.accent else palette.muted
    IconButton(onClick = onClick, modifier = Modifier.offset(x = 10.dp).size(48.dp).semantics {
        contentDescription = if (saved) "Remover ${entry.title} dos salvos" else "Salvar ${entry.title}"
    }) {
        CatalogIcon(if (saved) CatalogSymbol.Saved else CatalogSymbol.Bookmark, tint)
    }
}
