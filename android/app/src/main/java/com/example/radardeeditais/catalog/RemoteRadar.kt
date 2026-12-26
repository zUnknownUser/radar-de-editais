package com.example.radardeeditais

import android.util.LruCache
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch

@Composable
fun RemoteRadarApp(url: String, accountOverride: AccountGateway? = null, storageSuffix: String = "") {
    require(BuildConfig.DEBUG || (accountOverride == null && storageSuffix.isEmpty()))
    RadarFeedbackHost { RemoteRadarContent(url, accountOverride, storageSuffix) }
}

@Composable
private fun RemoteRadarContent(url: String, accountOverride: AccountGateway?, storageSuffix: String) {
    val feedback = LocalRadarFeedback.current
    val context = LocalContext.current
    val auth = remember(context, accountOverride) {
        accountOverride ?: runCatching { FirebaseAccount.configured(context) }.getOrNull()
    }
    if (auth == null) {
        AccessUnavailable()
        return
    }
    var identity by remember(auth) { mutableStateOf(auth.current) }
    fun updateSession(next: AccountIdentity?) {
        val previous = identity
        identity = next
        if (previous?.uid == next?.uid) return
        feedback.clear()
        when {
            next == null -> feedback.show(RadarNotice.SignedOut)
            next.needsTour -> feedback.show(RadarNotice.AccountCreated)
            else -> feedback.show(RadarNotice.SignedIn)
        }
    }
    DisposableEffect(auth) {
        val remove = auth.listen(::updateSession)
        onDispose { remove() }
    }
    val scope = rememberCoroutineScope()
    val active = identity?.takeIf { it.uid == auth.current?.uid }
    if (active == null) {
        EmailAuthScreen(auth = auth, onSignedIn = ::updateSession)
        return
    }
    key(active.uid, url, storageSuffix) {
        if (active.needsTour) {
            AccountTour(onFinish = { auth.finishTour(active.uid) })
            return@key
        }
        var signingOut by remember { mutableStateOf(false) }
        SignedInRadar(
            url = url,
            auth = auth,
            identity = active,
            storageSuffix = storageSuffix,
            signingOut = signingOut,
            onSignOut = {
                if (!signingOut && auth.current?.uid == active.uid) {
                    signingOut = true
                    scope.launch {
                        try { auth.signOut(context) }
                        catch (e: CancellationException) { throw e }
                        catch (e: Exception) {
                            // Clearing Android's credential picker can fail after Firebase has signed out.
                            if (auth.current == null) {
                                updateSession(null)
                                feedback.show(RadarNotice.CredentialCleanupFailed)
                            } else if (auth.current?.uid == active.uid) {
                                feedback.show(RadarNotice.SignOutFailed)
                            }
                        } finally {
                            updateSession(auth.current)
                            signingOut = false
                        }
                    }
                }
            }
        )
    }
}

@Composable
private fun SignedInRadar(
    url: String,
    auth: AccountGateway,
    identity: AccountIdentity,
    storageSuffix: String,
    signingOut: Boolean,
    onSignOut: () -> Unit
) {
    val context = LocalContext.current
    val uid = identity.uid
    val feedback = LocalRadarFeedback.current
    val leaving by rememberUpdatedState(signingOut)
    var openAttempt by remember { mutableIntStateOf(0) }
    val controller = remember(uid, auth, url, storageSuffix, openAttempt) {
        runCatching {
            val syncApi = SyncApi(url, BuildConfig.DEBUG)
            val db = SyncStore(context, "radar-account-state$storageSuffix.db")
            AccountController(
                uid, db, syncApi,
                { accountId, refresh -> auth.idToken(accountId, refresh) },
                { accountId -> auth.current?.uid == accountId },
                { db.close() }
            )
        }.getOrNull()
    }
    DisposableEffect(controller) { onDispose { controller?.close() } }
    val api = remember(url, auth, uid, controller) {
        runCatching {
            CatalogApi(url, BuildConfig.DEBUG, onUnauthorized = { controller?.requireAuthentication() }) { refresh ->
                auth.idToken(uid, refresh)
            }
        }.getOrNull()
    }
    if (api == null) {
        AccessUnavailable()
        return
    }
    fun authIssue() = controller?.state?.value?.authIssue == true
    var savedRevision by remember(api) { mutableIntStateOf(0) }
    fun retryAccount() {
        if (controller == null) openAttempt++ else controller.retry()
        savedRevision++
    }
    fun activeSession() = !leaving && auth.current?.uid == uid
    LaunchedEffect(controller, feedback, openAttempt) {
        if (controller == null) {
            if (activeSession()) feedback.show(RadarNotice.LocalLoadFailed)
            return@LaunchedEffect
        }
        controller.events.collect { event ->
            if (activeSession()) feedback.show(event.notice())
        }
    }
    val accountState = controller?.state?.collectAsState()?.value
    var tab by rememberSaveable { mutableStateOf(CatalogTab.Radar) }
    var origin by rememberSaveable { mutableStateOf(CatalogTab.Radar) }
    var showAccount by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    var homeDraft by rememberSaveable { mutableStateOf<String?>(null) }
    // Only the signed-in session may retrieve jobs. Never restore a ticket or
    // unreviewed document from a previous instance of the application.
    var sourceSearch by remember(api) { mutableStateOf<SourceSearch?>(null) }
    var restoring by remember(api) { mutableStateOf(true) }
    var restoreFailed by remember(api) { mutableStateOf(false) }
    var filters by rememberSaveable { mutableStateOf(CatalogFilters()) }
    var filtersOpen by rememberSaveable { mutableStateOf(false) }
    var favoritesOnly by rememberSaveable { mutableStateOf(false) }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    var openedSummary by remember(api) { mutableStateOf<Opportunity?>(null) }
    val homeList = rememberLazyListState()
    val searchList = rememberLazyListState()
    val detailScroll = rememberSaveableStateHolder()
    val catalogDay = rememberCatalogDay()
    val scope = key(catalogDay) { rememberCoroutineScope() }

    // Each day has its own feed and pagination. Editing the search never invalidates the feed.
    val feed = remember(api, catalogDay) { CatalogListState(api::list, debounceMillis = 0).apply { invalidate() } }
    val results = remember(api, catalogDay) { CatalogListState(api::list).apply { invalidate() } }
    val favorites = accountState?.favorites.orEmpty()
    val savedCache = remember(api, catalogDay, savedRevision) { SavedCatalog(api::saved) }
    fun savedList(delay: Long) = CatalogListState({ term, _, applied ->
        savedCache.lookup(favorites, term, applied)
    }, delay).apply { invalidate() }
    val saved = remember(savedCache, favorites) { savedList(0) }
    val savedMatches = remember(savedCache, favorites) { savedList(300) }
    var knownSaved by remember(api) { mutableStateOf<List<Opportunity>>(emptyList()) }
    LaunchedEffect(saved, saved.loading, saved.error) {
        if (!saved.loading && saved.error == null) knownSaved = saved.entries
    }
    val savedEntries = if (saved.loading || saved.error != null) {
        emptyList<Opportunity>().includingSaved(knownSaved + listOfNotNull(openedSummary) + feed.entries + results.entries, favorites)
    } else saved.entries
    val withSaved = remember(feed.entries, savedEntries, favorites) {
        val published = savedEntries.mapTo(mutableSetOf()) { it.id }
        feed.entries.filter { it.id !in favorites || it.id in published }.includingSaved(savedEntries, favorites)
    }
    fun searchCatalog() = when {
        filters.usesFeed(query) -> if (favoritesOnly) saved else feed
        favoritesOnly -> savedMatches
        else -> results
    }
    fun visible(list: CatalogListState) = when (tab) {
        CatalogTab.Radar -> list === feed
        CatalogTab.Search -> !filtersOpen && list === searchCatalog()
        CatalogTab.Detail -> false
    }
    var retryingCatalog by remember(api) { mutableStateOf<CatalogListState?>(null) }
    suspend fun refresh(list: CatalogListState, term: String, generation: Int, applied: CatalogFilters = CatalogFilters()) {
        list.refresh(term, generation, applied)
        if (generation != list.generation || !activeSession()) return
        if (visible(list) && !authIssue()) {
            if (list.error != null) feedback.show(RadarNotice.CatalogFailed)
            else if (retryingCatalog === list) feedback.show(RadarNotice.CatalogUpdated)
        }
        if (retryingCatalog === list) retryingCatalog = null
    }
    val feedGeneration = feed.generation
    LaunchedEffect(feed, feedGeneration) { refresh(feed, "", feedGeneration) }
    val savedGeneration = saved.generation
    LaunchedEffect(saved, savedGeneration) { refresh(saved, "", savedGeneration) }
    val activeList = searchCatalog()
    val activeGeneration = activeList.generation
    LaunchedEffect(activeList, activeGeneration) {
        if (activeList !== feed && activeList !== saved && activeList.needsPage) {
            refresh(activeList, query, activeGeneration, filters)
        }
    }
    fun loadMore() {
        val list = searchCatalog()
        feedback.dismissIfVisible(RadarNotice.MoreFailed)
        list.loadMore(scope) { success ->
            if (tab == CatalogTab.Search && visible(list) && activeSession() && !authIssue()) {
                feedback.show(if (success) RadarNotice.CatalogUpdated else RadarNotice.MoreFailed)
            }
        }
    }
    fun retryCatalog(list: CatalogListState) {
        if (list.next != null) return loadMore()
        feedback.dismissIfVisible(RadarNotice.CatalogFailed)
        retryingCatalog = list
        list.invalidate()
    }
    fun updateSearch(text: String, applied: CatalogFilters, force: Boolean = false) {
        restoring = false
        restoreFailed = false
        homeDraft = null
        val bounded = text.boundedCatalogQuery()
        if (!force && bounded == query && applied == filters) return
        feedback.dismissIfVisible(RadarNotice.CatalogFailed)
        feedback.dismissIfVisible(RadarNotice.MoreFailed)
        retryingCatalog = null
        if (query.trim() != bounded.trim()) sourceSearch = null
        query = bounded
        filters = applied
        results.invalidate()
        savedMatches.invalidate()
        if (force && favoritesOnly) savedRevision++
        if (force && !favoritesOnly && applied.usesFeed(bounded)) feed.invalidate()
        searchList.requestScrollToItem(0)
    }
    fun showSearch(saved: Boolean) {
        updateSearch("", CatalogFilters())
        favoritesOnly = saved
        searchList.requestScrollToItem(0)
        tab = CatalogTab.Search
    }
    fun submitSearch(value: String) {
        val term = value.trim()
        if (!term.isSearchTerm() || !activeSession()) return
        updateSearch(term, filters)
        favoritesOnly = false
        searchList.requestScrollToItem(0)
        tab = CatalogTab.Search
        if (sourceSearch?.busy != true) sourceSearch = SourceSearch()
    }

    val owner = LocalLifecycleOwner.current
    val visibleInterest = tab != CatalogTab.Detail && !favoritesOnly && !filtersOpen && !showAccount && homeDraft == null
    val reconciling = sourceSearch?.needsReconciliation == true
    val latestResults by rememberUpdatedState(results)
    LaunchedEffect(api, owner, tab, reconciling, visibleInterest) {
        if (!visibleInterest) return@LaunchedEffect
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            var previous = sourceSearch
            val initial = restoring && previous == null
            // Only the first restore may fill empty fields. Later visits pick up
            // renewals for the same query without submitting a new search.
            fun canRestore() = activeSession() && homeDraft == null && !filtersOpen && !favoritesOnly &&
                sourceSearch === previous && (if (initial) restoring else previous?.busy == false)
            fun accept(last: LatestSearch?): Boolean {
                if (last == null) {
                    sourceSearch = null
                    return false
                }
                if (query.trim() != last.interest) {
                    if (!initial || query.isNotBlank() || filters.categoryCount > 0) {
                        sourceSearch = null
                        return false
                    }
                    updateSearch(last.interest, filters)
                }
                restoring = false
                restoreFailed = false
                val job = last.search.ticket
                sourceSearch = if (reconciling && job?.pending == true) last.search.copy(waiting = true)
                    else last.search
                if (job != null && (job.phase == SearchPhase.Complete || job.phase == SearchPhase.Partial) &&
                    (job.id != previous?.ticket?.id || previous?.waiting == true)) {
                    latestResults.invalidate(keepVisible = true)
                }
                previous = sourceSearch
                return previous?.needsReconciliation == true
            }
            try {
                observeLatestSourceInterest(reconciling, ::canRestore, api::latestSearch, ::accept)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (initial && canRestore()) restoreFailed = true
            }
        }
    }

    // Only an explicit submission starts a source search. Editing cancels its observer.
    val activeTerm = query.trim().takeIf { sourceSearch?.busy == true }
    val visibleNow by rememberUpdatedState(visibleInterest)
    LaunchedEffect(api, activeTerm) {
        val term = activeTerm ?: return@LaunchedEffect
        val refreshed = trackSourceSearch(term, sourceSearch?.ticket, api::startSearch, api::searchStatus,
            show = {
                if (activeSession() && term == query.trim() && sourceSearch?.busy == true) sourceSearch = it
            },
            canPoll = { visibleNow && owner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) }
        )
        if (refreshed && activeSession() && term == query.trim()) {
            latestResults.invalidate(keepVisible = true)
        }
    }
    val ticket = sourceSearch?.ticket
    LaunchedEffect(api, owner, ticket?.id, ticket?.expiresAt) {
        val expiry = ticket?.expiresAt ?: return@LaunchedEffect
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (!ticket.expired()) delay((expiry - System.currentTimeMillis()).coerceIn(1, 60_000))
            if (activeSession() && sourceSearch?.ticket?.id == ticket.id) {
                sourceSearch = SourceSearch(error = SEARCH_EXPIRED)
            }
        }
    }
    val sourceId = ticket?.takeIf {
        !it.expired() && (it.phase == SearchPhase.Complete || it.phase == SearchPhase.Partial)
    }?.id
    val documents = remember(api, sourceId) {
        sourceId?.let { id -> SourceDocuments { offset -> api.searchDocuments(id, offset) } }
    }
    val visibleDocuments = documents.takeIf { visibleInterest && filters.categoryCount == 0 }
    LaunchedEffect(visibleDocuments, visibleDocuments?.requestedOffset) {
        visibleDocuments?.loadRequested()
        if (visibleDocuments?.expired == true && activeSession() && sourceId == sourceSearch?.ticket?.id) {
            sourceSearch = SourceSearch(error = SEARCH_EXPIRED)
        }
    }

    // Opening a prefetched item reuses even an in-flight detail request. A failed preview
    // stays silent until the user explicitly opens the item, at which point it retries.
    val summary = when {
        accountState?.ready != true -> null
        selected != null -> openedSummary?.takeIf { it.id == selected }
            ?: withSaved.firstOrNull { it.id == selected }
            ?: results.entries.firstOrNull { it.id == selected }
        else -> withSaved.firstOrNull { it.id in favorites } ?: withSaved.firstOrNull()
    }
    // The Edital tab can be chosen before the first catalog page has arrived.
    LaunchedEffect(tab, summary?.id) {
        if (tab == CatalogTab.Detail && selected == null && summary != null) {
            selected = summary.id
            openedSummary = summary
        }
    }
    val detailId = selected ?: summary?.id
    val previews = remember(api, catalogDay) { LruCache<String, CatalogDetailState>(3) }
    val detailState = remember(api, catalogDay, detailId) {
        detailId?.let { previews.get(it) } ?: CatalogDetailState(api::detail).apply {
            invalidate(detailId != null)
        }
    }
    val detailGeneration = detailState.generation
    var retryingDetail by remember(detailState) { mutableStateOf(false) }
    LaunchedEffect(detailState, detailGeneration) {
        if (detailId == null || detailState.item != null || detailState.failed) return@LaunchedEffect
        detailState.refresh(detailId, detailGeneration)
        if (detailGeneration != detailState.generation || !activeSession()) return@LaunchedEffect
        if (selected == null) previews.put(detailId, detailState)
        if (tab == CatalogTab.Detail && !authIssue()) {
            if (detailState.failed) feedback.show(RadarNotice.DetailFailed)
            else if (retryingDetail) feedback.show(RadarNotice.DetailRestored)
        }
        retryingDetail = false
    }
    val focus = detailState.item ?: summary
    fun toggleFavorite(id: String) {
        val item = focus?.takeIf { it.id == id } ?: activeList.entries.firstOrNull { it.id == id }
            ?: withSaved.firstOrNull { it.id == id }
        if (id !in favorites && item != null) {
            knownSaved = knownSaved.filterNot { it.id == id } + item
        }
        controller?.toggle("favorites", id, item?.title)
    }
    fun openDetail(entry: Opportunity?) {
        if (tab == CatalogTab.Detail) return
        origin = tab
        if (entry != null) {
            selected?.takeIf { it != entry.id }?.let { detailScroll.removeState(it) }
            if (entry.id != detailId && previews.get(entry.id)?.failed == true) previews.remove(entry.id)
            selected = entry.id
            openedSummary = entry
        }
        if (selected == detailId && detailState.failed) detailState.invalidate(true)
        tab = CatalogTab.Detail
    }
    fun switchTo(destination: CatalogTab) {
        if (tab == destination) return
        feedback.dismissIfVisible(RadarNotice.DetailFailed)
        if (destination == CatalogTab.Detail) openDetail(focus) else tab = destination
    }
    BackHandler(enabled = !showAccount && !filtersOpen && tab != CatalogTab.Radar) {
        switchTo(if (tab == CatalogTab.Detail) origin else CatalogTab.Radar)
    }

    AccessTheme {
        val palette = catalogPalette()
        Scaffold(
            modifier = Modifier.fillMaxSize().background(AccessPetroleum)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
            containerColor = palette.canvas,
            contentWindowInsets = WindowInsets(0, 0, 0, 0),
            bottomBar = { if (accountState?.ready == true && !filtersOpen) CatalogNavigation(tab, ::switchTo) }
        ) { padding ->
            Box(Modifier.fillMaxSize().padding(padding)) {
                when {
                    accountState?.ready != true || tab == CatalogTab.Radar -> CatalogHome(
                        name = identity.name,
                        account = accountState,
                        accountFailed = controller == null || accountState?.error != null,
                        onRetryAccount = ::retryAccount,
                        catalog = feed,
                        available = withSaved,
                        focus = focus,
                        loadingProgress = detailState.loading,
                        listState = homeList,
                        query = homeDraft ?: query,
                        onQuery = {
                            restoring = false
                            restoreFailed = false
                            homeDraft = it.boundedCatalogQuery()
                            if (homeDraft?.trim() != query.trim()) sourceSearch = null
                        },
                        searchNote = when {
                            restoreFailed -> "Não foi possível recuperar a última busca. Você ainda pode pesquisar."
                            homeDraft == null -> sourceSearch?.message
                            else -> null
                        },
                        onSearch = ::submitSearch,
                        onAccount = { showAccount = true },
                        onShowAll = ::showSearch,
                        onOpen = ::openDetail,
                        onFavorite = ::toggleFavorite,
                        onRetry = { retryCatalog(feed) }
                    )
                    filtersOpen -> CatalogFilterScreen(
                        api = api, query = query, applied = filters, favoritesOnly = favoritesOnly,
                        catalogDay = catalogDay,
                        onDismiss = { filtersOpen = false },
                        onApply = {
                            updateSearch(query, it, force = true)
                            filtersOpen = false
                        }
                    )
                    tab == CatalogTab.Search -> CatalogSearch(
                        catalog = activeList,
                        available = if (activeList === saved) savedEntries else activeList.entries,
                        listState = searchList,
                        favorites = favorites,
                        query = query,
                        onQuery = { updateSearch(it, filters) },
                        sourceSearch = sourceSearch,
                        documents = visibleDocuments,
                        onSubmit = { submitSearch(query) },
                        filters = filters,
                        onOpenFilters = { restoring = false; filtersOpen = true },
                        onFilters = { updateSearch(query, it) },
                        favoritesOnly = favoritesOnly,
                        onFilter = {
                            restoring = false
                            favoritesOnly = it
                            searchList.requestScrollToItem(0)
                        },
                        opened = focus?.takeIf { it.id == selected },
                        onOpen = ::openDetail,
                        onFavorite = ::toggleFavorite,
                        onRetry = { retryCatalog(searchCatalog()) },
                        onMore = ::loadMore
                    )
                    else -> {
                        val current = detailState.item
                        if (current != null) {
                            detailScroll.SaveableStateProvider(current.id) {
                                CatalogDetail(
                                    opportunity = current,
                                    isFavorite = current.id in favorites,
                                    done = accountState.done,
                                    onBack = { switchTo(origin) },
                                    onFavorite = { toggleFavorite(current.id) },
                                    onTopic = { id -> controller?.toggle("progress", id, current.topicLabel(id)) },
                                    syncStatus = accountState.status
                                )
                            }
                        } else CatalogDetailPlaceholder(
                            loading = detailState.loading || (detailId == null && feed.loading),
                            failed = detailState.failed,
                            authIssue = accountState.authIssue,
                            onBack = { switchTo(origin) },
                            onSearch = { showSearch(false) },
                            onRetry = {
                                feedback.dismissIfVisible(RadarNotice.DetailFailed)
                                retryingDetail = true
                                detailState.invalidate(true)
                            }
                        )
                    }
                }
            }
        }
        if (showAccount) {
            val labels = buildMap {
                for (op in withSaved + results.entries + savedMatches.entries + listOfNotNull(focus)) {
                    put(op.id, op.title)
                    for (section in op.sections) for (topic in section.topics) {
                        put(topic.id, "${op.title} · ${section.title} · ${topic.title}")
                    }
                }
            }
            AccountPanel(
                identity = identity,
                state = accountState,
                busy = signingOut,
                message = if (controller == null) RadarNotice.LocalLoadFailed.title else null,
                labels = labels,
                onSignOut = onSignOut,
                onRetry = ::retryAccount,
                onResolve = { kind, id, useLocal -> controller?.resolve(kind, id, useLocal) },
                onClose = { showAccount = false }
            )
        }
    }
}

private fun AccountEvent.notice(): RadarNotice = when (this) {
    AccountEvent.FavoriteSaved -> RadarNotice.FavoriteSaved
    AccountEvent.FavoriteRemoved -> RadarNotice.FavoriteRemoved
    AccountEvent.TopicDone -> RadarNotice.TopicDone
    AccountEvent.TopicReopened -> RadarNotice.TopicReopened
    AccountEvent.ConflictResolved -> RadarNotice.ConflictResolved
    AccountEvent.LocalSaveFailed -> RadarNotice.LocalSaveFailed
    AccountEvent.LocalLoadFailed -> RadarNotice.LocalLoadFailed
    AccountEvent.SyncPending -> RadarNotice.SyncPending
    AccountEvent.SyncUnavailable -> RadarNotice.SyncUnavailable
    AccountEvent.SyncRestored -> RadarNotice.SyncRestored
    AccountEvent.SyncAuth -> RadarNotice.SyncAuth
    AccountEvent.Conflicts -> RadarNotice.Conflicts
    AccountEvent.SyncComplete -> RadarNotice.SyncComplete
    AccountEvent.SyncFailed -> RadarNotice.SyncFailed
}
