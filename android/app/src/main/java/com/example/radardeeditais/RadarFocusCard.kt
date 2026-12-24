package com.example.radardeeditais

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val FocusInk = Color(0xFF17245A)
private val FocusBlue = Color(0xFF3150CB)
private val FocusViolet = Color(0xFF7256E8)
private val FocusLime = Color(0xFFDAF466)

@Composable
fun RadarFocusCard(entry: Opportunity, done: Set<String>, demo: Boolean, onOpen: () -> Unit) {
    val topics = entry.sections.flatMap { it.topics }
    val completed = topics.count { it.id in done }
    val progress = if (topics.isEmpty()) 0f else completed.toFloat() / topics.size
    val shape = RoundedCornerShape(26.dp)
    Column(
        Modifier.fillMaxWidth().shadow(5.dp, shape).clip(shape)
            .background(Brush.linearGradient(listOf(Color.White, Color(0xFFF3F0FF))))
            .border(1.dp, Color(0xFFE3E1F4), shape).clickable(role = Role.Button, onClick = onOpen)
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(if (demo) "EXEMPLO FICTIO" else "EM FOCO", color = FocusBlue, fontSize = 11.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(entry.title, color = FocusInk, fontSize = 21.sp, lineHeight = 25.sp, fontWeight = FontWeight.Bold)
                Text(entry.organization, color = Color(0xFF59658E), fontSize = 13.sp, lineHeight = 18.sp)
            }
            FocusIllustration()
        }
        if (entry.loaded && topics.isNotEmpty()) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Seu progresso", color = FocusInk, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Text("$completed de ${topics.size} tópicos", color = Color(0xFF59658E), fontSize = 12.sp)
            }
            LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(50)), color = FocusViolet, trackColor = Color(0xFFE0DFF3))
        } else {
            Text(if (entry.loaded) "Sem tópicos disponíveis" else "Abra para ver o conteúdo", color = Color(0xFF59658E), fontSize = 12.sp)
        }
        Text("Abrir estudo  →", color = FocusBlue, fontSize = 13.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun FocusIllustration() {
    Canvas(Modifier.size(76.dp, 84.dp)) {
        val w = size.width
        val h = size.height
        drawCircle(Color(0xFFE7E1FF), radius = w * .48f, center = Offset(w * .5f, h * .52f))
        rotate(-13f) {
            drawRoundRect(Color(0xFFB9ADF5), Offset(w * .23f, h * .13f), Size(w * .55f, h * .68f), CornerRadius(w * .10f))
            drawRoundRect(FocusBlue, Offset(w * .18f, h * .10f), Size(w * .55f, h * .68f), CornerRadius(w * .10f))
        }
        rotate(9f) {
            drawRoundRect(Color(0xFF4F3DB1), Offset(w * .27f, h * .19f), Size(w * .56f, h * .69f), CornerRadius(w * .10f))
            drawRoundRect(Brush.linearGradient(listOf(Color(0xFFAA9BFF), FocusViolet)), Offset(w * .23f, h * .15f), Size(w * .56f, h * .69f), CornerRadius(w * .10f))
            drawRoundRect(Color.White.copy(alpha = .88f), Offset(w * .34f, h * .29f), Size(w * .34f, h * .04f), CornerRadius(w * .02f))
            drawRoundRect(Color.White.copy(alpha = .55f), Offset(w * .34f, h * .39f), Size(w * .27f, h * .035f), CornerRadius(w * .02f))
            drawRoundRect(FocusLime, Offset(w * .58f, h * .61f), Size(w * .14f, h * .17f), CornerRadius(w * .04f))
        }
        drawCircle(FocusLime, radius = w * .065f, center = Offset(w * .87f, h * .16f))
    }
}
