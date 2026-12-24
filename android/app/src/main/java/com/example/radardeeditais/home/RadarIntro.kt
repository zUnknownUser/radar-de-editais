package com.example.radardeeditais
import android.content.Context
import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.os.PowerManager
import android.provider.Settings
import android.view.Surface
import android.view.TextureView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.delay

@Composable
fun RadarIntroGate(content: @Composable () -> Unit) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("radar_intro", Context.MODE_PRIVATE) }
    var seen by remember { mutableStateOf(prefs.getBoolean("seen_v1", false)) }
    val finish = {
        prefs.edit().putBoolean("seen_v1", true).apply()
        seen = true
    }
    if (seen) content() else AccessTheme(darkNavigation = true) { RadarIntro(finish) }
}

@Composable
private fun RadarIntro(finish: () -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val currentFinish by rememberUpdatedState(finish)
    val motionAllowed = remember {
        val scale = runCatching { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) }.getOrDefault(0f)
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        scale > 0f && !power.isPowerSaveMode
    }
    val videoId = remember { context.resources.getIdentifier("onboarding_radar_video", "raw", context.packageName) }
    var videoShown by remember { mutableStateOf(false) }
    val accessibility = remember(context) { context.getSystemService(Context.ACCESSIBILITY_SERVICE) as android.view.accessibility.AccessibilityManager }
    var accessibilityEnabled by remember(accessibility) { mutableStateOf(accessibility.isEnabled) }
    DisposableEffect(accessibility) {
        val listener = android.view.accessibility.AccessibilityManager.AccessibilityStateChangeListener { enabled -> accessibilityEnabled = enabled }
        accessibility.addAccessibilityStateChangeListener(listener)
        accessibilityEnabled = accessibility.isEnabled
        onDispose { accessibility.removeAccessibilityStateChangeListener(listener) }
    }
    var active by remember(owner) { mutableStateOf(owner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { source, _ ->
            active = source.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
        }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }
    LaunchedEffect(active, accessibilityEnabled) {
        if (active && !accessibilityEnabled) {
            delay(2500)
            if (active && !accessibility.isEnabled) currentFinish()
        }
    }
    BackHandler { finish() }
    Column(
        Modifier.fillMaxSize().background(AccessPetroleumLight).windowInsetsPadding(WindowInsets.safeDrawing)
            .padding(horizontal = 24.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
            TextButton(onClick = finish) { Text("Pular", color = Color.White) }
        }
        Spacer(Modifier.weight(1f))
        Box(Modifier.widthIn(max = 380.dp).fillMaxWidth().aspectRatio(1f)) {
            Image(painterResource(R.drawable.onboarding_radar), contentDescription = null, modifier = Modifier.fillMaxSize())
            if (active && motionAllowed && videoId != 0) {
                SilentIntroVideo(videoId) { videoShown = it }
                // Fade the outer 10% into the video's fixed background to hide compression seams.
                if (videoShown) Canvas(Modifier.matchParentSize()) {
                    if (size.minDimension > 0f) drawRect(
                        Brush.radialGradient(
                            .9f to AccessPetroleumLight.copy(alpha = 0f), 1f to AccessPetroleumLight,
                            radius = size.minDimension / 2f
                        )
                    )
                }
            }
        }
        Text("Radar de Editais", color = Color.White, style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(12.dp))
        Text("Encontre oportunidades e organize seu estudo.", color = Color.White, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center)
        Spacer(Modifier.weight(1f))
        Button(onClick = finish, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), shape = RoundedCornerShape(50), colors = ButtonDefaults.buttonColors(containerColor = AccessMint, contentColor = AccessPetroleumLight)) {
            Text("Come\u00e7ar", fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun SilentIntroVideo(resourceId: Int, onVideoShown: (Boolean) -> Unit) {
    var video by remember { mutableStateOf<IntroVideoView?>(null) }
    DisposableEffect(Unit) { onDispose { video?.releaseVideo() } }
    AndroidView(factory = { context -> IntroVideoView(context, resourceId, onVideoShown).also { video = it } }, modifier = Modifier.fillMaxSize())
}

private class IntroVideoView(context: Context, private val resourceId: Int, private val onVideoShown: (Boolean) -> Unit) : TextureView(context), TextureView.SurfaceTextureListener {
    private var shown = false
    private var player: MediaPlayer? = null
    private var output: Surface? = null
    init { isOpaque = false; surfaceTextureListener = this }
    override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
        releaseVideo()
        runCatching {
            val surface = Surface(texture)
            output = surface
            val media = MediaPlayer()
            player = media
            context.resources.openRawResourceFd(resourceId).use { fd ->
                requireNotNull(fd)
                media.setDataSource(fd.fileDescriptor, fd.startOffset, fd.length)
            }
            media.setSurface(surface)
            media.isLooping = true
            media.setVolume(0f, 0f)
            media.setOnPreparedListener { it.start() }
            media.setOnErrorListener { _, _, _ -> releaseVideo(); true }
            media.prepareAsync()
        }.onFailure { releaseVideo() }
    }
    override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) {}
    override fun onSurfaceTextureUpdated(texture: SurfaceTexture) {
        if (!shown) { shown = true; onVideoShown(true) }
    }
    override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean { releaseVideo(); return true }
    fun releaseVideo() {
        shown = false
        onVideoShown(false)
        player?.let { runCatching { it.release() } }
        player = null
        output?.release()
        output = null
    }
}
