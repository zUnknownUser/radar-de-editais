package com.example.radardeeditais
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
data class AccountConflict(val kind: String, val entry: SyncEntry)
data class AccountViewState(
    val ready: Boolean = false, val favorites: Set<String> = emptySet(),
    val done: Set<String> = emptySet(), val conflicts: List<AccountConflict> = emptyList(),
    val status: String = "Carregando conta", val error: String? = null
)
private sealed interface Change {
    data class Edit(val kind: String, val id: String, val value: Boolean) : Change
    data class Resolve(val kind: String, val id: String, val useLocal: Boolean) : Change
}
class AccountController(private val uid: String, private val store: StateStore,
                        api: StateApi, token: suspend (String, Boolean) -> String,
                        current: (String) -> Boolean, private val closeStore: () -> Unit) {
    private val lock = Any()
    private var queued = 0
    private var closed = false
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val edits = Channel<Change>(Channel.UNLIMITED)
    private val signals = Channel<Unit>(Channel.CONFLATED)
    private val engine = SyncEngine(api, store, token, current)
    private val mutable = MutableStateFlow(AccountViewState())
    val state: StateFlow<AccountViewState> = mutable
    private fun change(f: (AccountViewState) -> AccountViewState) = synchronized(lock) { mutable.value = f(mutable.value) }
    private fun refresh() = synchronized(refreshLock) {
        val favorites = store.list(uid, "favorites")
        val progress = store.list(uid, "progress")
        val conflicts = favorites.filter { it.conflict != null }.map { AccountConflict("favorites", it) } +
            progress.filter { it.conflict != null }.map { AccountConflict("progress", it) }
        synchronized(lock) {
            if (queued == 0) mutable.value = mutable.value.copy(
                ready = true, favorites = favorites.filter { it.value }.map { it.id }.toSet(),
                done = progress.filter { it.value }.map { it.id }.toSet(), conflicts = conflicts)
        }
    }
    fun toggle(kind: String, id: String) = synchronized(lock) {
        require(kind == "favorites" || kind == "progress")
        if (closed || !mutable.value.ready) return@synchronized
        val old = mutable.value
        val set = if (kind == "favorites") old.favorites else old.done
        val value = id !in set
        val next = if (value) set + id else set - id
        queued++
        mutable.value = if (kind == "favorites") old.copy(favorites = next, error = null, status = "Salvando localmente") else old.copy(done = next, error = null, status = "Salvando localmente")
        if (edits.trySend(Change.Edit(kind, id, value)).isFailure) { queued--; mutable.value = old.copy(error = "Não foi possível salvar") }
    }
    fun resolve(kind: String, id: String, useLocal: Boolean) = synchronized(lock) {
        if (closed || !mutable.value.ready) return@synchronized
        queued++
        if (edits.trySend(Change.Resolve(kind, id, useLocal)).isFailure) { queued--; mutable.value = mutable.value.copy(error = "Não foi possível salvar") }
    }
    fun retry() { scope.launch { try { refresh(); signals.trySend(Unit) } catch (e: Exception) { change { it.copy(error = "Erro local") } } } }
    private val refreshLock = Any()
    private val syncJob = scope.launch {
        var backoff = 2000L
        for (ignored in signals) {
            change { it.copy(status = "Sincronizando") }
            try {
                val report = engine.sync(uid)
                refresh()
                change { it.copy(status = when {
                    queued > 0 -> "Salvando localmente"
                    report.conflicts > 0 -> "Conflitos para revisar"
                    report.pending > 0 -> "Altera\u00e7\u00f5es pendentes"
                    else -> "Sincronizado"
                }) }
                backoff = 2000L
                if (report.pending > report.conflicts) signals.trySend(Unit)
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                change { it.copy(status = "Sincroniza\u00e7\u00e3o pendente") }
                delay(backoff)
                backoff = (backoff * 2).coerceAtMost(60000L)
                signals.trySend(Unit)
            }
        }
    }
    init {
        scope.launch {
            try {
                try { refresh(); signals.trySend(Unit) }
                catch (e: Exception) { change { it.copy(error = "Não foi possível abrir os dados locais") } }
                for (event in edits) {
                    var saved = false
                    try {
                        when (event) {
                            is Change.Edit -> store.edit(uid, event.kind, event.id, event.value)
                            is Change.Resolve -> store.resolve(uid, event.kind, event.id, event.useLocal)
                        }
                        saved = true
                    } catch (e: Exception) { change { it.copy(error = "Não foi possível salvar") } }
                    finally { synchronized(lock) { queued-- } }
                    try { refresh() } catch (e: Exception) { change { it.copy(error = "Não foi possível ler os dados locais") } }
                    if (saved) signals.trySend(Unit)
                }
            } finally {
                syncJob.cancelAndJoin()
                closeStore()
                scope.cancel()
            }
        }
    }
    fun close() = synchronized(lock) {
        if (!closed) { closed = true; edits.close(); signals.close(); syncJob.cancel() }
    }
}
