package com.example.radardeeditais

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val Night = Color(0xFF171A35)
private val Violet = Color(0xFF5544DB)
private val Electric = Color(0xFF276FEF)
private val Lime = Color(0xFFD8F45B)
private val Mist = Color(0xFFF7F8FA)
private val Line = Color(0xFFDDE1E9)
private val Muted = Color(0xFF596276)

@Composable
fun HomeV2(entries: List<Opportunity>, focus: Opportunity?, favorites: Set<String>, done: Set<String>, query: String, onQuery: (String) -> Unit, favoritesOnly: Boolean, onFilter: () -> Unit, onOpen: (String) -> Unit, onFavorite: (String) -> Unit, modifier: Modifier = Modifier) {
    LazyColumn(modifier = modifier.fillMaxSize().background(Mist), contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item { BrandHeader() }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Seu radar de estudos", color = Night, fontSize = 28.sp, lineHeight = 32.sp, fontWeight = FontWeight.Bold)
                Text("Um passo de cada vez, com clareza.", color = Muted, style = MaterialTheme.typography.bodyMedium)
            }
        }
        if (focus != null) item { FocusCard(focus, done, onOpen) }
        item {
            OutlinedTextField(value = query, onValueChange = onQuery, modifier = Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text("Buscar cargo, \u00e1rea ou \u00f3rg\u00e3o", color = Muted) }, leadingIcon = { SearchGlyph() }, shape = RoundedCornerShape(16.dp), colors = OutlinedTextFieldDefaults.colors(unfocusedContainerColor = Color.White, focusedContainerColor = Color.White, unfocusedBorderColor = Line, focusedBorderColor = Violet, cursorColor = Violet))
        }
        item {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Column(Modifier.weight(1f)) {
                    Text("Explorar editais", color = Night, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Text("Dados fict\u00edcios nesta pr\u00e9via", color = Muted, style = MaterialTheme.typography.bodySmall)
                }
                FilterChip(selected = favoritesOnly, onClick = onFilter, label = { Text("Salvos") }, colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Lime, selectedLabelColor = Night))
            }
        }
        if (entries.isEmpty()) item { EmptyResults() }
        items(entries, key = { it.id }) { entry -> EntryCard(entry, entry.id in favorites, onOpen, onFavorite) }
    }
}

@Composable
private fun BrandHeader() {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(42.dp).clip(RoundedCornerShape(13.dp)).background(Electric), contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(25.dp)) {
                drawCircle(Color.White, radius = size.minDimension * .42f, style = Stroke(width = 1.8.dp.toPx()))
                drawCircle(Color.White.copy(alpha = .55f), radius = size.minDimension * .23f, style = Stroke(width = 1.4.dp.toPx()))
                drawCircle(Lime, radius = 3.dp.toPx(), center = Offset(size.width * .68f, size.height * .30f))
            }
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text("radar", color = Night, fontSize = 20.sp, lineHeight = 21.sp, fontWeight = FontWeight.Black)
            Text("DE EDITAIS", color = Muted, fontSize = 10.sp, letterSpacing = 1.4.sp, fontWeight = FontWeight.Bold)
        }
        Box(Modifier.clip(RoundedCornerShape(50)).background(Color(0xFFECE9FF)).padding(horizontal = 12.dp, vertical = 7.dp)) {
            Text("PR\u00c9VIA", color = Violet, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = .8.sp)
        }
    }
}

@Composable
private fun SearchGlyph() {
    Canvas(Modifier.size(20.dp)) {
        drawCircle(Muted, radius = size.minDimension * .27f, center = Offset(size.width * .42f, size.height * .42f), style = Stroke(width = 2.dp.toPx()))
        drawLine(Muted, Offset(size.width * .62f, size.height * .62f), Offset(size.width * .86f, size.height * .86f), strokeWidth = 2.dp.toPx(), cap = StrokeCap.Round)
    }
}

@Composable
private fun FocusCard(entry: Opportunity, done: Set<String>, onOpen: (String) -> Unit) {
    val topics = entry.sections.flatMap { it.topics }
    val completed = topics.count { it.id in done }
    val fraction = if (topics.isEmpty()) 0f else completed.toFloat() / topics.size
    Surface(shape = RoundedCornerShape(24.dp), color = Violet, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("EXEMPLO EM FOCO", color = Lime, fontSize = 10.sp, letterSpacing = 1.2.sp, fontWeight = FontWeight.Bold)
                    Text(entry.title, color = Color.White, fontSize = 22.sp, lineHeight = 26.sp, fontWeight = FontWeight.Bold)
                    Text("$completed de ${topics.size} t\u00f3picos estudados", color = Color.White.copy(alpha = .84f), style = MaterialTheme.typography.bodySmall)
                }
                RadarArt(Modifier.size(88.dp))
            }
            LinearProgressIndicator(progress = { fraction }, modifier = Modifier.fillMaxWidth().height(5.dp).clip(CircleShape), color = Lime, trackColor = Color.White.copy(alpha = .23f))
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Lime).clickable { onOpen(entry.id) }.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text(if (completed > 0) "Continuar estudo" else "Conhecer exemplo", color = Night, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelLarge)
                Text("\u2197", color = Night, fontSize = 20.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun RadarArt(modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val c = Offset(size.width / 2, size.height / 2)
        drawCircle(Color.White.copy(alpha = .14f), radius = size.minDimension * .45f, center = c)
        drawCircle(Color.White.copy(alpha = .6f), radius = size.minDimension * .39f, center = c, style = Stroke(width = 1.2.dp.toPx()))
        drawCircle(Color.White.copy(alpha = .45f), radius = size.minDimension * .25f, center = c, style = Stroke(width = 1.2.dp.toPx()))
        drawLine(Lime, c, Offset(size.width * .76f, size.height * .24f), strokeWidth = 3.dp.toPx(), cap = StrokeCap.Round)
        drawCircle(Lime, radius = 5.dp.toPx(), center = Offset(size.width * .76f, size.height * .24f))
        drawCircle(Color.White, radius = 4.dp.toPx(), center = c)
        drawCircle(Color(0xFF87B0FF), radius = 4.dp.toPx(), center = Offset(size.width * .17f, size.height * .67f))
    }
}

@Composable
private fun EntryCard(entry: Opportunity, saved: Boolean, onOpen: (String) -> Unit, onFavorite: (String) -> Unit) {
    Surface(shape = RoundedCornerShape(20.dp), color = Color.White, modifier = Modifier.fillMaxWidth().border(1.dp, Line, RoundedCornerShape(20.dp))) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).background(Color(0xFFE8EFFF)), contentAlignment = Alignment.Center) {
                    Text(entry.area.take(1).uppercase(), color = Electric, fontSize = 19.sp, fontWeight = FontWeight.Black)
                }
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(entry.area.uppercase(), color = Electric, fontSize = 10.sp, letterSpacing = .8.sp, fontWeight = FontWeight.Bold)
                    Text("EDI\u00c7\u00c3O DE EXEMPLO", color = Muted, fontSize = 10.sp, fontWeight = FontWeight.Medium)
                }
                IconButton(onClick = { onFavorite(entry.id) }, modifier = Modifier.semantics { contentDescription = if (saved) "Remover dos salvos" else "Salvar edital" }) {
                    Text(if (saved) "\u2605" else "\u2606", color = if (saved) Violet else Muted, fontSize = 28.sp)
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(entry.title, color = Night, fontSize = 19.sp, lineHeight = 23.sp, fontWeight = FontWeight.Bold)
                Text(entry.organization, color = Muted, style = MaterialTheme.typography.bodyMedium)
            }
            HorizontalDivider(color = Line)
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("${entry.sections.sumOf { it.topics.size }} t\u00f3picos", color = Muted, style = MaterialTheme.typography.labelMedium)
                TextButton(onClick = { onOpen(entry.id) }) { Text("Ver edital  \u2192", color = Violet, fontWeight = FontWeight.Bold) }
            }
        }
    }
}

@Composable
private fun EmptyResults() {
    Surface(shape = RoundedCornerShape(20.dp), color = Color.White, modifier = Modifier.fillMaxWidth().border(1.dp, Line, RoundedCornerShape(20.dp))) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Nenhum exemplo encontrado", color = Night, fontWeight = FontWeight.Bold)
            Text("Tente outra busca ou ajuste o filtro.", color = Muted, style = MaterialTheme.typography.bodyMedium)
        }
    }
}
