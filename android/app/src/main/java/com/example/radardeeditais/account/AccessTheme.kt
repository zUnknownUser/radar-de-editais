package com.example.radardeeditais

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat

internal val AccessPetroleumLight = Color(0xFF063E44)
internal val AccessPetroleum: Color
    @Composable get() = if (isSystemInDarkTheme()) Color(0xFF04545B) else AccessPetroleumLight
internal val AccessMint = Color(0xFF94F5D1)
internal val AccessAvatar = Color(0xFFD9F2EA)
internal val AccessAction = Color(0xFF006B62)
internal val AccessScrim = Color(0xFF061C1F)

internal data class CatalogPalette(
    val canvas: Color,
    val card: Color,
    val border: Color,
    val tint: Color,
    val track: Color,
    val accent: Color,
    val ink: Color,
    val muted: Color
)

private val lightPalette = CatalogPalette(
    canvas = Color(0xFFF2F7F6), card = Color.White, border = Color(0xFFDBE8E6),
    tint = AccessAvatar, track = Color(0xFFDDEFEA), accent = AccessAction,
    ink = Color(0xFF142D30), muted = Color(0xFF4B6464)
)

private val darkPalette = CatalogPalette(
    canvas = Color(0xFF0E191B), card = Color(0xFF19292B), border = Color(0xFF304648),
    tint = Color(0xFF1B433F), track = Color(0xFF304D49), accent = Color(0xFF66E0BD),
    ink = Color(0xFFF5F8FA), muted = Color(0xFFC0D3D0)
)

@Composable
internal fun catalogPalette(): CatalogPalette = if (isSystemInDarkTheme()) darkPalette else lightPalette

private fun CatalogPalette.scheme(dark: Boolean): ColorScheme {
    val base = if (dark) darkColorScheme() else lightColorScheme()
    val onAccent = if (dark) AccessPetroleumLight else Color.White
    return base.copy(
        primary = accent, onPrimary = onAccent, primaryContainer = tint, onPrimaryContainer = ink,
        secondary = accent, onSecondary = onAccent, secondaryContainer = tint, onSecondaryContainer = ink,
        tertiary = accent, onTertiary = onAccent, tertiaryContainer = tint, onTertiaryContainer = ink,
        background = canvas, onBackground = ink, surface = card, onSurface = ink,
        surfaceVariant = canvas, onSurfaceVariant = muted, surfaceTint = accent,
        surfaceDim = canvas, surfaceBright = card,
        surfaceContainerLowest = canvas, surfaceContainerLow = card, surfaceContainer = card,
        surfaceContainerHigh = card, surfaceContainerHighest = tint,
        outline = muted, outlineVariant = border, scrim = AccessScrim,
        inversePrimary = if (dark) AccessAction else AccessMint,
        inverseSurface = ink, inverseOnSurface = card,
        error = if (dark) Color(0xFFFFA6A8) else Color(0xFFB31A2B)
    )
}

private val lightScheme = lightPalette.scheme(dark = false)
private val darkScheme = darkPalette.scheme(dark = true)

@Composable
internal fun accessColorScheme(): ColorScheme = if (isSystemInDarkTheme()) darkScheme else lightScheme

@Composable
internal fun AccessTheme(darkNavigation: Boolean = false, content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val view = LocalView.current
    DisposableEffect(view, dark, darkNavigation) {
        val window = view.context.findActivity()?.window
        val bars = window?.let { WindowCompat.getInsetsController(it, view) }
        val oldStatus = bars?.isAppearanceLightStatusBars
        val oldNavigation = bars?.isAppearanceLightNavigationBars
        bars?.isAppearanceLightStatusBars = false
        bars?.isAppearanceLightNavigationBars = !dark && !darkNavigation
        onDispose {
            if (bars != null && oldStatus != null && oldNavigation != null) {
                bars.isAppearanceLightStatusBars = oldStatus
                bars.isAppearanceLightNavigationBars = oldNavigation
            }
        }
    }
    MaterialTheme(colorScheme = accessColorScheme(), content = content)
}

@Composable
internal fun AccessBrand(modifier: Modifier = Modifier) {
    Row(
        modifier, verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        AccessMark()
        Text("Radar de Editais", Modifier.weight(1f), fontSize = 17.sp, color = Color.White, fontWeight = FontWeight.Bold)
    }
}

@Composable
internal fun AccessMark() {
    Canvas(Modifier.size(27.dp)) {
        val stroke = Stroke(1.5.dp.toPx())
        drawCircle(Color.White.copy(alpha = .5f), center.x - 1.dp.toPx(), style = stroke)
        drawCircle(Color.White.copy(alpha = .9f), center.x - 5.dp.toPx(), style = stroke)
        drawLine(Color.White, center, Offset(size.width * .85f, size.height * .15f), stroke.width)
        drawCircle(AccessMint, 3.dp.toPx())
    }
}
