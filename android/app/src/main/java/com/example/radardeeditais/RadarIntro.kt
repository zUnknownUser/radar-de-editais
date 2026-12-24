package com.example.radardeeditais
import android.app.Activity
import android.content.Context
import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.os.PowerManager
import android.provider.Settings
import android.view.Surface
import android.view.TextureView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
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
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().then(if (seen) Modifier else Modifier.clearAndSetSemantics {})) { content() }
        if (!seen) RadarIntro(finish)
    }
}

@Composable
private fun RadarIntro(finish: () -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val view = LocalView.current
    DisposableEffect(view) {
        val controller = (context as? Activity)?.window?.let { WindowCompat.getInsetsController(it, view) }
        val oldStatus = controller?.isAppearanceLightStatusBars
        val oldNavigation = controller?.isAppearanceLightNavigationBars
        controller?.isAppearanceLightStatusBars = false
        controller?.isAppearanceLightNavigationBars = false
        onDispose {
            if (controller != null && oldStatus != null && oldNavigation != null) {
                controller.isAppearanceLightStatusBars = oldStatus
                controller.isAppearanceLightNavigationBars = oldNavigation
            }
        }
    }
    val currentFinish by rememberUpdatedState(finish)
    val lime = Color(0xFFDFF45A)
    val motionAllowed = remember {
        val scale = runCatching { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) }.getOrDefault(0f)
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        scale > 0f && !power.isPowerSaveMode
    }
    val videoId = remember { context.resources.getIdentifier("onboarding_radar_video", "raw", context.packageName) }
    var videoShown by remember { mutableStateOf(false) }
    val blue = if (videoShown) Color(0xFF2310A7) else Color(0xFF211BAD)
    val accessibility = remember(context) { context.getSystemService(Context.ACCESSIBILITY_SERVICE) as android.view.accessibility.AccessibilityManager }
    var accessibilityEnabled by remember(accessibility) { mutableStateOf(accessibility.isEnabled) }
    DisposableEffect(accessibility) {
        val listener = android.view.accessibility.AccessibilityManager.AccessibilityStateChangeListener { enabled -> accessibilityEnabled = enabled }
        accessibility.addAccessibilityStateChangeListener(listener)
        accessibilityEnabled = accessibility.isEnabled
        onDispose { accessibility.removeAccessibilityStateChangeListener(listener) }
    }
    LaunchedEffect(accessibilityEnabled) {
        if (!accessibilityEnabled) { delay(2500); if (!accessibility.isEnabled) currentFinish() }
    }
    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) currentFinish() }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }
    BackHandler { finish() }
    Column(Modifier.fillMaxSize().background(blue).windowInsetsPadding(WindowInsets.safeDrawing).pointerInput(Unit) { awaitPointerEventScope { while (true) { awaitPointerEvent(PointerEventPass.Final).changes.forEach { it.consume() } } } }.padding(horizontal = 24.dp, vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
            TextButton(onClick = finish) { Text("Pular", color = Color.White) }
        }
        Spacer(Modifier.weight(1f))
        Box(Modifier.widthIn(max = 380.dp).fillMaxWidth().aspectRatio(1f)) {
            Image(painterResource(R.drawable.onboarding_radar), contentDescription = null, modifier = Modifier.fillMaxSize())
            if (motionAllowed && videoId != 0) SilentIntroVideo(videoId) { videoShown = it }
        }
        Text("Radar de Editais", color = Color.White, style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(12.dp))
        Text("Encontre oportunidades e organize seu estudo.", color = Color.White, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center)
        Spacer(Modifier.weight(1f))
        Button(onClick = finish, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), shape = RoundedCornerShape(50), colors = ButtonDefaults.buttonColors(containerColor = lime, contentColor = blue)) {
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
