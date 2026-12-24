package com.example.radardeeditais
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.receiveAsFlow

internal enum class AccountEvent {
    FavoriteSaved, FavoriteRemoved, TopicDone, TopicReopened, ConflictResolved,
    LocalSaveFailed, LocalLoadFailed, SyncPending, SyncRestored, SyncAuth,
    Conflicts, SyncUnavailable, SyncComplete, SyncFailed
}

private const val READ_ERROR = "Não foi possível ler os dados locais."
private const val AUTH_STATUS = "Entre novamente para sincronizar"

data class AccountConflict(val kind: String, val entry: SyncEntry)
data class AccountViewState(
    val ready: Boolean = false, val favorites: Set<String> = emptySet(),
    val done: Set<String> = emptySet(), val conflicts: List<AccountConflict> = emptyList(),
    val status: String = "Carregando conta", val error: String? = null, val unavailable: Int = 0,
    val authIssue: Boolean = false
)
private sealed interface Change {
    data class Edit(val kind: String, val id: String, val value: Boolean, val label: String?) : Change
    data class Resolve(val kind: String, val id: String, val useLocal: Boolean) : Change
}
class AccountController(private val uid: String, private val store: StateStore,
                        api: StateApi, token: suspend (String, Boolean) -> String,
                        current: (String) -> Boolean, private val closeStore: () -> Unit,
                        private val initialRetryMillis: Long = 2000L) {
    private val lock = Any()
    private var queued = 0
    private var closed = false
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val edits = Channel<Change>(Channel.UNLIMITED)
    private val signals = Channel<Unit>(Channel.CONFLATED)
    private val manualRequested = AtomicBoolean(false)
    private val eventQueue = Channel<AccountEvent>(Channel.BUFFERED)
    internal val events = eventQueue.receiveAsFlow()
    private fun emit(event: AccountEvent) { eventQueue.trySend(event) }
    private val mutable = MutableStateFlow(AccountViewState())
    private val engine = SyncEngine(api, store, token) { !mutable.value.authIssue && current(it) }
    val state: StateFlow<AccountViewState> = mutable
    private fun change(f: (AccountViewState) -> AccountViewState) = synchronized(lock) {
        val next = f(mutable.value)
        mutable.value = if (next.authIssue) next.copy(status = AUTH_STATUS) else next
    }
    private val refreshLock = Any()
    private fun refresh(manual: Boolean = false): Boolean = try {
        readState(manual)
        true
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        change {
            if (manual || it.error != READ_ERROR) emit(AccountEvent.LocalLoadFailed)
            it.copy(error = READ_ERROR, status = "Erro local")
        }
        false
    }

    private fun readState(manual: Boolean) = synchronized(refreshLock) {
        val favorites = store.list(uid, "favorites")
        val progress = store.list(uid, "progress")
        val conflicts = favorites.filter { it.conflict != null }.map { AccountConflict("favorites", it) } +
            progress.filter { it.conflict != null }.map { AccountConflict("progress", it) }
        synchronized(lock) {
            val old = mutable.value
            if (queued == 0) mutable.value = old.copy(
                error = if (manual || old.error == READ_ERROR) null else old.error,
                ready = true, favorites = favorites.filter { it.value }.map { it.id }.toSet(),
                done = progress.filter { it.value }.map { it.id }.toSet(), conflicts = conflicts)
        }
    }
    fun toggle(kind: String, id: String, label: String? = null) = synchronized(lock) {
        require(kind == "favorites" || kind == "progress")
        if (closed || !mutable.value.ready) return@synchronized
        val old = mutable.value
        val set = if (kind == "favorites") old.favorites else old.done
        val value = id !in set
        val next = if (value) set + id else set - id
        queued++
        change {
            if (kind == "favorites") old.copy(favorites = next, error = null, status = "Salvando localmente")
            else old.copy(done = next, error = null, status = "Salvando localmente")
        }
        if (edits.trySend(Change.Edit(kind, id, value, label)).isFailure) {
            queued--
            mutable.value = old.copy(error = "Não foi possível salvar")
            emit(AccountEvent.LocalSaveFailed)
        }
    }
    fun resolve(kind: String, id: String, useLocal: Boolean) = synchronized(lock) {
        if (closed || !mutable.value.ready) return@synchronized
        queued++
        if (edits.trySend(Change.Resolve(kind, id, useLocal)).isFailure) {
            queued--
            mutable.value = mutable.value.copy(error = "Não foi possível salvar")
            emit(AccountEvent.LocalSaveFailed)
        }
    }
    // Several catalog requests and the sync loop can receive a second 401 together.
    internal fun requireAuthentication() = synchronized(lock) {
        if (closed || mutable.value.authIssue) return@synchronized
        mutable.value = mutable.value.copy(authIssue = true, status = AUTH_STATUS)
        emit(AccountEvent.SyncAuth)
    }
    fun retry() {
        synchronized(lock) {
            if (closed) return
            mutable.value = mutable.value.copy(authIssue = false)
            manualRequested.set(true)
            signals.trySend(Unit)
        }
    }

    private val syncJob = scope.launch {
        var backoff = initialRetryMillis
        var issue: AccountEvent? = null
        for (ignored in signals) {
            val manual = manualRequested.getAndSet(false)
            if (mutable.value.authIssue || (manual && !refresh(manual = true))) continue
            val previousConflicts = mutable.value.conflicts.size
            val previousUnavailable = mutable.value.unavailable
            change { it.copy(status = "Sincronizando") }
            try {
                val report = engine.sync(uid, manual)
                if (!refresh()) continue
                val saving = synchronized(lock) {
                    if (mutable.value.authIssue) return@synchronized null
                    mutable.value = mutable.value.copy(unavailable = report.unavailable, status = when {
                        queued > 0 -> "Salvando localmente"
                        report.conflicts > 0 -> "Conflitos para revisar"
                        report.unavailable > 0 -> "Itens indisponíveis"
                        report.pending > 0 -> "Alterações pendentes"
                        else -> "Sincronizado"
                    })
                    queued > 0
                } ?: continue
                when {
                    report.conflicts > 0 && (manual || report.conflicts > previousConflicts) -> emit(AccountEvent.Conflicts)
                    report.unavailable > 0 && (manual || report.unavailable > previousUnavailable) -> emit(AccountEvent.SyncUnavailable)
                    manual && (saving || report.pending > 0) -> emit(AccountEvent.SyncPending)
                    manual -> emit(AccountEvent.SyncComplete)
                    (issue != null || previousUnavailable > 0) && report.pending == 0 && !saving -> emit(AccountEvent.SyncRestored)
                }
                issue = null
                backoff = initialRetryMillis
                if (report.retryable > 0) signals.trySend(Unit)
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                // The engine has already retried with a refreshed Firebase token.
                if (e is SyncHttp && e.status == 401) {
                    requireAuthentication()
                    continue
                }
                if (mutable.value.authIssue) continue
                change { it.copy(status = "Sincronização pendente") }
                if (manual) emit(AccountEvent.SyncFailed)
                else if (issue != AccountEvent.SyncPending) emit(AccountEvent.SyncPending)
                issue = AccountEvent.SyncPending
                // Automatic edits coalesce during backoff. A manual retry wakes it immediately.
                withTimeoutOrNull(backoff) {
                    while (!manualRequested.get()) {
                        if (signals.receiveCatching().isClosed) break
                    }
                }
                backoff = (backoff * 2).coerceAtMost(60000L)
                signals.trySend(Unit)
            }
        }
    }
    init {
        scope.launch {
            try {
                if (refresh()) signals.trySend(Unit)
                for (event in edits) {
                    val saved = try {
                        when (event) {
                            is Change.Edit -> {
                                store.edit(uid, event.kind, event.id, event.value, event.label)
                                when (event.kind) {
                                    "favorites" -> if (event.value) AccountEvent.FavoriteSaved else AccountEvent.FavoriteRemoved
                                    else -> if (event.value) AccountEvent.TopicDone else AccountEvent.TopicReopened
                                }
                            }
                            is Change.Resolve -> {
                                store.resolve(uid, event.kind, event.id, event.useLocal)
                                AccountEvent.ConflictResolved
                            }
                        }
                    } catch (_: Exception) {
                        change { it.copy(error = "Não foi possível salvar", status = "Erro local") }
                        null
                    } finally { synchronized(lock) { queued-- } }
                    if (saved != null) change {
                        if (queued == 0) it.copy(status = "Alterações pendentes", error = null) else it
                    }
                    emit(saved ?: AccountEvent.LocalSaveFailed)
                    refresh()
                    if (saved != null) signals.trySend(Unit)
                }
            } finally {
                syncJob.cancelAndJoin()
                closeStore()
                scope.cancel()
            }
        }
    }
    fun close() = synchronized(lock) {
        if (!closed) {
            closed = true
            eventQueue.cancel()
            edits.close()
            signals.close()
            syncJob.cancel()
        }
    }
}
