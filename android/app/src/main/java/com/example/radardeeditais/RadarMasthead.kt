package com.example.radardeeditais

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

private val RadarLime = Color(0xFFD5F75B)
private val RadarInk = Color(0xFF181652)

@Composable
fun RadarMasthead(demo: Boolean) {
    val locale = remember { Locale.forLanguageTag("pt-BR") }
    val today = remember { Calendar.getInstance().apply { set(Calendar.HOUR_OF_DAY, 12); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) } }
    var dayOffset by remember { mutableIntStateOf(0) }
    val haptic = LocalHapticFeedback.current
    fun shift(days: Int) {
        if (days != 0) {
            dayOffset = (dayOffset + days).coerceIn(-3650, 3650)
            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        }
    }
    fun day(relative: Int): Calendar = (today.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, dayOffset + relative) }
    val month = SimpleDateFormat("MMMM 'de' yyyy", locale).format(day(0).time)
    val dateLabel = SimpleDateFormat("d 'de' MMMM", locale).format(day(0).time)
    Column(
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(bottomStart = 28.dp, bottomEnd = 28.dp))
            .background(Brush.linearGradient(listOf(Color(0xFF693DFC), Color(0xFF2721AD), Color(0xFF1A167E))))
            .padding(start = 20.dp, end = 20.dp, top = 22.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Canvas(Modifier.size(30.dp)) {
                val c = Offset(size.width / 2, size.height / 2)
                drawCircle(Color.White.copy(alpha = .35f), radius = size.minDimension * .48f, center = c, style = Stroke(1.2.dp.toPx()))
                drawCircle(Color.White.copy(alpha = .8f), radius = size.minDimension * .30f, center = c, style = Stroke(1.2.dp.toPx()))
                drawCircle(RadarLime, radius = 3.dp.toPx(), center = c)
                drawLine(Color.White, c, Offset(size.width * .86f, size.height * .15f), 1.3.dp.toPx())
            }
            Column {
                Text("Radar de Editais", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text(if (demo) "Exemplos fictícios" else "Catálogo publicado", color = Color.White.copy(alpha = .72f), fontSize = 11.sp)
            }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Prazos da semana", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 18.sp)
            Text(month.replaceFirstChar { it.uppercase(locale) }, color = Color.White.copy(alpha = .85f), fontSize = 12.sp)
        }
        Box(
            Modifier.fillMaxWidth().height(66.dp).pointerInput(Unit) {
                var distance = 0f
                detectHorizontalDragGestures(
                    onDragStart = { distance = 0f },
                    onHorizontalDrag = { change, amount -> distance += amount; change.consume() },
                    onDragEnd = { if (distance > 40f) shift(-1) else if (distance < -40f) shift(1) }
                )
            }
        ) {
            Canvas(Modifier.fillMaxSize()) {
                val arc = Path().apply {
                    moveTo(0f, size.height * .72f)
                    quadraticTo(size.width / 2f, -size.height * .18f, size.width, size.height * .72f)
                }
                drawPath(arc, Color.White.copy(alpha = .35f), style = Stroke(1.3.dp.toPx()))
            }
            Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
                for (relative in -2..2) {
                    val date = day(relative)
                    val fullDate = SimpleDateFormat("EEEE, d 'de' MMMM", locale).format(date.time)
                    val active = relative == 0
                    Box(
                        Modifier.weight(1f).height(52.dp)
                            .semantics { contentDescription = fullDate }
                            .selectable(selected = active, role = Role.Tab, onClick = { shift(relative) }),
                        contentAlignment = Alignment.Center
                    ) {
                        Box(
                            Modifier.size(42.dp).clip(CircleShape).background(if (active) RadarLime else Color.Transparent),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(date.get(Calendar.DAY_OF_MONTH).toString(), color = if (active) RadarInk else Color.White, fontSize = 15.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium)
                        }
                    }
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp))
                .background(Color.White.copy(alpha = .93f))
                .border(1.dp, Color.White.copy(alpha = .65f), RoundedCornerShape(18.dp))
                .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Canvas(Modifier.size(30.dp)) {
                val c = Offset(size.width / 2, size.height / 2)
                drawCircle(Color(0xFFE4DFFF), center = c)
                drawCircle(Color(0xFF4837C8), radius = size.minDimension * .29f, center = c, style = Stroke(1.5.dp.toPx()))
                drawLine(Color(0xFF4837C8), c, Offset(c.x, c.y - size.height * .17f), 1.5.dp.toPx())
                drawLine(Color(0xFF4837C8), c, Offset(c.x + size.width * .14f, c.y + size.height * .07f), 1.5.dp.toPx())
            }
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(dateLabel.replaceFirstChar { it.uppercase(locale) }, color = RadarInk, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                Text("Prazos ainda não integrados", color = Color(0xFF57527C), fontSize = 12.sp)
            }
        }
    }
}
