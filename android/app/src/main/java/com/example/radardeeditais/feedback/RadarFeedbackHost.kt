package com.example.radardeeditais

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay

@Composable
internal fun RadarFeedbackHost(content: @Composable () -> Unit) {
    val feedback = remember { RadarFeedback() }
    val item = feedback.current
    CompositionLocalProvider(LocalRadarFeedback provides feedback) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
            content()
            AnimatedContent(
                targetState = item?.takeUnless { it.isAlert },
                contentAlignment = Alignment.TopCenter,
                transitionSpec = {
                    (fadeIn(tween(180)) + slideInVertically(tween(180)) { -it / 6 }) togetherWith fadeOut(tween(100))
                },
                label = "Aviso"
            ) { visible ->
                if (visible != null) RadarToast(visible.notice) { feedback.dismiss(visible) }
            }
            if (item != null && item.isAlert) {
                RadarAlert(item.notice, onConfirm = { feedback.dismiss(item) })
            }
        }
    }
    val accessibility = LocalAccessibilityManager.current
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(item, owner) {
        if (item == null || item.isAlert) return@LaunchedEffect
        val duration = when (item.notice.tone) {
            NoticeTone.Success, NoticeTone.Info -> 3500L
            else -> 5500L
        }
        val timeout = accessibility?.calculateRecommendedTimeoutMillis(
            duration, containsIcons = true, containsText = true, containsControls = true
        ) ?: duration
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            delay(timeout)
            feedback.dismiss(item)
        }
    }
}

@Composable
private fun NoticeBadge(tone: NoticeTone, colors: CatalogPalette, compact: Boolean) {
    val dark = isSystemInDarkTheme()
    val (ink, background) = when (tone) {
        NoticeTone.Success -> if (dark) Color(0xFF64E7AF) to Color(0xFF183D38) else Color(0xFF087756) to Color(0xFFE2F8ED)
        NoticeTone.Error -> if (dark) Color(0xFFFF96A5) to Color(0xFF492936) else Color(0xFFBC354D) to Color(0xFFFFE9ED)
        NoticeTone.Warning -> if (dark) Color(0xFFFFD26E) to Color(0xFF40341F) else Color(0xFF915800) to Color(0xFFFFF2CF)
        NoticeTone.Info -> colors.accent to colors.tint
    }
    Canvas(Modifier.size(if (compact) 44.dp else 68.dp)) {
        val side = size.minDimension
        val r = side * .245f
        fun point(x: Float, y: Float) = center + Offset(x * r, y * r)
        val width = r * .18f
        val stroke = Stroke(width, cap = StrokeCap.Round, join = StrokeJoin.Round)
        drawCircle(background)
        drawCircle(ink.copy(alpha = .2f), side / 2 - .5.dp.toPx(), style = Stroke(1.dp.toPx()))
        drawCircle(ink, side * .052f, center + Offset(side * .34f, -side * .34f))
        if (tone == NoticeTone.Warning) {
            val triangle = Path().apply {
                moveTo(center.x, center.y - r)
                lineTo(center.x + r, center.y + r * .85f)
                lineTo(center.x - r, center.y + r * .85f)
                close()
            }
            drawPath(triangle, ink, style = stroke)
        } else {
            drawCircle(ink, r, style = stroke)
        }
        when (tone) {
            NoticeTone.Success -> {
                drawLine(ink, point(-.44f, 0f), point(-.10f, .32f), width, StrokeCap.Round)
                drawLine(ink, point(-.10f, .32f), point(.47f, -.33f), width, StrokeCap.Round)
            }
            NoticeTone.Info -> {
                drawCircle(ink, width * .62f, point(0f, -.43f))
                drawLine(ink, point(0f, -.05f), point(0f, .43f), width, StrokeCap.Round)
            }
            NoticeTone.Warning, NoticeTone.Error -> {
                val start = if (tone == NoticeTone.Warning) -.21f else -.45f
                drawLine(ink, point(0f, start), point(0f, .12f), width, StrokeCap.Round)
                drawCircle(ink, width * .62f, point(0f, .47f))
            }
        }
    }
}

@Composable
internal fun RadarAlert(notice: RadarNotice, onConfirm: () -> Unit, onAlternate: (() -> Unit)? = null) {
    Dialog(
        onDismissRequest = onConfirm,
        properties = DialogProperties(
            usePlatformDefaultWidth = false, dismissOnClickOutside = false, decorFitsSystemWindows = false
        )
    ) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect { window?.setDimAmount(0f) }
        Box(
            Modifier.fillMaxSize().background(AccessScrim.copy(alpha = .54f))
                .safeDrawingPadding().padding(24.dp),
            contentAlignment = Alignment.Center
        ) {
            RadarNoticeCard(notice, onConfirm, onAlternate)
        }
    }
}

@Composable
internal fun RadarNoticeCard(notice: RadarNotice, onConfirm: (() -> Unit)? = null, onAlternate: (() -> Unit)? = null) {
    val colors = catalogPalette()
    val shape = RoundedCornerShape(28.dp)
    Column(
        Modifier.widthIn(max = 352.dp).fillMaxWidth()
            .shadow(18.dp, shape).background(colors.card, shape)
            .verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        NoticeBadge(notice.tone, colors, compact = false)
        Spacer(Modifier.height(18.dp))
        Text(
            notice.title, Modifier.semantics { heading() }, fontWeight = FontWeight.Bold,
            fontSize = 23.sp, lineHeight = 28.sp, color = colors.ink, textAlign = TextAlign.Center
        )
        Spacer(Modifier.height(8.dp))
        Text(notice.message, fontSize = 16.sp, lineHeight = 23.sp, color = colors.muted, textAlign = TextAlign.Center)
        if (onConfirm != null && notice.button != null) {
            Spacer(Modifier.height(22.dp))
            Button(
                onClick = onConfirm, modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
                colors = ButtonDefaults.buttonColors(containerColor = AccessAction, contentColor = Color.White),
                shape = RoundedCornerShape(16.dp), contentPadding = PaddingValues(12.dp)
            ) {
                Text(notice.button, fontWeight = FontWeight.SemiBold, fontSize = 17.sp, lineHeight = 22.sp, textAlign = TextAlign.Center)
            }
        }
        if (onAlternate != null) {
            TextButton(onClick = onAlternate, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                Text("Usar outro e-mail", color = colors.accent, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun RadarToast(notice: RadarNotice, onClose: () -> Unit) {
    val colors = catalogPalette()
    val shape = RoundedCornerShape(22.dp)
    Row(
        Modifier.safeDrawingPadding().padding(horizontal = 16.dp, vertical = 10.dp)
            .widthIn(max = 440.dp).fillMaxWidth().shadow(12.dp, shape)
            .background(colors.card, shape).border(1.dp, colors.border, shape)
            .verticalScroll(rememberScrollState()).padding(start = 14.dp, end = 4.dp, top = 14.dp, bottom = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (LocalDensity.current.fontScale <= 1.5f) NoticeBadge(notice.tone, colors, compact = true)
        Column(
            Modifier.weight(1f).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
            verticalArrangement = Arrangement.spacedBy(3.dp)
        ) {
            Text(notice.title, color = colors.ink, fontSize = 16.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold)
            Text(notice.message, color = colors.muted, fontSize = 14.sp, lineHeight = 19.sp)
        }
        IconButton(onClick = onClose, modifier = Modifier.semantics { contentDescription = "Fechar aviso" }) {
            Canvas(Modifier.size(13.dp)) {
                val width = 1.8.dp.toPx()
                drawLine(colors.muted, Offset.Zero, Offset(size.width, size.height), width, StrokeCap.Round)
                drawLine(colors.muted, Offset(0f, size.height), Offset(size.width, 0f), width, StrokeCap.Round)
            }
        }
    }
}
