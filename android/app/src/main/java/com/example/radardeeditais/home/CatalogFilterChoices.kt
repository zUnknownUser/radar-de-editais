package com.example.radardeeditais

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.Normalizer

internal fun CatalogFacet.labelFor(value: String, expanded: Boolean = true): String = when {
    this != CatalogFacet.UF -> value
    value == "BR" -> "Nacional"
    expanded -> "$value · ${ufNames.getValue(value)}"
    else -> value
}

private val accents = Regex("\\p{M}+")
private fun String.searchKey() = Normalizer.normalize(trim(), Normalizer.Form.NFD).replace(accents, "").lowercase()

@Composable
internal fun CatalogFilterChoices(
    facet: CatalogFacet,
    values: List<String>?,
    selected: Set<String>,
    failed: Boolean,
    onRetry: () -> Unit,
    onChange: (Set<String>) -> Unit,
    modifier: Modifier = Modifier
) {
    val palette = catalogPalette()
    val focus = LocalFocusManager.current
    val listState = rememberLazyListState()
    var query by rememberSaveable { mutableStateOf("") }
    val choices = remember(values, selected) { (values.orEmpty() + selected).distinct() }
    val visible = remember(query, facet, choices) {
        val needle = query.searchKey()
        choices.filter { value ->
            needle.isEmpty() || needle in facet.labelFor(value).searchKey() ||
                (facet == CatalogFacet.UF && needle in value.lowercase())
        }
    }
    val hint = when (facet) {
        CatalogFacet.Board -> "Buscar banca"
        CatalogFacet.Area -> "Buscar área"
        CatalogFacet.UF -> "Buscar por estado ou sigla"
    }
    Column(modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.fillMaxWidth().background(AccessPetroleum), contentAlignment = Alignment.Center) {
            CatalogSearchInput(
                query = query,
                onQuery = {
                    query = it
                    listState.requestScrollToItem(0)
                },
                hint = hint, description = hint,
                modifier = Modifier.widthIn(max = 640.dp).padding(horizontal = 24.dp).padding(bottom = 18.dp)
            )
        }
        LazyColumn(
            modifier = Modifier.weight(1f).widthIn(max = 640.dp).fillMaxWidth(), state = listState,
            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 16.dp)
        ) {
            item {
                if (choices.size > facet.limit) {
                    Text("Selecione até ${facet.limit} opções · ${selected.size} de ${facet.limit}",
                        Modifier.padding(bottom = 8.dp), color = palette.muted, fontSize = 14.sp, lineHeight = 19.sp)
                }
            }
            when {
                failed -> item { CatalogMessage("Não foi possível carregar as opções.", "Tentar novamente", onRetry) }
                values == null -> item { CatalogMessage("Carregando opções…") }
                choices.isEmpty() -> item { CatalogMessage("Sem dados no catálogo") }
                visible.isEmpty() -> item { CatalogMessage("Nenhuma opção encontrada.") }
            }
            itemsIndexed(visible, key = { _, value -> value }) { index, value ->
                val checked = value in selected
                val enabled = checked || selected.size < facet.limit
                if (index > 0) HorizontalDivider(color = palette.border)
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp)
                        .toggleable(checked, enabled = enabled, role = Role.Checkbox) {
                            focus.clearFocus()
                            onChange(if (checked) selected - value else selected + value)
                        }
                        .padding(vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        facet.labelFor(value), Modifier.weight(1f),
                        color = when {
                            checked -> palette.accent
                            enabled -> palette.ink
                            else -> palette.muted
                        },
                        fontSize = 16.sp, lineHeight = 22.sp,
                        fontWeight = if (checked) FontWeight.SemiBold else FontWeight.Normal
                    )
                    Checkbox(
                        checked = checked, onCheckedChange = null, enabled = enabled,
                        colors = CheckboxDefaults.colors(
                            checkedColor = palette.accent, checkmarkColor = MaterialTheme.colorScheme.onPrimary,
                            uncheckedColor = palette.muted
                        )
                    )
                }
            }
        }
    }
}
