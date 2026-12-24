package com.example.radardeeditais

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner

private val addressPattern = Regex("""^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$""")
private val buttonShape = RoundedCornerShape(16.dp)

@Composable
internal fun EmailAuthForm(
    step: AccessStep,
    email: String,
    request: AccessRequest?,
    googleAvailable: Boolean,
    onEmailChange: (String) -> Unit,
    onNavigate: (AccessStep) -> Unit,
    onSubmit: (AccessRequest, String) -> Unit
) {
    val feedback = LocalRadarFeedback.current
    val busy = request != null
    val register = step == AccessStep.Register
    val recover = step == AccessStep.Recover
    // Only the address and the current step survive recreation.
    var password by remember { mutableStateOf("") }
    var reveal by remember { mutableStateOf(false) }
    var checkEmail by remember { mutableStateOf(false) }
    var checkPassword by remember { mutableStateOf(false) }
    val emailFocus = remember { FocusRequester() }
    val passwordFocus = remember { FocusRequester() }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_PAUSE) reveal = false
        }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }

    val emailError = when {
        email.isBlank() -> "Informe seu e-mail."
        !addressPattern.matches(email.trim()) -> "Confira o e-mail. Exemplo: nome@exemplo.com."
        else -> null
    }
    val passwordError = when {
        recover -> null
        password.isEmpty() -> "Informe sua senha."
        register && password.length < 6 -> "Use pelo menos 6 caracteres."
        else -> null
    }
    fun submit() {
        if (busy) return
        checkEmail = true
        checkPassword = !recover
        when {
            emailError != null -> {
                emailFocus.requestFocus()
                feedback.show(if (email.isBlank()) RadarNotice.MissingEmail else RadarNotice.InvalidEmail)
            }
            passwordError != null -> {
                passwordFocus.requestFocus()
                feedback.show(if (password.isEmpty()) RadarNotice.MissingPassword else RadarNotice.ShortPassword)
            }
            else -> {
                reveal = false
                onSubmit(AccessRequest.Email, password)
            }
        }
    }

    val colors = MaterialTheme.colorScheme
    if (recover) {
        Text("Informe o e-mail da sua conta para receber o link de redefinição.",
            style = MaterialTheme.typography.bodyLarge, color = colors.onSurfaceVariant)
        Spacer(Modifier.height(24.dp))
    }
    FieldTitle("E-mail")
    Spacer(Modifier.height(8.dp))
    AuthInput(
        value = email, label = "E-mail", hint = "nome@exemplo.com", icon = Glyph.Envelope,
        content = when (step) {
            AccessStep.Login -> ContentType.Username
            AccessStep.Register -> ContentType.NewUsername
            else -> ContentType.EmailAddress
        },
        enabled = !busy, issue = emailError.takeIf { checkEmail },
        target = emailFocus, onBlur = { if (email.isNotEmpty()) checkEmail = true },
        next = if (recover) null else passwordFocus,
        onChange = {
            feedback.dismissIfVisible(RadarNotice.MissingEmail)
            feedback.dismissIfVisible(RadarNotice.InvalidEmail)
            onEmailChange(it)
        }, onSubmit = ::submit
    )
    if (!recover) {
        val forgot = @Composable {
            TextButton(
                onClick = { onNavigate(AccessStep.Recover) }, enabled = !busy,
                contentPadding = PaddingValues(horizontal = 0.dp, vertical = 8.dp)
            ) { Text("Esqueci a senha", fontWeight = FontWeight.SemiBold) }
        }
        if (!register && LocalDensity.current.fontScale <= 1.3f) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween) {
                FieldTitle("Senha")
                forgot()
            }
        } else {
            Spacer(Modifier.height(20.dp))
            FieldTitle("Senha")
            if (!register) forgot() else Spacer(Modifier.height(8.dp))
        }
        AuthInput(
            value = password, label = "Senha", hint = "Digite sua senha", icon = Glyph.Lock,
            content = if (register) ContentType.NewPassword else ContentType.Password,
            enabled = !busy, issue = passwordError.takeIf { checkPassword },
            target = passwordFocus, onBlur = { if (password.isNotEmpty()) checkPassword = true },
            onChange = {
                feedback.dismissIfVisible(RadarNotice.MissingPassword)
                feedback.dismissIfVisible(RadarNotice.ShortPassword)
                password = it
            }, onSubmit = ::submit,
            reveal = reveal, onReveal = { reveal = !reveal }
        )
        if (register && (!checkPassword || passwordError == null)) {
            Text("Use pelo menos 6 caracteres.", Modifier.padding(top = 8.dp),
                color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
        }
    }
    Spacer(Modifier.height(24.dp))
    val action = if (recover) "Enviar link" else step.title
    val working = when (step) {
        AccessStep.Login -> "Entrando…"
        AccessStep.Register -> "Criando conta…"
        else -> "Enviando…"
    }
    PrimaryAction(
        label = if (request == AccessRequest.Email) working else action,
        loading = request == AccessRequest.Email, enabled = !busy, onClick = ::submit
    )
    if (!recover && googleAvailable) {
        GoogleAction(request) {
            password = ""
            reveal = false
            checkPassword = false
            onSubmit(AccessRequest.Google, "")
        }
    }
    Spacer(Modifier.height(16.dp))
    val target = if (step == AccessStep.Login) AccessStep.Register else AccessStep.Login
    TextButton(
        onClick = { onNavigate(target) }, enabled = !busy,
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
    ) {
        val text = buildAnnotatedString {
            withStyle(SpanStyle(color = colors.onSurfaceVariant, fontWeight = FontWeight.Normal)) {
                if (register) append("Já tem conta? ") else if (!recover) append("Ainda não tem conta? ")
            }
            withStyle(SpanStyle(fontWeight = FontWeight.Bold)) {
                append(if (recover) "Voltar para o login" else target.title)
            }
        }
        Text(text, textAlign = TextAlign.Center, fontSize = 15.sp)
    }
}

@Composable
private fun FieldTitle(text: String) {
    Text(text, Modifier.clearAndSetSemantics { }, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
}

@Composable
private fun AuthInput(
    value: String, label: String, hint: String, icon: Glyph, content: ContentType,
    enabled: Boolean, issue: String?, target: FocusRequester, onBlur: () -> Unit,
    onChange: (String) -> Unit, onSubmit: () -> Unit,
    next: FocusRequester? = null, reveal: Boolean = false, onReveal: (() -> Unit)? = null
) {
    var focused by remember { mutableStateOf(false) }
    val colors = MaterialTheme.colorScheme
    val isPassword = onReveal != null
    OutlinedTextField(
        value = value, onValueChange = onChange, enabled = enabled, singleLine = true,
        isError = issue != null,
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).focusRequester(target)
            .onFocusChanged {
                if (focused && !it.isFocused) onBlur()
                focused = it.isFocused
            }
            .semantics {
                contentDescription = label
                contentType = content
                if (issue != null) error(issue)
            },
        placeholder = { Text(hint, color = colors.onSurfaceVariant) },
        leadingIcon = { AccessIcon(icon, if (focused) colors.primary else colors.onSurfaceVariant) },
        trailingIcon = if (onReveal == null) null else {
            {
                val action = if (reveal) "Ocultar senha" else "Mostrar senha"
                IconButton(onClick = onReveal, enabled = enabled, modifier = Modifier.semantics { contentDescription = action }) {
                    AccessIcon(if (reveal) Glyph.Hide else Glyph.Show, colors.onSurfaceVariant)
                }
            }
        },
        visualTransformation = if (isPassword && !reveal) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(
            autoCorrectEnabled = false, capitalization = KeyboardCapitalization.None,
            keyboardType = if (isPassword) KeyboardType.Password else KeyboardType.Email,
            imeAction = if (next != null) ImeAction.Next else ImeAction.Done
        ),
        keyboardActions = KeyboardActions(onNext = { next?.requestFocus() }, onDone = { onSubmit() }),
        shape = RoundedCornerShape(15.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedTextColor = colors.onSurface, unfocusedTextColor = colors.onSurface,
            focusedContainerColor = colors.surfaceVariant, unfocusedContainerColor = colors.surfaceVariant,
            disabledContainerColor = colors.surfaceVariant, errorContainerColor = colors.surfaceVariant,
            unfocusedBorderColor = colors.outlineVariant, focusedBorderColor = colors.primary
        )
    )
    if (issue != null) Text(
        issue, modifier = Modifier.padding(top = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
        color = colors.error, style = MaterialTheme.typography.bodySmall
    )
}

@Composable
private fun PrimaryAction(label: String, loading: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    Button(
        onClick = onClick, enabled = enabled,
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp), shape = buttonShape,
        colors = ButtonDefaults.buttonColors(
            containerColor = AccessAction, contentColor = Color.White,
            disabledContainerColor = AccessAction.copy(alpha = if (loading) 1f else .55f),
            disabledContentColor = Color.White
        )
    ) {
        if (loading) {
            CircularProgressIndicator(Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
            Spacer(Modifier.width(10.dp))
        }
        Text(label, fontWeight = FontWeight.Bold, fontSize = 17.sp, textAlign = TextAlign.Center)
        if (!loading) {
            Spacer(Modifier.width(10.dp))
            AccessIcon(Glyph.Arrow, Color.White)
        }
    }
}

@Composable
private fun GoogleAction(request: AccessRequest?, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().padding(vertical = 18.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        HorizontalDivider(Modifier.weight(1f))
        Text("ou", fontSize = 14.sp, color = colors.onSurfaceVariant)
        HorizontalDivider(Modifier.weight(1f))
    }
    val context = LocalContext.current
    val logo = remember(context) {
        context.resources.getIdentifier("googleg_standard_color_18", "drawable", context.packageName)
    }
    OutlinedButton(
        onClick = onClick, enabled = request == null,
        modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
        shape = buttonShape, border = BorderStroke(1.dp, colors.onSurface.copy(alpha = .28f)),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = colors.onSurface)
    ) {
        if (request == AccessRequest.Google) {
            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            Spacer(Modifier.width(12.dp))
        } else if (logo != 0) {
            Image(painterResource(logo), contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(12.dp))
        }
        Text(if (request == AccessRequest.Google) "Conectando…" else "Continuar com Google",
            fontWeight = FontWeight.SemiBold, fontSize = 16.sp, textAlign = TextAlign.Center)
    }
}

private enum class Glyph { Envelope, Lock, Show, Hide, Arrow }

@Composable
private fun AccessIcon(icon: Glyph, color: Color, modifier: Modifier = Modifier.size(21.dp)) {
    Canvas(modifier) {
        val stroke = Stroke(width = 1.8f, cap = StrokeCap.Round)
        scale(size.minDimension / 24f, pivot = Offset.Zero) {
            fun line(x: Float, y: Float, endX: Float, endY: Float) {
                drawLine(color, Offset(x, y), Offset(endX, endY), stroke.width, StrokeCap.Round)
            }
            when (icon) {
                Glyph.Envelope -> {
                    drawRoundRect(color, Offset(2f, 4f), Size(20f, 16f), CornerRadius(3f), style = stroke)
                    line(3f, 6f, 12f, 13f)
                    line(12f, 13f, 21f, 6f)
                }
                Glyph.Lock -> {
                    drawRoundRect(color, Offset(4f, 10f), Size(16f, 12f), CornerRadius(3f), style = stroke)
                    drawArc(color, 180f, 180f, false, Offset(7f, 2f), Size(10f, 10f), style = stroke)
                    line(7f, 7f, 7f, 10f)
                    line(17f, 7f, 17f, 10f)
                    line(12f, 15f, 12f, 17f)
                }
                Glyph.Show, Glyph.Hide -> {
                    val eye = Path().apply {
                        moveTo(1f, 12f)
                        cubicTo(7f, 2f, 17f, 2f, 23f, 12f)
                        cubicTo(17f, 22f, 7f, 22f, 1f, 12f)
                        close()
                    }
                    drawPath(eye, color, style = stroke)
                    drawCircle(color, 3f, Offset(12f, 12f), style = stroke)
                    if (icon == Glyph.Hide) line(3f, 3f, 21f, 21f)
                }
                Glyph.Arrow -> {
                    line(3f, 12f, 21f, 12f)
                    line(14f, 5f, 21f, 12f)
                    line(14f, 19f, 21f, 12f)
                }
            }
        }
    }
}
