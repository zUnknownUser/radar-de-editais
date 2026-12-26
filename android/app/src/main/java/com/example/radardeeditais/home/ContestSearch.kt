package com.example.radardeeditais

import androidx.compose.foundation.layout.*
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun ContestSearchInput(
    value: String,
    onChange: (String) -> Unit,
    busy: Boolean,
    modifier: Modifier = Modifier,
    submit: () -> Unit
) {
    val focus = LocalFocusManager.current
    val valid = value.trim().isSearchTerm()
    val enabled = valid && !busy
    CatalogSearchInput(value, onChange, "Concurso, cargo ou órgão", "Buscar concurso", modifier) {
        if (enabled) submit()
    }
    Row(
        Modifier.fillMaxWidth().padding(top = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        val hint = if (value.isNotBlank() && !valid) "Digite ao menos dois caracteres, incluindo uma letra ou número."
            else "A busca consulta apenas as fontes cadastradas."
        Text(hint, Modifier.weight(1f), color = Color.White.copy(alpha = .86f), fontSize = 13.sp, lineHeight = 18.sp)
        Button(
            onClick = { focus.clearFocus(); submit() },
            enabled = enabled,
            modifier = Modifier.heightIn(min = 48.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = AccessMint, contentColor = AccessPetroleumLight,
                disabledContainerColor = Color.White.copy(alpha = .15f), disabledContentColor = Color.White
            )
        ) {
            Text(if (busy) "Buscando…" else "Buscar", fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
internal fun SourceSearchNotice(search: SourceSearch) {
    val palette = catalogPalette()
    Column(
        Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text(search.message, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            color = palette.ink, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
    }
}
