package com.example.radardeeditais

import androidx.activity.compose.BackHandler
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class TourStep(val artwork: Int, val title: String, val detail: AnnotatedString)

private val steps = listOf(
    TourStep(R.drawable.tour_search, "Encontre seu edital", buildAnnotatedString {
        append("Em ")
        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Buscar") }
        append(", pesquise por cargo, área ou órgão. Abra um edital e toque em ")
        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Abrir documento") }
        append(" para conferir os prazos.")
    }),
    TourStep(R.drawable.tour_save, "Salve seus favoritos", buildAnnotatedString {
        append("Toque no marcador de um edital. Para ver seus favoritos, abra ")
        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Buscar") }
        append(" e selecione ")
        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Salvos") }
        append(".")
    }),
    TourStep(R.drawable.tour_study, "Veja seu progresso", buildAnnotatedString {
        append("Na aba ")
        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Edital") }
        append(", marque os tópicos que já estudou. A barra de progresso mostra quanto você concluiu.")
    })
)

@Composable
internal fun AccountTour(onFinish: () -> Unit) {
    var page by rememberSaveable { mutableIntStateOf(0) }
    val scroll = rememberScrollState()
    val last = page == steps.lastIndex
    LaunchedEffect(page) { scroll.scrollTo(0) }
    BackHandler { if (page == 0) onFinish() else page-- }

    AccessTheme {
        val colors = MaterialTheme.colorScheme
        BoxWithConstraints(
            Modifier.fillMaxSize().background(AccessPetroleum)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
                .background(colors.surface)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))
        ) {
            val sheetHeight = (maxHeight * .46f).coerceIn(310.dp, 420.dp)
            val artHeight = if (LocalDensity.current.fontScale > 1.5f) 140.dp
                else maxOf(128.dp, maxHeight - sheetHeight - 56.dp)
            val contentHeight = maxOf(0.dp, maxHeight - artHeight - 56.dp)
            Column(
                Modifier.fillMaxWidth().background(AccessPetroleum)
                    .pointerInput(page) {
                        var distance = 0f
                        val threshold = 44.dp.toPx()
                        detectHorizontalDragGestures(
                            onDragStart = { distance = 0f },
                            onHorizontalDrag = { _, dx -> distance += dx },
                            onDragEnd = {
                                when {
                                    distance < -threshold && page < steps.lastIndex -> page++
                                    distance > threshold && page > 0 -> page--
                                }
                            }
                        )
                    }
                    .verticalScroll(scroll),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Row(
                    Modifier.widthIn(max = 520.dp).fillMaxWidth().padding(horizontal = 24.dp)
                        .padding(top = 8.dp).heightIn(min = 48.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    AccessBrand(Modifier.weight(1f))
                    if (!last) {
                        TextButton(
                            onClick = onFinish, contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)
                                .semantics { contentDescription = "Pular tutorial" }
                        ) {
                            Text("Pular", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        }
                    }
                }
                TourArtwork(page, artHeight)
                Box(
                    Modifier.fillMaxWidth().background(colors.surface, RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)),
                    contentAlignment = Alignment.TopCenter
                ) {
                    Column(
                        Modifier.widthIn(max = 520.dp).fillMaxWidth().heightIn(min = contentHeight)
                            .padding(start = 24.dp, end = 24.dp, top = 28.dp, bottom = 24.dp),
                        verticalArrangement = Arrangement.SpaceBetween
                    ) {
                        TourInstructions(page)
                        TourControls(
                            page = page,
                            onBack = { if (page > 0) page-- },
                            onNext = { if (page == steps.lastIndex) onFinish() else page++ }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun TourArtwork(page: Int, height: Dp) {
    Box(Modifier.fillMaxWidth().height(height), contentAlignment = Alignment.Center) {
        Canvas(Modifier.matchParentSize()) {
            val diameter = minOf(460.dp.toPx(), size.width * .84f, size.height - 10.dp.toPx())
            drawCircle(
                Brush.radialGradient(listOf(AccessMint.copy(alpha = .32f), AccessMint.copy(alpha = 0f)), radius = diameter * .57f),
                radius = diameter * .57f
            )
            for (scale in listOf(.35f, .5f)) {
                drawCircle(Color.White.copy(alpha = .1f), diameter * scale, style = Stroke(1.dp.toPx()))
            }
        }
        Crossfade(page, animationSpec = tween(220), label = "Ilustração") { current ->
            Image(
                painterResource(steps[current].artwork), contentDescription = null,
                modifier = Modifier.widthIn(max = 560.dp).heightIn(max = 460.dp).fillMaxSize().padding(vertical = 5.dp)
            )
        }
    }
}

@Composable
private fun TourInstructions(page: Int) {
    val colors = MaterialTheme.colorScheme
    val step = steps[page]
    val count = "${page + 1} de ${steps.size}"
    Column(
        Modifier.fillMaxWidth().padding(bottom = 28.dp).clearAndSetSemantics {
            liveRegion = LiveRegionMode.Polite
            heading()
            contentDescription = "$count. ${step.title}. ${step.detail.text}"
        }
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            steps.indices.forEach { i ->
                val width by animateDpAsState(if (i == page) 28.dp else 8.dp, tween(220), label = "Etapa")
                val color = if (i == page) colors.primary else catalogPalette().track
                Box(Modifier.width(width).height(6.dp).background(color, CircleShape))
                Spacer(Modifier.width(6.dp))
            }
            Text(
                count, Modifier.padding(start = 6.dp), color = colors.onSurfaceVariant,
                fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium
            )
        }
        Spacer(Modifier.height(22.dp))
        Crossfade(page, animationSpec = tween(220), label = "Instruções") { current ->
            val copy = steps[current]
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    buildAnnotatedString {
                        append(copy.title)
                        withStyle(SpanStyle(color = colors.primary)) { append(".") }
                    },
                    color = colors.onSurface, fontSize = 32.sp, lineHeight = 38.sp,
                    fontWeight = FontWeight.Bold, letterSpacing = (-.8).sp
                )
                Text(copy.detail, color = colors.onSurfaceVariant, fontSize = 17.sp, lineHeight = 25.sp)
            }
        }
    }
}

@Composable
private fun TourControls(page: Int, onBack: () -> Unit, onNext: () -> Unit) {
    val shape = RoundedCornerShape(16.dp)
    val accent = MaterialTheme.colorScheme.primary
    Row(
        Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (page > 0) {
            FilledIconButton(
                onClick = onBack, modifier = Modifier.size(56.dp).semantics { contentDescription = "Voltar à etapa anterior" },
                shape = shape, colors = IconButtonDefaults.filledIconButtonColors(containerColor = catalogPalette().tint)
            ) { TourArrow(accent, forward = false) }
        }
        Button(
            onClick = onNext, modifier = Modifier.weight(1f).heightIn(min = 56.dp),
            shape = shape, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
            colors = ButtonDefaults.buttonColors(containerColor = AccessAction, contentColor = Color.White)
        ) {
            Text(
                if (page == steps.lastIndex) "Explorar editais" else "Continuar",
                modifier = Modifier.weight(1f, fill = false), textAlign = TextAlign.Center,
                fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold
            )
            if (LocalDensity.current.fontScale <= 1.5f) {
                Spacer(Modifier.width(10.dp))
                TourArrow(Color.White, forward = true)
            }
        }
    }
}

@Composable
private fun TourArrow(color: Color, forward: Boolean) {
    Canvas(Modifier.size(22.dp)) {
        val dx = 7.5.dp.toPx() * (if (forward) 1 else -1)
        val tip = center + Offset(dx, 0f)
        val stroke = 2.dp.toPx()
        drawLine(color, center - Offset(dx, 0f), tip, stroke, StrokeCap.Round)
        for (dy in listOf(-6.dp.toPx(), 6.dp.toPx())) {
            drawLine(color, tip, tip + Offset(-.8f * dx, dy), stroke, StrokeCap.Round)
        }
    }
}
