package com.example.radardeeditais

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val Night = Color(0xFF182044)
private val Muted = Color(0xFF68708C)
private val Blue = Color(0xFF304DE9)
private val Violet = Color(0xFF6540E5)
private val Lime = Color(0xFFD4F76B)
private val CanvasBg = Color(0xFFF5F6FC)

@Composable
fun HomeV3(entries: List<Opportunity>, focus: Opportunity?, favorites: Set<String>, done: Set<String>, query: String, onQuery: (String) -> Unit, favoritesOnly: Boolean, onFilter: () -> Unit, onOpen: (String) -> Unit, onFavorite: (String) -> Unit, modifier: Modifier = Modifier) {
    LazyColumn(modifier.fillMaxSize().background(CanvasBg), contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { BrandHeader() }
        item { SearchField(query, onQuery) }
        if (query.isBlank() && !favoritesOnly && focus != null) item { FocusCard(focus, done, onOpen) }
        item { ListHeading(favoritesOnly, onFilter) }
        if (entries.isEmpty()) item { EmptyResults() }
        items(entries, key = { it.id }) { entry -> EntryCard(entry, entry.id in favorites, onOpen, onFavorite) }
        item { Text("Pr\u00e9via com dados fict\u00edcios, sem fonte oficial.", color = Muted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.padding(top = 4.dp)) }
    }
}

@Composable
private fun BrandHeader() {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(Brush.linearGradient(listOf(Blue, Violet))), contentAlignment = Alignment.Center) {
                Canvas(Modifier.size(28.dp)) {
                    val c = Offset(size.width * .46f, size.height * .54f)
                    drawCircle(Color.White.copy(alpha = .8f), size.minDimension * .38f, c, style = Stroke(1.6.dp.toPx()))
                    drawCircle(Color.White.copy(alpha = .8f), size.minDimension * .23f, c, style = Stroke(1.6.dp.toPx()))
                    drawCircle(Lime, size.minDimension * .07f, c)
                    drawLine(Lime, c, Offset(size.width * .88f, size.height * .12f), 2.dp.toPx(), cap = StrokeCap.Round)
                }
            }
            Column {
                Text("Radar de Editais", color = Night, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 22.sp)
                Text("Seu estudo, em movimento", color = Muted, fontSize = 12.sp)
            }
        }
        Text("PR\u00c9VIA", color = Violet, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = .5.sp, modifier = Modifier.clip(CircleShape).background(Color(0xFFEAE7FF)).padding(horizontal = 10.dp, vertical = 7.dp))
    }
}

@Composable
private fun SearchField(query: String, onQuery: (String) -> Unit) {
    BasicTextField(value = query, onValueChange = onQuery, singleLine = true, textStyle = TextStyle(color = Night, fontSize = 15.sp), cursorBrush = SolidColor(Blue), modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Buscar cargo, \u00e1rea ou \u00f3rg\u00e3o" }, decorationBox = { inner ->
        Row(Modifier.fillMaxWidth().heightIn(min = 54.dp).clip(RoundedCornerShape(16.dp)).background(Color.White).border(1.dp, Color(0xFFE4E7F2), RoundedCornerShape(16.dp)).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Canvas(Modifier.size(20.dp)) {
                drawCircle(Blue, radius = size.minDimension * .27f, center = Offset(size.width * .4f, size.height * .4f), style = Stroke(1.8.dp.toPx()))
                drawLine(Blue, Offset(size.width * .59f, size.height * .59f), Offset(size.width * .86f, size.height * .86f), 1.8.dp.toPx(), cap = StrokeCap.Round)
            }
            Box(Modifier.weight(1f)) {
                if (query.isEmpty()) Text("Buscar cargo, \u00e1rea ou \u00f3rg\u00e3o", color = Muted, fontSize = 14.sp)
                inner()
            }
        }
    })
}

@Composable
private fun FocusCard(entry: Opportunity, done: Set<String>, onOpen: (String) -> Unit) {
    val topics = entry.sections.flatMap { it.topics }
    val completed = topics.count { it.id in done }
    val progress = if (topics.isEmpty()) 0f else completed.toFloat() / topics.size
    Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Edital em foco", color = Night, fontSize = 17.sp, fontWeight = FontWeight.ExtraBold)
            Text("EXEMPLO FICT\u00cdCIO", color = Muted, fontSize = 10.sp, fontWeight = FontWeight.Bold)
        }
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Brush.linearGradient(listOf(Color(0xFF244FEF), Color(0xFF5035D3), Color(0xFF6936CE)))).padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("SEU FOCO", color = Night, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = .6.sp, modifier = Modifier.clip(CircleShape).background(Lime).padding(horizontal = 10.dp, vertical = 5.dp))
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(entry.title, color = Color.White, fontSize = 23.sp, lineHeight = 26.sp, fontWeight = FontWeight.ExtraBold)
                    Text(entry.organization, color = Color(0xFFDEE3FF), fontSize = 12.sp, lineHeight = 16.sp)
                }
                DocumentArt(Modifier.size(86.dp))
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Seu progresso", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Text("$completed / ${topics.size} t\u00f3picos", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                repeat(8) { i -> Box(Modifier.weight(1f).height(6.dp).clip(CircleShape).background(if ((i + 1) / 8f <= progress) Lime else Color.White.copy(alpha = .22f))) }
            }
            Box(Modifier.fillMaxWidth().heightIn(min = 46.dp).clip(RoundedCornerShape(13.dp)).background(Color.White).clickable { onOpen(entry.id) }, contentAlignment = Alignment.Center) {
                Text("Ver conte\u00fado  \u2192", color = Blue, fontSize = 14.sp, fontWeight = FontWeight.ExtraBold)
            }
        }
    }
}

@Composable
private fun DocumentArt(modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val w = size.width
        val h = size.height
        val center = Offset(w * .53f, h * .48f)
        drawCircle(Color.White.copy(alpha = .2f), w * .45f, center, style = Stroke(1.dp.toPx()))
        drawCircle(Color.White.copy(alpha = .12f), w * .35f, center, style = Stroke(1.dp.toPx()))
        rotate(9f, center) {
            drawRoundRect(Color(0xFFBBB8FF), Offset(w * .28f, h * .18f), Size(w * .48f, h * .62f), CornerRadius(w * .08f))
            drawRoundRect(Color.White, Offset(w * .22f, h * .14f), Size(w * .48f, h * .62f), CornerRadius(w * .08f))
            drawRoundRect(Lime, Offset(w * .31f, h * .23f), Size(w * .2f, h * .07f), CornerRadius(w * .03f))
            for (y in listOf(.39f, .48f, .57f)) drawLine(Color(0xFF9A9BEA), Offset(w * .31f, h * y), Offset(w * .58f, h * y), 2.dp.toPx(), cap = StrokeCap.Round)
        }
        drawCircle(Lime, w * .13f, Offset(w * .78f, h * .74f))
        drawLine(Night, Offset(w * .72f, h * .74f), Offset(w * .77f, h * .79f), 2.dp.toPx(), cap = StrokeCap.Round)
        drawLine(Night, Offset(w * .77f, h * .79f), Offset(w * .85f, h * .69f), 2.dp.toPx(), cap = StrokeCap.Round)
        drawCircle(Lime, w * .035f, Offset(w * .86f, h * .18f))
        drawCircle(Color.White, w * .025f, Offset(w * .13f, h * .30f))
    }
}

@Composable
private fun ListHeading(favoritesOnly: Boolean, onFilter: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Column {
            Text(if (favoritesOnly) "Seus favoritos" else "Para acompanhar", color = Night, fontSize = 17.sp, fontWeight = FontWeight.ExtraBold)
            Text(if (favoritesOnly) "Salvos neste aparelho" else "Explore os exemplos", color = Muted, fontSize = 12.sp)
        }
        Box(Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).clickable { onFilter() }.padding(horizontal = 10.dp), contentAlignment = Alignment.Center) {
            Text(if (favoritesOnly) "Ver todos" else "Favoritos", color = Blue, fontWeight = FontWeight.Bold, fontSize = 13.sp)
        }
    }
}

@Composable
private fun EntryCard(entry: Opportunity, favorite: Boolean, onOpen: (String) -> Unit, onFavorite: (String) -> Unit) {
    val tech = entry.area == "Tecnologia"
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Color.White).border(1.dp, Color(0xFFE8EAF3), RoundedCornerShape(18.dp)).clickable { onOpen(entry.id) }.padding(start = 12.dp, top = 10.dp, bottom = 10.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
        Box(Modifier.size(48.dp).clip(RoundedCornerShape(14.dp)).background(if (tech) Color(0xFFE8EBFF) else Color(0xFFE8F8B7)), contentAlignment = Alignment.Center) {
            EntryGlyph(tech, Modifier.size(24.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(entry.organization, color = Muted, fontSize = 11.sp, lineHeight = 14.sp)
            Text(entry.title, color = Night, fontSize = 15.sp, lineHeight = 18.sp, fontWeight = FontWeight.ExtraBold)
            Text(entry.area, color = if (tech) Blue else Color(0xFF527419), fontSize = 11.sp, fontWeight = FontWeight.Bold)
        }
        Box(Modifier.size(48.dp).clip(RoundedCornerShape(14.dp)).clickable { onFavorite(entry.id) }.semantics { contentDescription = if (favorite) "Remover dos favoritos" else "Adicionar aos favoritos" }, contentAlignment = Alignment.Center) {
            Box(Modifier.size(36.dp).clip(RoundedCornerShape(12.dp)).background(if (favorite) Color(0xFFEEE9FF) else Color(0xFFF6F7FC)), contentAlignment = Alignment.Center) {
                Text(if (favorite) "\u2605" else "\u2606", color = if (favorite) Violet else Muted, fontSize = 22.sp, lineHeight = 24.sp)
            }
        }
    }
}

@Composable
private fun EntryGlyph(tech: Boolean, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val c = if (tech) Blue else Color(0xFF51751B)
        val w = size.width
        val h = size.height
        drawRoundRect(c, Offset(w * .17f, h * .13f), Size(w * .66f, h * .74f), CornerRadius(w * .12f), style = Stroke(1.8.dp.toPx()))
        if (tech) {
            drawLine(c, Offset(w * .3f, h * .38f), Offset(w * .7f, h * .38f), 1.8.dp.toPx(), cap = StrokeCap.Round)
            drawCircle(c, w * .045f, Offset(w * .34f, h * .59f))
            drawLine(c, Offset(w * .45f, h * .59f), Offset(w * .68f, h * .59f), 1.8.dp.toPx(), cap = StrokeCap.Round)
        } else {
            drawLine(c, Offset(w * .32f, h * .66f), Offset(w * .66f, h * .32f), 2.dp.toPx(), cap = StrokeCap.Round)
            drawLine(c, Offset(w * .32f, h * .66f), Offset(w * .31f, h * .42f), 2.dp.toPx(), cap = StrokeCap.Round)
            drawLine(c, Offset(w * .32f, h * .66f), Offset(w * .56f, h * .67f), 2.dp.toPx(), cap = StrokeCap.Round)
        }
    }
}

@Composable
private fun EmptyResults() {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Color.White).padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("Nada por aqui ainda", color = Night, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        Text("Tente outra busca ou veja todos os exemplos.", color = Muted, fontSize = 13.sp, lineHeight = 19.sp)
    }
}

@Composable
fun DetailV3(opportunity: Opportunity, isFavorite: Boolean, done: Set<String>, onBack: () -> Unit, onFavorite: () -> Unit, onTopic: (String) -> Unit, modifier: Modifier = Modifier) {
    val uriHandler = androidx.compose.ui.platform.LocalUriHandler.current
    val topics = opportunity.sections.flatMap { it.topics }
    val completed = topics.count { it.id in done }
    val progress = if (topics.isEmpty()) 0f else completed.toFloat() / topics.size
    LazyColumn(modifier.fillMaxSize().background(CanvasBg), contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Box(Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(14.dp)).background(Color.White).clickable { onBack() }.padding(horizontal = 16.dp), contentAlignment = Alignment.Center) {
                    Text("\u2190  Voltar", color = Blue, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                }
                Box(Modifier.size(48.dp).clip(RoundedCornerShape(14.dp)).background(Color.White).clickable { onFavorite() }.semantics { contentDescription = if (isFavorite) "Remover dos favoritos" else "Adicionar aos favoritos" }, contentAlignment = Alignment.Center) {
                    Text(if (isFavorite) "\u2605" else "\u2606", color = Violet, fontSize = 24.sp)
                }
            }
        }
        item {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Color.White).border(1.dp, Color(0xFFE8EAF3), RoundedCornerShape(22.dp)).padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(opportunity.area.uppercase(), color = Violet, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = .7.sp, modifier = Modifier.clip(CircleShape).background(Color(0xFFEEEAFE)).padding(horizontal = 10.dp, vertical = 5.dp))
                Text(opportunity.title, color = Night, fontSize = 24.sp, lineHeight = 28.sp, fontWeight = FontWeight.ExtraBold)
                Text(opportunity.organization, color = Muted, fontSize = 14.sp)
                if (opportunity.sourceUrl == null) Text("Exemplo fict\u00edcio \u2022 sem fonte oficial", color = Muted, fontSize = 12.sp) else {
                    Text("Fonte: ${opportunity.sourceUrl}\nP\u00e1gina ${opportunity.sourcePage} \u2022 SHA-256 ${opportunity.sourceSha}", color = Muted, fontSize = 12.sp)
                    androidx.compose.material3.TextButton(onClick = { uriHandler.openUri(opportunity.sourceUrl) }) { Text("Abrir fonte") }
                }
            }
        }
        item {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Brush.linearGradient(listOf(Color(0xFF264FF0), Color(0xFF6638D5)))).padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column {
                        Text("SEU PROGRESSO", color = Color(0xFFD8DFFF), fontSize = 10.sp, letterSpacing = .7.sp, fontWeight = FontWeight.ExtraBold)
                        Text("$completed de ${topics.size} t\u00f3picos", color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                    }
                    Text("${(progress * 100).toInt()}%", color = Night, fontSize = 14.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.clip(CircleShape).background(Lime).padding(horizontal = 10.dp, vertical = 8.dp))
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    repeat(8) { i -> Box(Modifier.weight(1f).height(6.dp).clip(CircleShape).background(if ((i + 1) / 8f <= progress) Lime else Color.White.copy(alpha = .22f))) }
                }
                Text("Salvo neste dispositivo", color = Color(0xFFD8DFFF), fontSize = 12.sp)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("Edital verticalizado", color = Night, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                Text("Marque os t\u00f3picos que voc\u00ea j\u00e1 estudou", color = Muted, fontSize = 12.sp)
            }
        }
        items(opportunity.sections, key = { it.id.ifEmpty { it.title } }) { section ->
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Color.White).border(1.dp, Color(0xFFE8EAF3), RoundedCornerShape(20.dp)).padding(horizontal = 14.dp, vertical = 14.dp)) {
                Text(section.title, color = Night, fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(start = 6.dp, bottom = 5.dp))
                section.topics.forEach { topic ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(value = topic.id in done, role = Role.Checkbox, onValueChange = { onTopic(topic.id) }).semantics(mergeDescendants = true) { contentDescription = if (topic.pageStart <= 0) topic.title else if (topic.pageStart == topic.pageEnd) "${topic.title}, página ${topic.pageStart}" else "${topic.title}, páginas ${topic.pageStart} a ${topic.pageEnd}" }, verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.material3.Checkbox(checked = topic.id in done, onCheckedChange = null, colors = androidx.compose.material3.CheckboxDefaults.colors(checkedColor = Blue, uncheckedColor = Muted))
                        Column(Modifier.weight(1f)) { Text(topic.title, color = Night, fontSize = 14.sp, lineHeight = 19.sp); if (topic.pageStart > 0) Text(if (topic.pageStart == topic.pageEnd) "P\u00e1gina ${topic.pageStart}" else "P\u00e1ginas ${topic.pageStart}\u2013${topic.pageEnd}", color = Muted, fontSize = 12.sp) }
                    }
                }
            }
        }
    }
}
