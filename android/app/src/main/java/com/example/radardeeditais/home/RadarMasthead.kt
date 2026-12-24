package com.example.radardeeditais

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val whitespace = Regex("\\s+")

private fun displayNameParts(name: String?): List<String> {
    if (name.isNullOrBlank() || '@' in name) return emptyList()
    return name.trim().split(whitespace).filter { it.firstOrNull()?.isLetter() == true }
}

internal fun accountInitials(name: String?): String? {
    val parts = displayNameParts(name)
    if (parts.isEmpty()) return null
    val first = parts.first().first().uppercase()
    return if (parts.size == 1) first else first + parts.last().first().uppercase()
}

@Composable
internal fun CatalogHeading(title: String, modifier: Modifier = Modifier) {
    Text(
        buildAnnotatedString {
            append(title)
            withStyle(SpanStyle(color = AccessMint)) { append(".") }
        },
        modifier = modifier.semantics { heading() },
        fontWeight = FontWeight.Bold, fontSize = 32.sp, lineHeight = 37.sp,
        letterSpacing = (-.8).sp, color = Color.White
    )
}

@Composable
internal fun RadarMasthead(name: String?, account: AccountViewState?, onAccount: () -> Unit) {
    val firstName = displayNameParts(name).firstOrNull()?.trimEnd('.', ',')
    Row(
        Modifier.fillMaxWidth().padding(start = 24.dp, end = 20.dp, top = 9.dp, bottom = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(11.dp)
    ) {
        AccessMark()
        Text(
            if (firstName == null) "Seu radar" else "Olá, $firstName",
            modifier = Modifier.weight(1f).semantics { heading() }, color = Color.White,
            fontSize = 18.sp, lineHeight = 23.sp, fontWeight = FontWeight.SemiBold
        )
        ProfileButton(name, account, onAccount)
    }
}

@Composable
private fun ProfileButton(name: String?, account: AccountViewState?, onClick: () -> Unit) {
    val initials = accountInitials(name)
    val status = account?.status ?: "Conta indisponível"
    val badge = when {
        account == null || account.error != null || account.conflicts.isNotEmpty() -> Color(0xFFFFBE56)
        status == "Sincronizado" -> AccessMint
        status in setOf("Carregando conta", "Sincronizando", "Salvando localmente") -> null
        else -> Color(0xFFFFBE56)
    }
    Box(
        Modifier.size(48.dp).clip(CircleShape)
            .clickable(role = Role.Button, onClickLabel = "Abrir conta", onClick = onClick)
            .semantics { contentDescription = "Conta. $status" },
        contentAlignment = Alignment.Center
    ) {
        Box(Modifier.size(40.dp).background(AccessAvatar, CircleShape), contentAlignment = Alignment.Center) {
            if (initials == null || LocalDensity.current.fontScale > 1.45f) {
                CatalogIcon(CatalogSymbol.Person, AccessPetroleum)
            } else Text(initials, Modifier.clearAndSetSemantics { }, color = AccessPetroleum,
                fontWeight = FontWeight.Bold, fontSize = 15.sp, lineHeight = 19.sp)
        }
        if (badge != null) Box(
            Modifier.align(Alignment.BottomEnd).padding(end = 2.dp, bottom = 2.dp)
                .size(14.dp).background(badge, CircleShape).border(2.dp, AccessPetroleum, CircleShape)
        )
    }
}
