package com.example.radardeeditais

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

private val termCharacter = Regex("[\\p{L}\\p{N}]")
private val utcTimestamp = Regex("""\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z""")
internal const val SEARCH_EXPIRED = "Este resultado expirou. A atualização automática depende do serviço de busca. Você pode buscar novamente."

internal fun String.boundedCatalogQuery(): String {
    val cleaned = replace("\u0000", "")
    return if (cleaned.codePointCount(0, cleaned.length) <= 100) cleaned
        else cleaned.substring(0, cleaned.offsetByCodePoints(0, 100))
}

internal fun String.isSearchTerm(): Boolean = codePointCount(0, length) in 2..100 &&
    none { it.isISOControl() } && termCharacter.containsMatchIn(this)

internal enum class SearchPhase(val wire: String) {
    Queued("queued"), Running("running"), Complete("complete"), Partial("partial"), Failed("failed")
}

internal data class SourceTicket(
    val id: String,
    val phase: SearchPhase,
    val checked: Int,
    val total: Int,
    val cached: Int,
    val expiresAt: Long?
) {
    val pending get() = phase == SearchPhase.Queued || phase == SearchPhase.Running
    fun expired(now: Long = System.currentTimeMillis()) = expiresAt != null && now >= expiresAt
}

internal fun parseSourceTimestamp(value: String): Long {
    require(utcTimestamp.matches(value))
    return requireNotNull(SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
        isLenient = false
    }.parse(value)).time
}

internal fun parseSourceTicket(json: JSONObject): SourceTicket {
    val id = json.getString("id")
    require(UUID.fromString(id).toString() == id)
    val phase = SearchPhase.entries.first { it.wire == json.getString("state") }
    val total = json.get("sourcesTotal") as Int
    val checked = json.get("sourcesChecked") as Int
    val cached = json.get("sourcesCached") as Int
    require(checked in 0..total && cached in 0..checked)
    val expiry = if (json.has("expiresAt")) parseSourceTimestamp(json.getString("expiresAt")) else null
    return SourceTicket(id, phase, checked, total, cached, expiry)
}

internal data class LatestSearch(val interest: String, val search: SourceSearch)

// At most one lookup in flight. Keep checking slow jobs and expired interests
// in the foreground, without repeating a POST or restarting fast status polling.
internal suspend fun observeLatestSourceInterest(
    reconciling: Boolean,
    current: () -> Boolean,
    load: suspend () -> LatestSearch?,
    accept: (LatestSearch?) -> Boolean,
    pause: suspend (Long) -> Unit = { delay(it) }
) {
    var wait = 0L
    do {
        if (wait > 0) pause(wait)
        wait = (wait * 2).coerceIn(60_000L, 240_000L)
        currentCoroutineContext().ensureActive()
        if (!current()) return
        val latest = try {
            load()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (!reconciling || (e as? SyncHttp)?.status in setOf(400, 401, 403, 404)) throw e
            continue
        }
        currentCoroutineContext().ensureActive()
        if (!current() || !accept(latest)) return
    } while (reconciling)
}

internal fun parseLatestSearch(json: JSONObject): LatestSearch? {
    if (json.isNull("interest")) return null
    val term = (json.get("interest") as String).trim()
    require(term.isSearchTerm() && json.has("job"))
    val ticket = if (json.isNull("job")) null else parseSourceTicket(json.getJSONObject("job"))
    val search = if (ticket == null || ticket.expired()) SourceSearch(error = SEARCH_EXPIRED) else SourceSearch(ticket)
    return LatestSearch(term, search)
}

internal data class SourceSearch(
    val ticket: SourceTicket? = null,
    val error: String? = null,
    val waiting: Boolean = false
) {
    val needsReconciliation get() = waiting || error == SEARCH_EXPIRED
    val busy get() = !waiting && error == null && ticket?.pending != false
    val message: String get() {
        if (error != null) return error
        if (waiting) return "Aguardando a conclusão. O Radar voltará a consultar o andamento."
        val job = ticket ?: return "Solicitando busca nas fontes cadastradas…"
        val count = "${job.checked} de ${job.total} fontes"
        val reused = if (job.cached > 0) " Consultas anteriores aproveitadas · ${job.cached}." else ""
        return when (job.phase) {
            SearchPhase.Queued -> "Busca na fila. Você pode continuar usando o Radar."
            SearchPhase.Running -> "Busca em andamento · $count"
            SearchPhase.Complete -> "Busca concluída · $count.$reused"
            SearchPhase.Partial -> "Busca parcial · $count. Não foi possível verificar todas as fontes ou documentos.$reused"
            SearchPhase.Failed -> "Não foi possível concluir a busca nas fontes. Tente novamente mais tarde."
        }
    }
}

// Only the initial minute uses the fast cadence. The foreground observer
// then checks the account's latest job, including replacement jobs.
internal suspend fun trackSourceSearch(
    term: String,
    saved: SourceTicket?,
    start: suspend (String) -> SourceTicket,
    poll: suspend (String) -> SourceTicket,
    show: (SourceSearch) -> Unit,
    canPoll: () -> Boolean = { true }
): Boolean {
    var last = saved
    try {
        val terminal = withTimeoutOrNull(60_000) {
            var job = if (saved == null) start(term) else if (saved.expired() || !canPoll()) saved else poll(saved.id)
            while (job.pending && !job.expired()) {
                currentCoroutineContext().ensureActive()
                last = job
                if (!canPoll()) return@withTimeoutOrNull null
                show(SourceSearch(job))
                delay(3000)
                if (job.expired()) break
                if (!canPoll()) return@withTimeoutOrNull null
                job = poll(job.id)
            }
            job
        }
        currentCoroutineContext().ensureActive()
        if (terminal == null) {
            if (last != null) show(SourceSearch(last, waiting = true))
            else show(SourceSearch(error = "Sem confirmação de início. Toque em Buscar para tentar novamente."))
            return false
        }
        if (terminal.expired()) {
            show(SourceSearch(error = SEARCH_EXPIRED))
            return false
        }
        show(SourceSearch(terminal))
        return terminal.phase == SearchPhase.Complete || terminal.phase == SearchPhase.Partial
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        currentCoroutineContext().ensureActive()
        val message = when ((e as? SyncHttp)?.status) {
            401 -> CATALOG_SIGN_IN
            400 -> "Confira o nome do concurso e tente novamente."
            404 -> if (last != null) SEARCH_EXPIRED else "Busca nas fontes indisponível."
            429 -> "Limite de buscas atingido. Tente novamente mais tarde."
            else -> {
                if (last?.pending == true) {
                    show(SourceSearch(last, waiting = true))
                    return false
                }
                "Busca nas fontes indisponível. Toque em Buscar para tentar novamente."
            }
        }
        show(SourceSearch(error = message))
        return false
    }
}
