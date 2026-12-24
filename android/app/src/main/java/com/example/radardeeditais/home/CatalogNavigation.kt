package com.example.radardeeditais

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs

internal enum class CatalogTab(val label: String, val symbol: CatalogSymbol) {
    Radar("Radar", CatalogSymbol.Radar),
    Search("Buscar", CatalogSymbol.Search),
    Detail("Edital", CatalogSymbol.Book)
}

@Composable
internal fun CatalogNavigation(tab: CatalogTab, onSelect: (CatalogTab) -> Unit) {
    val palette = catalogPalette()
    // Compose applies the system motion duration scale, including disabled animations.
    val position by animateFloatAsState(tab.ordinal.toFloat(), tween(280), label = "Aba selecionada")
    BoxWithConstraints(
        Modifier.fillMaxWidth().background(palette.card)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)),
        contentAlignment = Alignment.TopCenter
    ) {
        val rowWidth = minOf(maxWidth, 560.dp)
        val slot = rowWidth / CatalogTab.entries.size
        // Anchor both the button and the cutout to the same animated tab center.
        val centerX = slot * (position + .5f)
        val start = (maxWidth - rowWidth) / 2
        // Dip slightly in transit, then lift the active icon into its resting position.
        val dip = 7.dp * (1f - abs(position - tab.ordinal) * 2f).let { (1f - abs(it)).coerceIn(0f, 1f) }
        Canvas(Modifier.matchParentSize()) {
            val logicalX = (start + centerX).toPx()
            val x = if (layoutDirection == LayoutDirection.Rtl) size.width - logicalX else logicalX
            val y = 26.dp.toPx()
            val width = minOf(52.dp.toPx(), slot.toPx() / 2)
            val depth = (36.dp + dip).toPx()
            val edge = Path().apply {
                moveTo(0f, y)
                lineTo(x - width, y)
                cubicTo(x - width * .58f, y, x - width * .68f, y + depth, x, y + depth)
                cubicTo(x + width * .68f, y + depth, x + width * .58f, y, x + width, y)
                lineTo(size.width, y)
            }
            drawRect(palette.canvas)
            val surface = Path().apply {
                addPath(edge)
                lineTo(size.width, size.height)
                lineTo(0f, size.height)
                close()
            }
            drawPath(surface, palette.card)
            drawPath(edge, palette.border, style = Stroke(1.dp.toPx()))
        }
        Row(Modifier.width(rowWidth).selectableGroup()) {
            CatalogTab.entries.forEach { item ->
                val active = item == tab
                val tint = if (active) palette.accent else palette.muted
                Column(
                    Modifier.weight(1f).selectable(selected = active, role = Role.Tab) { onSelect(item) }
                        .padding(top = 34.dp, bottom = 9.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    val distance = abs(position - item.ordinal) * slot.value
                    CatalogIcon(item.symbol, palette.muted.copy(alpha = (distance / 42f).coerceIn(0f, 1f)))
                    Spacer(Modifier.height(9.dp))
                    Text(item.label, fontSize = 12.sp, lineHeight = 16.sp,
                        color = tint, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        Box(
            Modifier.align(Alignment.TopStart).offset(x = start + centerX - 26.dp, y = 4.dp + dip)
                .size(52.dp).shadow(5.dp, CircleShape).background(AccessAction, CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Crossfade(targetState = tab.symbol, animationSpec = tween(160), label = "Ícone da aba") {
                CatalogIcon(it, Color.White, Modifier.size(24.dp))
            }
        }
    }
}

internal enum class CatalogSymbol { Radar, Search, Book, Bookmark, Saved, Forward, Back, Clear, Person, Chevron }

@Composable
internal fun CatalogIcon(symbol: CatalogSymbol, tint: Color, modifier: Modifier = Modifier.size(22.dp)) {
    Canvas(modifier) {
        scale(size.minDimension / 24f, pivot = Offset.Zero) {
            val stroke = Stroke(1.85f, cap = StrokeCap.Round, join = StrokeJoin.Round)
            fun segment(x: Float, y: Float, endX: Float, endY: Float) {
                drawLine(tint, Offset(x, y), Offset(endX, endY), stroke.width, StrokeCap.Round)
            }
            when (symbol) {
                CatalogSymbol.Radar -> {
                    for (radius in listOf(5.7f, 10f)) {
                        val origin = Offset(12f - radius, 10.5f - radius)
                        val bounds = Size(2 * radius, 2 * radius)
                        drawArc(tint, -42f, 84f, false, origin, bounds, style = stroke)
                        drawArc(tint, 138f, 84f, false, origin, bounds, style = stroke)
                    }
                    drawCircle(tint, 2.25f, Offset(12f, 10.5f))
                    segment(12f, 12f, 12f, 21f)
                }
                CatalogSymbol.Search -> {
                    drawCircle(tint, 7.5f, Offset(10.5f, 10.5f), style = stroke)
                    segment(16f, 16f, 21f, 21f)
                }
                CatalogSymbol.Book -> {
                    val pages = Path().apply {
                        moveTo(12f, 5.5f)
                        quadraticTo(7f, 2.7f, 2f, 4.5f)
                        lineTo(2f, 19f)
                        quadraticTo(7f, 17.2f, 12f, 20.2f)
                        quadraticTo(17f, 17.2f, 22f, 19f)
                        lineTo(22f, 4.5f)
                        quadraticTo(17f, 2.7f, 12f, 5.5f)
                        close()
                    }
                    drawPath(pages, tint, style = stroke)
                    segment(12f, 6f, 12f, 20f)
                }
                CatalogSymbol.Bookmark, CatalogSymbol.Saved -> {
                    val mark = Path().apply {
                        moveTo(5f, 21f)
                        lineTo(5f, 5f)
                        quadraticTo(5f, 3f, 7f, 3f)
                        lineTo(17f, 3f)
                        quadraticTo(19f, 3f, 19f, 5f)
                        lineTo(19f, 21f)
                        lineTo(12f, 16.5f)
                        close()
                    }
                    if (symbol == CatalogSymbol.Saved) drawPath(mark, tint)
                    drawPath(mark, tint, style = stroke)
                }
                CatalogSymbol.Forward -> {
                    segment(3f, 12f, 20f, 12f)
                    segment(14f, 6f, 20f, 12f)
                    segment(14f, 18f, 20f, 12f)
                }
                CatalogSymbol.Back -> {
                    segment(4f, 12f, 21f, 12f)
                    segment(10f, 6f, 4f, 12f)
                    segment(10f, 18f, 4f, 12f)
                }
                CatalogSymbol.Chevron -> {
                    segment(9f, 6f, 15f, 12f)
                    segment(9f, 18f, 15f, 12f)
                }
                CatalogSymbol.Clear -> {
                    segment(6f, 6f, 18f, 18f)
                    segment(18f, 6f, 6f, 18f)
                }
                CatalogSymbol.Person -> {
                    drawCircle(tint, 4f, Offset(12f, 7.5f), style = stroke)
                    val shoulders = Path().apply {
                        moveTo(4f, 20.5f)
                        cubicTo(4f, 12f, 20f, 12f, 20f, 20.5f)
                    }
                    drawPath(shoulders, tint, style = stroke)
                }
            }
        }
    }
}
