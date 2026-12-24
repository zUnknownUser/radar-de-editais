package com.example.radardeeditais

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.FirebaseTooManyRequestsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthWeakPasswordException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

internal enum class AccessStep(val title: String, val subtitle: String? = null) {
    Login("Entrar", "Acompanhe seus editais e seu progresso."),
    Register("Criar conta", "Salve seus editais e organize seus estudos."),
    Recover("Recuperar senha")
}

internal enum class AccessRequest { Email, Google }

@Composable
internal fun EmailAuthScreen(
    auth: AccountGateway,
    onSignedIn: (AccountIdentity) -> Unit
) {
    var step by rememberSaveable { mutableStateOf(AccessStep.Login) }
    var email by rememberSaveable { mutableStateOf("") }
    var request by remember { mutableStateOf<AccessRequest?>(null) }
    var resetSent by rememberSaveable { mutableStateOf(false) }
    val feedback = LocalRadarFeedback.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    fun navigate(next: AccessStep) {
        feedback.clear()
        step = next
    }

    fun authenticate(method: AccessRequest, password: String = "") {
        if (request != null) return
        request = method
        feedback.clear()
        email = email.trim()
        scope.launch {
            try {
                when {
                    method == AccessRequest.Google -> {
                        val activity = checkNotNull(context.findActivity())
                        onSignedIn(auth.signIn(activity))
                    }
                    step == AccessStep.Register -> onSignedIn(auth.registerEmail(email, password))
                    step == AccessStep.Login -> onSignedIn(auth.signInEmail(email, password))
                    step == AccessStep.Recover -> {
                        try {
                            auth.resetPassword(email)
                        } catch (_: FirebaseAuthInvalidUserException) {
                            // Use the same confirmation for an unknown or disabled account.
                        }
                        resetSent = true
                    }
                    else -> return@launch
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: GetCredentialCancellationException) {
                // Dismissing the account picker simply returns to the form.
            } catch (_: FirebaseNetworkException) {
                feedback.show(RadarNotice.AuthNetwork)
            } catch (_: FirebaseTooManyRequestsException) {
                feedback.show(RadarNotice.TooManyAttempts)
            } catch (_: FirebaseAuthWeakPasswordException) {
                feedback.show(RadarNotice.WeakPassword)
            } catch (_: Exception) {
                val notice = when {
                    method == AccessRequest.Google -> RadarNotice.GoogleFailed
                    step == AccessStep.Register -> RadarNotice.RegisterFailed
                    step == AccessStep.Recover -> RadarNotice.ResetFailed
                    else -> RadarNotice.LoginFailed
                }
                feedback.show(notice)
            } finally {
                request = null
            }
        }
    }

    if (resetSent) {
        RadarAlert(
            notice = RadarNotice.ResetSent,
            onConfirm = { resetSent = false; navigate(AccessStep.Login) },
            onAlternate = { resetSent = false; email = "" }
        )
    }
    BackHandler(enabled = request != null || step != AccessStep.Login) {
        if (request == null) navigate(AccessStep.Login)
    }
    val focus = LocalFocusManager.current
    AccessPage(step.title, step.subtitle) {
        key(step) {
            EmailAuthForm(
                step = step, email = email, request = request,
                googleAvailable = auth.googleAvailable,
                onEmailChange = { email = it },
                onNavigate = { focus.clearFocus(); navigate(it) },
                onSubmit = { method, password ->
                    focus.clearFocus()
                    authenticate(method, password)
                }
            )
        }
    }
}

@Composable
internal fun AccessUnavailable() {
    AccessTheme(darkNavigation = true) {
        Box(
            Modifier.fillMaxSize().background(AccessPetroleum).safeDrawingPadding().padding(24.dp),
            contentAlignment = Alignment.Center
        ) { RadarNoticeCard(RadarNotice.AccessUnavailable) }
    }
}

@Composable
private fun AccessPage(
    title: String,
    subtitle: String?,
    content: @Composable () -> Unit
) {
    AccessTheme {
        val colors = MaterialTheme.colorScheme
        val scroll = rememberScrollState()
        LaunchedEffect(title) { scroll.scrollTo(0) }
        Column(
            Modifier.fillMaxSize().background(AccessPetroleum)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
                .background(colors.surface)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))
                .verticalScroll(scroll)
        ) {
            Box(Modifier.fillMaxWidth().background(AccessPetroleum), contentAlignment = Alignment.Center) {
                AccessHeader(title, subtitle)
            }
            Box(Modifier.fillMaxWidth().background(AccessPetroleum)) {
                Box(
                    Modifier.fillMaxWidth().background(colors.surface, RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)),
                    contentAlignment = Alignment.TopCenter
                ) {
                    Column(Modifier.widthIn(max = 520.dp).fillMaxWidth().padding(horizontal = 24.dp, vertical = 28.dp)) {
                        CompositionLocalProvider(LocalContentColor provides colors.onSurface) { content() }
                    }
                }
            }
        }
    }
}

@Composable
private fun AccessHeader(title: String, subtitle: String?) {
    BoxWithConstraints(Modifier.widthIn(max = 520.dp).fillMaxWidth()) {
        val compact = title.length > 17 || maxWidth < 340.dp || LocalDensity.current.fontScale > 1.25f
        val side = minOf(maxWidth * .46f, 188.dp)
        Column(Modifier.padding(start = 24.dp, top = 8.dp, bottom = 6.dp)) {
            AccessBrand(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(end = 16.dp))
            Row(
                Modifier.fillMaxWidth().padding(end = if (compact) 24.dp else 4.dp)
                    .padding(vertical = if (compact) 18.dp else 0.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        buildAnnotatedString { append(title); withStyle(SpanStyle(color = AccessMint)) { append(".") } },
                        modifier = Modifier.semantics { heading() },
                        fontSize = 36.sp, lineHeight = 40.sp, letterSpacing = (-1).sp,
                        color = Color.White, fontWeight = FontWeight.Bold
                    )
                    if (subtitle != null) Text(subtitle, color = Color.White.copy(alpha = .9f), fontSize = 15.sp, lineHeight = 21.sp)
                }
                if (!compact) {
                    Image(
                        painterResource(R.drawable.onboarding_radar), contentDescription = null,
                        modifier = Modifier.width(side).height(side - 16.dp).requiredSize(side)
                    )
                }
            }
        }
    }
}
