package com.example.radardeeditais
import android.app.Activity
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
@Composable
fun RemoteRadarApp(url: String, accountOverride: AccountGateway? = null, storageSuffix: String = "") {
    require(storageSuffix.isEmpty() || BuildConfig.DEBUG)
    val api = remember(url) { runCatching { CatalogApi(url, BuildConfig.DEBUG) }.getOrNull() }
    if (api == null) {
        Column(Modifier.padding(24.dp)) { Text("Endere\u00e7o do cat\u00e1logo inv\u00e1lido. Configure uma origem HTTPS.") }
        return
    }
    val context = LocalContext.current
    val store = remember(context) { LocalProgressStore(context.applicationContext) }
    var guestFavorites by remember { mutableStateOf(store.read("catalog_favorites$storageSuffix")) }
    var guestDone by remember { mutableStateOf(store.read("catalog_topics$storageSuffix")) }
    val auth = remember(context, accountOverride) { accountOverride ?: runCatching { FirebaseAccount.configured(context) }.getOrNull() }
    var identity by remember(auth) { mutableStateOf(auth?.current) }
    var authBusy by remember { mutableStateOf(false) }
    var authMessage by remember { mutableStateOf<String?>(null) }
    DisposableEffect(auth) {
        val remove = auth?.listen { identity = it }
        onDispose { remove?.invoke() }
    }
    val controller = remember(identity?.uid, auth, url) {
        val uid = identity?.uid
        if (uid == null || auth == null) null else runCatching {
            val syncApi = SyncApi(url, BuildConfig.DEBUG)
            val db = SyncStore(context, "radar-account-state$storageSuffix.db")
            AccountController(uid, db, syncApi, { u, refresh -> auth.idToken(u, refresh) },
                { u -> auth.current?.uid == u }, { db.close() })
        }.getOrNull()
    }
    DisposableEffect(controller) { onDispose { controller?.close() } }
    var query by rememberSaveable { mutableStateOf("") }
    var favoritesOnly by rememberSaveable { mutableStateOf(false) }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    var entries by remember { mutableStateOf<List<Opportunity>>(emptyList()) }
    var next by remember { mutableStateOf<Int?>(null) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var generation by remember { mutableIntStateOf(0) }
    var detail by remember { mutableStateOf<Opportunity?>(null) }
    var detailLoading by remember { mutableStateOf(false) }
    var detailError by remember { mutableStateOf(false) }
    var detailRetry by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    fun toggleFavorite(id: String) { if (identity != null) controller?.toggle("favorites", id) else { guestFavorites = if (id in guestFavorites) guestFavorites - id else guestFavorites + id; store.write("catalog_favorites$storageSuffix", guestFavorites) } }
    fun toggleTopic(id: String) { if (identity != null) controller?.toggle("progress", id) else { guestDone = if (id in guestDone) guestDone - id else guestDone + id; store.write("catalog_topics$storageSuffix", guestDone) } }
    LaunchedEffect(query, generation) {
        entries = emptyList(); next = null; error = null; loading = true
        try {
            delay(300)
            val page = api.list(query.trim())
            entries = page.items; next = page.nextOffset
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { error = "N\u00e3o foi poss\u00edvel carregar o cat\u00e1logo." }
        finally { loading = false }
    }
    LaunchedEffect(selected, detailRetry) {
        detail = null; detailError = false
        val id = selected ?: return@LaunchedEffect
        detailLoading = true
        try { detail = api.detail(id) }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { detailError = true }
        finally { detailLoading = false }
    }
    val accountState = key(identity?.uid) { controller?.state?.collectAsState()?.value }
    val favorites = if (identity == null) guestFavorites else accountState?.favorites ?: emptySet()
    val done = if (identity == null) guestDone else accountState?.done ?: emptySet()
    BackHandler(enabled = selected != null) { selected = null }
    val labels = buildMap {
        for (op in entries + listOfNotNull(detail)) {
            put(op.id, op.title)
            for (section in op.sections) for (topic in section.topics) put(topic.id, topic.title)
        }
    }
    Scaffold(topBar = {
        AccountPanel(
            identity, auth != null, accountState, authBusy,
            authMessage ?: if (identity != null && controller == null) "N\u00e3o foi poss\u00edvel abrir a conta." else null,
            labels,
            onEmailAuth = { email, password, create ->
                if (auth != null && !authBusy) {
                    authBusy = true; authMessage = null
                    scope.launch {
                        try { identity = if (create) auth.registerEmail(email, password) else auth.signInEmail(email, password) }
                        catch (e: CancellationException) { throw e }
                        catch (e: Exception) { authMessage = "Não foi possível concluir. Confira os dados e a conexão." }
                        finally { authBusy = false }
                    }
                }
            },
            onResetPassword = { email ->
                if (auth != null && !authBusy) {
                    authBusy = true; authMessage = null
                    scope.launch {
                        try { auth.resetPassword(email); authMessage = "Se houver uma conta para esse e-mail, verifique sua caixa de entrada." }
                        catch (e: CancellationException) { throw e }
                        catch (e: Exception) { authMessage = "Não foi possível solicitar a redefinição. Confira o e-mail e a conexão." }
                        finally { authBusy = false }
                    }
                }
            },
            onSignOut = {
                if (auth != null && !authBusy) {
                    authBusy = true; authMessage = null
                    scope.launch {
                        try { auth.signOut(context) }
                        catch (e: CancellationException) { throw e }
                        catch (e: Exception) { authMessage = "N\u00e3o foi poss\u00edvel concluir a sa\u00edda." }
                        finally { identity = auth.current; authBusy = false }
                    }
                }
            },
            onRetry = { controller?.retry() },
            onResolve = { kind, id, useLocal -> controller?.resolve(kind, id, useLocal) }
        )
    }) { padding ->
        if (identity != null && accountState?.ready != true) {
            Column(Modifier.padding(padding).padding(24.dp)) {
                Text(if (controller == null) "N\u00e3o foi poss\u00edvel abrir a conta." else "Carregando conta...")
                accountState?.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        } else if (selected == null) {
            val visible = if (favoritesOnly) entries.filter { it.id in favorites } else entries
            HomeV4(visible, null, favorites, done, query, { query = it.take(100); generation++ }, favoritesOnly, { favoritesOnly = !favoritesOnly }, { selected = it }, ::toggleFavorite, Modifier.padding(padding), demo = false, loading = loading, error = error, hasMore = next != null, onRetry = { generation++ }, onMore = {
                val offset = next
                if (!loading && offset != null) {
                    val activeGeneration = generation
                    val activeQuery = query.trim()
                    loading = true; error = null
                    scope.launch {
                        try {
                            val page = api.list(activeQuery, offset)
                            if (generation == activeGeneration) { entries = (entries + page.items).distinctBy { it.id }; next = page.nextOffset }
                        } catch (e: CancellationException) { throw e }
                        catch (e: Exception) { if (generation == activeGeneration) error = "N\u00e3o foi poss\u00edvel carregar mais resultados." }
                        finally { if (generation == activeGeneration) loading = false }
                    }
                }
            })
        } else {
            val current = detail
            if (current != null) DetailV3(current, current.id in favorites, done, { selected = null }, { toggleFavorite(current.id) }, ::toggleTopic, Modifier.padding(padding))
            else Column(Modifier.padding(padding).padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                TextButton(onClick = { selected = null }) { Text("Voltar") }
                if (detailLoading) Text("Carregando detalhe...")
                if (detailError) { Text("N\u00e3o foi poss\u00edvel carregar o detalhe."); TextButton(onClick = { detailRetry++ }) { Text("Tentar novamente") } }
            }
        }
    }
}
