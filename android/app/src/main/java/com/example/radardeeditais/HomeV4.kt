package com.example.radardeeditais

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val V4Blue = Color(0xFF293BC4)
private val V4Ink = Color(0xFF141A33)
private val V4Muted = Color(0xFF5E667A)
private val V4Paper = Color(0xFFF7F7F2)
private val V4Lime = Color(0xFFD6F561)
private val V4Border = Color(0xFFD9DBDF)

@Composable
fun HomeV4(entries: List<Opportunity>, focus: Opportunity?, favorites: Set<String>, done: Set<String>, query: String, onQuery: (String) -> Unit, favoritesOnly: Boolean, onFilter: () -> Unit, onOpen: (String) -> Unit, onFavorite: (String) -> Unit, modifier: Modifier = Modifier, demo: Boolean = true, loading: Boolean = false, error: String? = null, hasMore: Boolean = false, onRetry: () -> Unit = {}, onMore: () -> Unit = {}) {
    LazyColumn(modifier.fillMaxSize().background(V4Paper), contentPadding = PaddingValues(bottom = 32.dp)) {
        item { RadarMasthead(demo) }
        item { V4Search(query, onQuery, Modifier.padding(horizontal = 20.dp, vertical = 20.dp)) }
        if (query.isBlank() && !favoritesOnly && focus != null) {
            item {
                Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    V4Section("01", "Em foco")
                    RadarFocusCard(focus, done, demo) { onOpen(focus.id) }
                }
            }
        }
        item {
            Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 22.dp, bottom = 10.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    V4Section("02", if (favoritesOnly) "Favoritos" else "Explorar")
                    Spacer(Modifier.weight(1f))
                    TextButton(onClick = onFilter) { Text(if (favoritesOnly) "Todos" else "Favoritos", color = V4Blue, fontWeight = FontWeight.SemiBold) }
                }
                Text(if (demo) { if (entries.size == 1) "1 exemplo fict\u00edcio" else "${entries.size} exemplos fict\u00edcios" } else "${entries.size} carregado(s)" + if (favoritesOnly) " \u2022 entre os carregados" else "", color = V4Muted, fontSize = 12.sp)
            }
        }
        if (loading) item { Text("Carregando...", color = V4Muted, modifier = Modifier.padding(horizontal = 20.dp)) }
        if (error != null) item { Column(Modifier.padding(horizontal = 20.dp)) { Text(error, color = V4Muted); TextButton(onClick = onRetry) { Text("Tentar novamente") } } }
        if (entries.isEmpty() && !loading && error == null) {
            item { Text(if (favoritesOnly) "Nenhum favorito entre os carregados." else "Nenhum resultado encontrado.", color = V4Muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 20.dp)) }
        }
        items(entries, key = { it.id }) { entry ->
            V4CatalogRow(entry, entry.id in favorites, { onOpen(entry.id) }, { onFavorite(entry.id) }, Modifier.padding(horizontal = 20.dp, vertical = 5.dp))
        }
        if (!demo && hasMore && !loading) item { TextButton(onClick = onMore, modifier = Modifier.padding(horizontal = 20.dp)) { Text("Carregar mais") } }
    }
}

@Composable
private fun V4Masthead(demo: Boolean) {
    Column(Modifier.fillMaxWidth().background(V4Blue).padding(24.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
        Text("CADERNO DE ESTUDOS", color = V4Lime, fontSize = 10.sp, letterSpacing = 1.5.sp, fontWeight = FontWeight.Bold)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            Text("Estudo com\nclareza.", modifier = Modifier.weight(1f), color = Color.White, fontSize = 32.sp, lineHeight = 36.sp, fontWeight = FontWeight.Bold)
            Canvas(Modifier.size(78.dp)) {
                val c = Offset(size.width / 2, size.height / 2)
                val line = Color.White.copy(alpha = .35f)
                drawCircle(line, radius = size.minDimension / 2, style = Stroke(1.dp.toPx()))
                drawCircle(line, radius = size.minDimension * .29f, style = Stroke(1.dp.toPx()))
                drawLine(line, Offset(c.x, 0f), Offset(c.x, size.height), 1.dp.toPx())
                drawLine(line, Offset(0f, c.y), Offset(size.width, c.y), 1.dp.toPx())
                drawCircle(V4Lime, radius = 4.dp.toPx(), center = c)
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = .3f)))
        Text(if (demo) "Exemplos fict\u00edcios \u2022 sem fonte oficial" else "Cat\u00e1logo publicado \u2022 consulte a fonte", color = Color.White.copy(alpha = .85f), fontSize = 12.sp)
    }
}

@Composable
private fun V4Section(number: String, title: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(number, color = V4Blue, fontSize = 11.sp, fontWeight = FontWeight.Bold)
        Text(title, color = V4Ink, fontSize = 20.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun V4Search(query: String, onQuery: (String) -> Unit, modifier: Modifier = Modifier) {
    BasicTextField(value = query, onValueChange = onQuery, singleLine = true, textStyle = TextStyle(color = V4Ink, fontSize = 15.sp), cursorBrush = SolidColor(V4Blue), modifier = modifier.fillMaxWidth().semantics { contentDescription = "Buscar editais" }, decorationBox = { inner ->
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color.White).border(1.dp, V4Border, RoundedCornerShape(12.dp)).padding(horizontal = 16.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Canvas(Modifier.size(18.dp)) {
                drawCircle(V4Blue, radius = size.minDimension * .3f, center = Offset(size.width * .4f, size.height * .4f), style = Stroke(1.8.dp.toPx()))
                drawLine(V4Blue, Offset(size.width * .62f, size.height * .62f), Offset(size.width * .9f, size.height * .9f), 1.8.dp.toPx())
            }
            Box(Modifier.weight(1f)) {
                if (query.isEmpty()) Text("Buscar cargo, \u00e1rea ou \u00f3rg\u00e3o", color = V4Muted, fontSize = 15.sp)
                inner()
            }
        }
    })
}

@Composable
private fun V4StudyCard(entry: Opportunity, done: Set<String>, onOpen: () -> Unit) {
    val topics = entry.sections.flatMap { it.topics }
    val completed = topics.count { it.id in done }
    val progress = if (topics.isEmpty()) 0f else completed.toFloat() / topics.size
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color.White).border(1.dp, V4Border, RoundedCornerShape(12.dp)).clickable(onClick = onOpen).padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("EXEMPLO EM FOCO", color = V4Blue, fontSize = 10.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold)
            Text(entry.area.uppercase(), color = V4Blue, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
        }
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(entry.title, color = V4Ink, fontSize = 20.sp, lineHeight = 24.sp, fontWeight = FontWeight.Bold)
            Text(entry.organization, color = V4Muted, fontSize = 14.sp)
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Seu progresso", color = V4Ink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            Text("$completed de ${topics.size} t\u00f3picos", color = V4Muted, fontSize = 12.sp)
        }
        LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth().height(4.dp), color = V4Blue, trackColor = V4Border)
        Text("Abrir estudo", color = V4Blue, fontSize = 12.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun V4CatalogRow(entry: Opportunity, saved: Boolean, onOpen: () -> Unit, onFavorite: () -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color.White).border(1.dp, V4Border, RoundedCornerShape(12.dp)).clickable(onClick = onOpen).padding(start = 16.dp, top = 16.dp, bottom = 16.dp, end = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
        Box(Modifier.width(4.dp).height(64.dp).background(V4Lime))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(entry.area.uppercase(), color = V4Blue, fontSize = 10.sp, letterSpacing = .8.sp, fontWeight = FontWeight.Bold)
            Text(entry.title, color = V4Ink, fontSize = 16.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold)
            Text(entry.organization, color = V4Muted, fontSize = 13.sp)
            Text(if (entry.loaded) "${entry.sections.sumOf { it.topics.size }} t\u00f3picos" else "Ver conte\u00fado", color = V4Muted, fontSize = 12.sp)
        }
        TextButton(onClick = onFavorite) {
            Text(if (saved) "Salvo" else "Salvar", color = V4Blue, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}
