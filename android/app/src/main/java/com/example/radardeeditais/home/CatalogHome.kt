package com.example.radardeeditais

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun CatalogHome(
    name: String?,
    account: AccountViewState?,
    accountFailed: Boolean,
    onRetryAccount: () -> Unit,
    catalog: CatalogListState,
    available: List<Opportunity>,
    focus: Opportunity?,
    loadingProgress: Boolean,
    listState: LazyListState,
    query: String,
    onQuery: (String) -> Unit,
    searchNote: String?,
    onSearch: (String) -> Unit,
    onAccount: () -> Unit,
    onShowAll: (Boolean) -> Unit,
    onOpen: (Opportunity) -> Unit,
    onFavorite: (String) -> Unit,
    onRetry: () -> Unit
) {
    val palette = catalogPalette()
    val favorites = account?.favorites.orEmpty()
    val others = available.filter { it.id != focus?.id }
    val otherSaved = others.filter { it.id in favorites }
    val saved = otherSaved.isNotEmpty()
    val entries = otherSaved.ifEmpty { others }.take(4)
    LazyColumn(
        modifier = Modifier.fillMaxSize(), state = listState, contentPadding = PaddingValues(bottom = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        item("header") {
            Box(Modifier.fillMaxWidth().background(AccessPetroleum).clipToBounds(), contentAlignment = Alignment.TopCenter) {
                Column(Modifier.widthIn(max = 640.dp).fillMaxWidth()) {
                    RadarMasthead(name, account, onAccount)
                    if (account?.ready == true) {
                        Column(
                            Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 12.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Text("Qual concurso você procura?", Modifier.semantics { heading() },
                                fontSize = 22.sp, lineHeight = 27.sp, color = Color.White, fontWeight = FontWeight.Bold)
                            ContestSearchInput(query, onQuery, false) { onSearch(query) }
                            if (searchNote != null) {
                                Text(searchNote, color = Color.White, fontSize = 14.sp, lineHeight = 19.sp)
                            }
                        }
                    }
                    if (focus != null && account?.ready == true) {
                        HorizontalDivider(Modifier.padding(horizontal = 24.dp), color = Color.White.copy(alpha = .18f))
                        RadarStudy(
                            entry = focus, done = account.done, saved = focus.id in favorites, loadingProgress = loadingProgress,
                            onFavorite = { onFavorite(focus.id) }, onOpen = { onOpen(focus) }
                        )
                    } else Spacer(Modifier.height(6.dp))
                }
            }
        }
        if (account?.ready != true) {
            item {
                if (accountFailed) CatalogMessage(RadarNotice.LocalLoadFailed.title, "Tentar novamente", onRetryAccount)
                else CatalogMessage("Carregando conta…")
            }
            return@LazyColumn
        }
        if (entries.isNotEmpty() || catalog.next != null) item("section") {
            Row(
                Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(start = 24.dp, end = 16.dp, top = 18.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    if (saved) "Seus salvos" else "Explore editais",
                    Modifier.weight(1f).semantics { heading() }, color = palette.ink,
                    fontSize = 22.sp, lineHeight = 27.sp, letterSpacing = (-.4).sp, fontWeight = FontWeight.Bold
                )
                TextButton(onClick = { onShowAll(saved) }) {
                    Text("Ver todos", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    CatalogIcon(CatalogSymbol.Chevron, palette.accent, Modifier.size(18.dp))
                }
            }
        }
        itemsIndexed(entries, key = { _, entry -> entry.id }) { index, entry ->
            Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 24.dp)) {
                if (index > 0) HorizontalDivider(color = palette.border)
                CatalogRow(entry, entry.id in favorites, { onOpen(entry) }, { onFavorite(entry.id) })
            }
        }
        if (catalog.error != null && catalog.next == null) {
            item { CatalogMessage(catalog.error.orEmpty(), "Tentar novamente", onRetry) }
        } else if (focus == null && entries.isEmpty()) {
            item { CatalogMessage(if (catalog.loading) "Carregando editais…" else "Nenhum edital publicado no catálogo.") }
        }
    }
}

@Composable
internal fun CatalogRow(
    entry: Opportunity,
    saved: Boolean,
    onOpen: () -> Unit,
    onFavorite: () -> Unit,
    modifier: Modifier = Modifier,
    showRegistration: Boolean = false
) {
    val palette = catalogPalette()
    val location = if (showRegistration) entry.uf?.let { if (it == "BR") "Nacional" else it } else null
    val board = entry.board?.takeIf { showRegistration && !it.equals(entry.organization, ignoreCase = true) }
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(
            Modifier.weight(1f).clickable(role = Role.Button, onClickLabel = "Abrir edital", onClick = onOpen)
                .padding(vertical = 17.dp).padding(end = 12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(listOfNotNull(entry.area, location).joinToString(" · "), color = palette.accent,
                fontSize = 13.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold)
            Text(entry.title, color = palette.ink, fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold)
            Text(listOfNotNull(entry.organization, board).joinToString(" · "),
                color = palette.muted, fontSize = 14.sp, lineHeight = 19.sp)
            if (showRegistration) entry.registrationCaption()?.let { caption ->
                Text(caption, Modifier.padding(top = 3.dp),
                    color = if (entry.registrationStatus == RegistrationStatus.Open) palette.accent else palette.muted,
                    fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium)
            }
        }
        SaveBookmark(entry, saved, onFavorite)
    }
}

@Composable
internal fun CatalogMessage(message: String, action: String? = null, onClick: () -> Unit = {}) {
    Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally) {
        Text(message, color = catalogPalette().muted, fontSize = 15.sp, lineHeight = 21.sp)
        if (action != null) TextButton(onClick = onClick) { Text(action) }
    }
}

@Composable
internal fun CatalogDetailPlaceholder(
    loading: Boolean,
    failed: Boolean,
    authIssue: Boolean,
    onBack: () -> Unit,
    onSearch: () -> Unit,
    onRetry: () -> Unit
) {
    LazyColumn(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
        item {
            Box(Modifier.fillMaxWidth().background(AccessPetroleum), contentAlignment = Alignment.TopCenter) {
                Column(Modifier.widthIn(max = 640.dp).fillMaxWidth()
                    .padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 20.dp)) {
                    Row(Modifier.clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClick = onBack)
                        .heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                        CatalogIcon(CatalogSymbol.Back, Color.White)
                        Text("Voltar", Modifier.padding(horizontal = 8.dp), color = Color.White,
                            fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    }
                    CatalogHeading("Edital")
                }
            }
        }
        item {
            when {
                failed -> CatalogMessage(if (authIssue) CATALOG_SIGN_IN else RadarNotice.DetailFailed.title, "Tentar novamente", onRetry)
                loading -> CatalogMessage("Carregando edital…")
                else -> CatalogMessage("Escolha um edital", "Buscar editais", onSearch)
            }
        }
    }
}
