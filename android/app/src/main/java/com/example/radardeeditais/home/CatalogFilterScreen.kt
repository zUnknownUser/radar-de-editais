package com.example.radardeeditais

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

@Composable
internal fun CatalogFilterScreen(
    api: CatalogApi,
    query: String,
    applied: CatalogFilters,
    catalogDay: Long,
    favoritesOnly: Boolean,
    onDismiss: () -> Unit,
    onApply: (CatalogFilters) -> Unit
) {
    var draft by rememberSaveable { mutableStateOf(applied) }
    var facet by rememberSaveable { mutableStateOf<CatalogFacet?>(null) }
    val scroll = rememberScrollState()
    val palette = catalogPalette()
    var options by remember(api) { mutableStateOf<CatalogOptions?>(null) }
    var failed by remember(api) { mutableStateOf(false) }
    var attempt by remember(api) { mutableIntStateOf(0) }
    LaunchedEffect(api, attempt) {
        failed = false
        try { options = api.filters() }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { if (e.unauthorized) onDismiss() else failed = true }
    }

    // A new draft has its own preview, so the old total can never label the new selection.
    val selection = draft
    var count by remember(api, query, selection, favoritesOnly, catalogDay) { mutableStateOf<Int?>(null) }
    LaunchedEffect(api, query, selection, favoritesOnly, catalogDay) {
        if (favoritesOnly) return@LaunchedEffect
        delay(300)
        try { count = api.count(query, selection) }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { if (e.unauthorized) onDismiss() else count = null }
    }

    val active = facet
    fun close() {
        if (active == null) onDismiss() else facet = null
    }
    BackHandler { close() }
    Column(
        Modifier.fillMaxSize().background(palette.card)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))
            .background(palette.canvas),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        FilterHeading(
            active,
            canClear = if (active == null) draft.categoryCount > 0 else draft[active].isNotEmpty(),
            onClose = ::close,
            onClear = {
                draft = if (active == null) CatalogFilters() else draft.withValues(active, emptySet())
            }
        )
        if (active == null) {
            Column(
                Modifier.weight(1f).widthIn(max = 640.dp).fillMaxWidth().verticalScroll(scroll)
                    .padding(horizontal = 24.dp, vertical = 22.dp)
            ) {
                FilterSectionTitle("Edital")
                Spacer(Modifier.height(6.dp))
                if (failed) {
                    Column(Modifier.padding(top = 8.dp)) {
                        Text("Não foi possível carregar as opções.", color = palette.muted, fontSize = 14.sp)
                        TextButton(onClick = { attempt++ }, contentPadding = PaddingValues(0.dp)) {
                            Text("Tentar novamente")
                        }
                    }
                } else if (options == null) {
                    Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                        Text("Carregando opções…", color = palette.muted, fontSize = 14.sp)
                    }
                }
                for (item in CatalogFacet.entries) {
                    FacetRow(item, draft[item], options?.get(item)) { facet = item }
                    HorizontalDivider(color = palette.border)
                }
                RegistrationFilters(draft) { draft = it }
            }
        } else {
            key(active) {
                CatalogFilterChoices(
                    facet = active, values = options?.get(active), selected = draft[active],
                    failed = failed, onRetry = { attempt++ },
                    onChange = { draft = draft.withValues(active, it) },
                    modifier = Modifier.weight(1f)
                )
            }
        }
        FilterAction(active, count) {
            if (active == null) onApply(draft) else close()
        }
    }
}

@Composable
private fun FilterHeading(facet: CatalogFacet?, canClear: Boolean, onClose: () -> Unit, onClear: () -> Unit) {
    Box(Modifier.fillMaxWidth().background(AccessPetroleum), contentAlignment = Alignment.Center) {
        Row(
            Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onClose, modifier = Modifier.semantics {
                contentDescription = if (facet == null) "Fechar sem aplicar" else "Voltar aos filtros"
            }) {
                CatalogIcon(if (facet == null) CatalogSymbol.Clear else CatalogSymbol.Back, Color.White)
            }
            Text(facet?.title ?: "Filtros", Modifier.weight(1f).padding(horizontal = 8.dp).semantics { heading() },
                color = Color.White, fontSize = 22.sp, lineHeight = 27.sp, fontWeight = FontWeight.Bold)
            TextButton(onClick = onClear, enabled = canClear) {
                Text("Limpar", color = if (canClear) AccessMint else Color.White.copy(alpha = .55f),
                    fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun FacetRow(facet: CatalogFacet, selected: Set<String>, options: List<String>?, onOpen: () -> Unit) {
    val palette = catalogPalette()
    val enabled = selected.isNotEmpty() || !options.isNullOrEmpty()
    val summary = when {
        selected.isNotEmpty() -> facet.labelFor(selected.min(), expanded = false) +
            if (selected.size > 1) " +${selected.size - 1}" else ""
        options?.isEmpty() == true -> "Sem dados no catálogo"
        else -> "Todas"
    }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 58.dp).clickable(enabled = enabled, role = Role.Button, onClick = onOpen)
            .padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Text(facet.title, color = if (enabled) palette.ink else palette.muted, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium)
        Text(summary, Modifier.weight(1f), color = if (selected.isEmpty()) palette.muted else palette.accent,
            fontSize = 15.sp, lineHeight = 20.sp, textAlign = TextAlign.End, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (enabled) CatalogIcon(CatalogSymbol.Chevron, palette.muted, Modifier.size(18.dp))
    }
}

@Composable
private fun FilterSectionTitle(title: String) {
    Text(title, Modifier.semantics { heading() }, color = catalogPalette().ink, fontWeight = FontWeight.Bold,
        fontSize = 20.sp, lineHeight = 25.sp, letterSpacing = (-.35).sp)
}

@Composable
private fun RegistrationFilters(draft: CatalogFilters, onChange: (CatalogFilters) -> Unit) {
    Spacer(Modifier.height(26.dp))
    FilterSectionTitle("Status das inscrições")
    ChoiceGrid(RegistrationStatus.entries) { status ->
        ChoiceCapsule(status.label, draft.registrationStatus == status) { onChange(draft.toggleStatus(status)) }
    }
    Spacer(Modifier.height(24.dp))
    FilterSectionTitle("Fim das inscrições")
    val enabled = draft.registrationStatus != RegistrationStatus.Closed
    ChoiceGrid(deadlineLabels.keys.toList()) { days ->
        val selected = days == draft.deadlineDays
        ChoiceCapsule(deadlineLabels.getValue(days), selected, enabled) {
            onChange(draft.copy(deadlineDays = if (selected) null else days))
        }
    }
    Text(
        if (enabled) "Prazos pelo horário de Brasília." else "Retire o status Encerradas para escolher um prazo.",
        Modifier.padding(top = 8.dp), color = catalogPalette().muted, fontSize = 14.sp, lineHeight = 19.sp
    )
}

@Composable
private fun <T> ChoiceGrid(items: List<T>, content: @Composable (T) -> Unit) {
    val columns = if (LocalDensity.current.fontScale > 1.2f) 1 else 2
    Column(Modifier.fillMaxWidth().padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for (row in items.chunked(columns)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for (item in row) Box(Modifier.weight(1f)) { content(item) }
            }
        }
    }
}

@Composable
private fun ChoiceCapsule(label: String, selected: Boolean, enabled: Boolean = true, onClick: () -> Unit) {
    val palette = catalogPalette()
    Box(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(CircleShape).alpha(if (enabled) 1f else .5f)
            .selectable(selected = selected, enabled = enabled, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Text(
            label,
            Modifier.fillMaxWidth().heightIn(min = 44.dp)
                .background(if (selected) palette.accent else palette.card, CircleShape)
                .border(1.dp, if (selected) palette.accent else palette.ink.copy(alpha = .25f), CircleShape)
                .padding(horizontal = 8.dp, vertical = 12.dp),
            fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center,
            color = if (selected) MaterialTheme.colorScheme.onPrimary else palette.ink
        )
    }
}

@Composable
private fun FilterAction(facet: CatalogFacet?, count: Int?, onClick: () -> Unit) {
    val palette = catalogPalette()
    val label = when {
        facet != null -> "Concluir"
        count == 1 -> "Ver 1 edital"
        count != null && count > 1 -> "Ver $count editais"
        else -> "Aplicar filtros"
    }
    Column(Modifier.fillMaxWidth().background(palette.card), horizontalAlignment = Alignment.CenterHorizontally) {
        HorizontalDivider(color = palette.border)
        if (facet == null && count == 0) {
            Text("Nenhum edital com esses filtros.", Modifier.padding(top = 12.dp),
                fontSize = 14.sp, lineHeight = 19.sp, color = palette.muted)
        }
        Button(
            onClick = onClick,
            modifier = Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp, vertical = 14.dp)
                .heightIn(min = 54.dp),
            shape = RoundedCornerShape(16.dp),
            colors = ButtonDefaults.buttonColors(containerColor = AccessAction, contentColor = Color.White)
        ) {
            Text(label, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold)
        }
    }
}
