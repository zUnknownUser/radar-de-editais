package com.example.radardeeditais

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun CatalogSearch(
    catalog: CatalogListState,
    available: List<Opportunity>,
    listState: LazyListState,
    favorites: Set<String>,
    query: String,
    onQuery: (String) -> Unit,
    sourceSearch: SourceSearch?,
    documents: SourceDocuments?,
    onSubmit: () -> Unit,
    filters: CatalogFilters,
    onOpenFilters: () -> Unit,
    onFilters: (CatalogFilters) -> Unit,
    favoritesOnly: Boolean,
    onFilter: (Boolean) -> Unit,
    opened: Opportunity?,
    onOpen: (Opportunity) -> Unit,
    onFavorite: (String) -> Unit,
    onRetry: () -> Unit,
    onMore: () -> Unit
) {
    val palette = catalogPalette()
    val entries = if (favoritesOnly) available.filter { it.id in favorites } else available
    val unavailable = if (favoritesOnly && filters.usesFeed(query) && !catalog.loading && catalog.error == null)
        (favorites.size - entries.size).coerceAtLeast(0) else 0
    var editing by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val error = catalog.error
    val onlyDocuments = !documents?.items.isNullOrEmpty() && entries.isEmpty() && error == null && !catalog.loading
    Column(Modifier.fillMaxSize().background(palette.canvas), horizontalAlignment = Alignment.CenterHorizontally) {
        LazyColumn(
            modifier = Modifier.fillMaxWidth().weight(1f), state = listState, contentPadding = PaddingValues(bottom = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            item("header") {
                Column(
                    Modifier.fillMaxWidth().background(AccessPetroleum), horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp, vertical = 20.dp)) {
                        SearchHeading(filters.categoryCount) {
                            focus.clearFocus()
                            onOpenFilters()
                        }
                        Spacer(Modifier.height(14.dp))
                        val field = Modifier.onFocusChanged { editing = it.isFocused }
                        if (favoritesOnly) {
                            CatalogSearchInput(query, onQuery, "Concurso, cargo ou órgão", "Buscar nos salvos", field)
                        } else {
                            ContestSearchInput(query, onQuery, sourceSearch?.busy == true, field, onSubmit)
                        }
                        if (filters.categoryCount > 0) AppliedFilters(filters, onFilters)
                    }
                }
            }
            item("filters") {
                Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp).padding(top = 6.dp)) {
                    Box(Modifier.fillMaxWidth()) {
                        HorizontalDivider(Modifier.align(Alignment.BottomCenter), color = palette.border)
                        Row(Modifier.selectableGroup(), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                            listOf(false, true).forEach { saved ->
                                val active = saved == favoritesOnly
                                val label = when {
                                    !saved -> "Todos"
                                    filters.usesFeed(query) && favorites.isNotEmpty() -> "Salvos (${favorites.size})"
                                    else -> "Salvos"
                                }
                                Box(
                                    Modifier.width(IntrinsicSize.Max).sizeIn(minWidth = 48.dp, minHeight = 50.dp)
                                        .selectable(active, role = Role.Tab) {
                                            focus.clearFocus()
                                            onFilter(saved)
                                        },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(label, color = if (active) palette.accent else palette.muted, fontSize = 16.sp,
                                        lineHeight = 21.sp, fontWeight = FontWeight.SemiBold)
                                    if (active) Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                                        .height(3.dp).background(palette.accent, CircleShape))
                                }
                            }
                        }
                    }
                    if (unavailable > 0) {
                        val message = if (unavailable == 1) "1 salvo indisponível no catálogo."
                            else "$unavailable salvos indisponíveis no catálogo."
                        Text(message, Modifier.padding(top = 12.dp),
                            color = palette.muted, fontSize = 13.sp, lineHeight = 18.sp)
                    }
                }
            }
            if (!favoritesOnly && sourceSearch != null) {
                item("sourceSearch") { SourceSearchNotice(sourceSearch) }
                if (documents != null) documentResults(documents)
                if (!onlyDocuments) item("publishedHeading") {
                    Column(
                        Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp, vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text("Editais publicados", color = palette.ink,
                            fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        if (filters.categoryCount > 0) {
                            Text("Os filtros se aplicam aos publicados e ocultam documentos não revisados.",
                                color = palette.muted, fontSize = 14.sp, lineHeight = 19.sp)
                        }
                    }
                }
            }
            itemsIndexed(entries, key = { _, entry -> entry.id }) { index, entry ->
                Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp)) {
                    if (index > 0) HorizontalDivider(color = palette.border)
                    CatalogRow(entry, entry.id in favorites, { onOpen(entry) }, { onFavorite(entry.id) },
                        showRegistration = true)
                }
            }
            if (favoritesOnly && favorites.isEmpty()) {
                item {
                    CatalogMessage("Você ainda não salvou nenhum edital.", "Explorar editais") { onFilter(false) }
                }
                return@LazyColumn
            }
            if (!onlyDocuments && entries.isEmpty() && unavailable == 0 && !catalog.loading && error == null) {
                item {
                    val message = when {
                        favoritesOnly -> "Nenhum salvo encontrado."
                        filters.categoryCount > 0 -> "Nenhum edital publicado com esses filtros."
                        else -> "Nenhum edital publicado no catálogo para esta busca."
                    }
                    when {
                        filters.categoryCount > 0 -> CatalogMessage(message, "Limpar filtros") { onFilters(CatalogFilters()) }
                        query.isNotBlank() -> CatalogMessage(message, "Limpar busca") { onQuery("") }
                        else -> CatalogMessage(message)
                    }
                }
            }
            when {
                catalog.loading -> item { CatalogMessage("Carregando editais…") }
                error != null -> item { CatalogMessage(error, "Tentar novamente", onRetry) }
                catalog.next != null -> item { TextButton(onClick = onMore) { Text("Carregar mais") } }
            }
        }
        if (opened != null && !editing) {
            Row(
                Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp)
                    .padding(vertical = 8.dp).clip(RoundedCornerShape(20.dp)).background(palette.card)
                    .border(1.dp, palette.border, RoundedCornerShape(20.dp))
                    .clickable(role = Role.Button) { onOpen(opened) }.padding(horizontal = 16.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                CatalogIcon(CatalogSymbol.Book, palette.accent)
                Column(Modifier.weight(1f)) {
                    Text("Retomar estudo", fontSize = 13.sp, lineHeight = 17.sp,
                        color = palette.accent, fontWeight = FontWeight.SemiBold)
                    Text(opened.title, fontSize = 14.sp, lineHeight = 19.sp, color = palette.ink,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                CatalogIcon(CatalogSymbol.Chevron, palette.accent, Modifier.size(18.dp))
            }
        }
    }
}

@Composable
private fun SearchHeading(count: Int, onClick: () -> Unit) {
    val button = @Composable {
        val tint = if (count > 0) AccessPetroleumLight else Color.White
        Box(
            Modifier.heightIn(min = 48.dp).clip(CircleShape).clickable(role = Role.Button, onClick = onClick),
            contentAlignment = Alignment.Center
        ) {
            Row(
                Modifier.background(if (count > 0) AccessMint else Color.White.copy(alpha = .12f), CircleShape)
                    .padding(horizontal = 15.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Canvas(Modifier.size(18.dp)) {
                    for (i in 0..1) {
                        val y = size.height * if (i == 0) .29f else .71f
                        val x = size.width * if (i == 0) .68f else .32f
                        drawLine(tint, Offset(1.dp.toPx(), y), Offset(size.width - 1.dp.toPx(), y),
                            1.6.dp.toPx(), StrokeCap.Round)
                        drawCircle(tint, 2.6.dp.toPx(), Offset(x, y))
                    }
                }
                Text(if (count > 0) "Filtros · $count" else "Filtros", color = tint,
                    fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        if (maxWidth < 270.dp || LocalDensity.current.fontScale > 1.3f) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                CatalogHeading("Buscar")
                button()
            }
        } else Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            CatalogHeading("Buscar", Modifier.weight(1f))
            button()
        }
    }
}

@Composable
internal fun CatalogSearchInput(
    query: String,
    onQuery: (String) -> Unit,
    hint: String,
    description: String,
    modifier: Modifier = Modifier,
    onSubmit: () -> Unit = {}
) {
    val palette = catalogPalette()
    val focus = LocalFocusManager.current
    TextField(
        value = query, onValueChange = onQuery,
        modifier = modifier.fillMaxWidth().semantics { contentDescription = description },
        singleLine = true, shape = RoundedCornerShape(14.dp),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { focus.clearFocus(); onSubmit() }),
        placeholder = { Text(hint, color = palette.muted, fontSize = 15.sp) },
        leadingIcon = { CatalogIcon(CatalogSymbol.Search, palette.accent) },
        trailingIcon = if (query.isEmpty()) null else ({
            IconButton(onClick = { onQuery("") },
                modifier = Modifier.semantics { contentDescription = "Limpar busca" }) {
                CatalogIcon(CatalogSymbol.Clear, palette.muted, Modifier.size(19.dp))
            }
        }),
        colors = TextFieldDefaults.colors(
            focusedContainerColor = palette.card, unfocusedContainerColor = palette.card,
            focusedTextColor = palette.ink, unfocusedTextColor = palette.ink,
            focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent,
            cursorColor = palette.accent
        )
    )
}

@Composable
private fun AppliedFilters(filters: CatalogFilters, onChange: (CatalogFilters) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(top = 8.dp).horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        for (facet in CatalogFacet.entries) {
            val values = filters[facet]
            for (value in values.sorted()) {
                RemovableFilter(facet.labelFor(value, expanded = false)) {
                    onChange(filters.withValues(facet, values - value))
                }
            }
        }
        filters.registrationStatus?.let { status ->
            RemovableFilter(status.label) { onChange(filters.copy(registrationStatus = null)) }
        }
        filters.deadlineDays?.let { days ->
            RemovableFilter(deadlineLabels.getValue(days)) { onChange(filters.copy(deadlineDays = null)) }
        }
    }
}

@Composable
private fun RemovableFilter(label: String, onRemove: () -> Unit) {
    Box(
        Modifier.heightIn(min = 48.dp).clip(CircleShape)
            .clickable(role = Role.Button, onClickLabel = "Remover filtro", onClick = onRemove),
        contentAlignment = Alignment.Center
    ) {
        Row(
            Modifier.background(Color.White.copy(alpha = .12f), CircleShape)
                .padding(start = 14.dp, end = 10.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp)
        ) {
            Text(label, Modifier.widthIn(max = 230.dp), color = Color.White, maxLines = 1,
                overflow = TextOverflow.Ellipsis, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium)
            CatalogIcon(CatalogSymbol.Clear, Color.White, Modifier.size(15.dp))
        }
    }
}
