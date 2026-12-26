package com.example.radardeeditais

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder
import java.util.GregorianCalendar
import java.util.TimeZone
import java.util.UUID

data class CatalogPage(val items: List<Opportunity>, val nextOffset: Int?)

internal const val CATALOG_SIGN_IN = "Entre novamente para consultar os editais."
internal val Throwable.unauthorized: Boolean get() = this is SyncHttp && status == 401

class CatalogApi(
    base: String,
    allowEmulatorHttp: Boolean = false,
    private val onUnauthorized: () -> Unit = {},
    private val token: suspend (forceRefresh: Boolean) -> String
) {
    private val origin: String
    init {
        val uri = URI(base)
        require(uri.host != null && uri.userInfo == null && uri.query == null && uri.fragment == null && (uri.path.isNullOrEmpty() || uri.path == "/"))
        require(uri.scheme == "https" || (allowEmulatorHttp && uri.scheme == "http" && uri.host == "10.0.2.2"))
        origin = base.trimEnd('/')
    }
    private suspend fun get(path: String): JSONObject = exchange(path, null)

    private suspend fun exchange(path: String, body: ByteArray?): JSONObject = withContext(Dispatchers.IO) {
        authorized { refresh ->
            val bearer = token(refresh)
            currentCoroutineContext().ensureActive()
            request(path, bearer, body)
        }
    }

    internal suspend fun authorized(attempt: suspend (Boolean) -> JSONObject?): JSONObject {
        attempt(false)?.let { return it }
        currentCoroutineContext().ensureActive()
        attempt(true)?.let { return it }
        currentCoroutineContext().ensureActive()
        onUnauthorized()
        throw SyncHttp(401)
    }

    // A missing result signals a 401. Only that response warrants a token refresh.
    private fun request(path: String, bearer: String, body: ByteArray?): JSONObject? {
        require(bearer.isNotBlank() && bearer.length <= 16384 && bearer.none { it == '\r' || it == '\n' })
        val conn = URI(origin + path).toURL().openConnection() as HttpURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 10000
            conn.readTimeout = 15000
            conn.useCaches = false
            conn.setRequestProperty("Accept", "application/json")
            conn.setRequestProperty("Authorization", "Bearer $bearer")
            if (body != null) {
                conn.requestMethod = "POST"
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body) }
            }
            if (conn.responseCode == 401) return null
            if (conn.responseCode != 200) throw SyncHttp(conn.responseCode)
            val out = ByteArrayOutputStream()
            conn.inputStream.use { input ->
                val buffer = ByteArray(8192)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    if (out.size() + n > 2 * 1024 * 1024) throw IllegalStateException("RESPONSE_TOO_LARGE")
                    out.write(buffer, 0, n)
                }
            }
            return JSONObject(out.toString(Charsets.UTF_8.name()))
        } finally { conn.disconnect() }
    }
    internal suspend fun startSearch(query: String): SourceTicket {
        val term = query.trim()
        require(term.isSearchTerm())
        val body = JSONObject().put("q", term).toString().toByteArray(Charsets.UTF_8)
        return parseSourceTicket(exchange("/v1/searches", body))
    }

    internal suspend fun searchStatus(id: String): SourceTicket {
        require(UUID.fromString(id).toString() == id)
        return parseSourceTicket(get("/v1/searches/$id")).also { require(it.id == id) }
    }

    internal suspend fun latestSearch(): LatestSearch? = parseLatestSearch(get("/v1/searches/latest"))

    internal suspend fun searchDocuments(id: String, offset: Int): SourcePage {
        require(UUID.fromString(id).toString() == id && offset in 0..1_000_000)
        return parseSourcePage(get("/v1/searches/$id/documents?limit=20&offset=$offset"), offset)
    }

    suspend fun list(query: String, offset: Int = 0): CatalogPage = list(query, offset, CatalogFilters())

    internal suspend fun list(query: String, offset: Int, filters: CatalogFilters): CatalogPage {
        require(offset in 0..1000000)
        val params = catalogParameters(query, filters)
        val path = "/v1/opportunities?$params&limit=20&offset=$offset"
        val json = if (query.isBlank()) get(path) else try {
            get("$path&order=upcoming")
        } catch (e: SyncHttp) {
            // Older catalogues reject unknown sort parameters. Retain every filter.
            if (e.status != 400) throw e
            get(path)
        }
        val items = json.getJSONArray("items").objects().map { parse(it, false) }
        val next = if (json.isNull("nextOffset")) null else json.getInt("nextOffset")
        require(next == null || next > offset)
        return CatalogPage(items, next)
    }

    internal suspend fun saved(ids: List<String>, query: String, filters: CatalogFilters): List<Opportunity> {
        val params = savedParameters(ids, query, filters)
        return get("/v1/opportunities?$params").getJSONArray("items").objects().map { parse(it, false) }
    }

    internal suspend fun filters(): CatalogOptions = parseOptions(get("/v1/opportunities/filters"))

    internal suspend fun count(query: String, filters: CatalogFilters): Int {
        val result = get("/v1/opportunities/count?${catalogParameters(query, filters)}")
        return result.getInt("count").also { require(it >= 0) }
    }

    suspend fun detail(id: String): Opportunity {
        val canonical = UUID.fromString(id).toString()
        val item = parse(get("/v1/opportunities/$canonical"), true)
        require(item.id == canonical)
        return item
    }
    internal fun parse(obj: JSONObject, details: Boolean): Opportunity {
        val id = UUID.fromString(obj.getString("id")).toString()
        val source = obj.getJSONObject("source")
        val sourceUrl = source.getString("url")
        val sourceUri = URI(sourceUrl)
        require(sourceUri.scheme == "https" && sourceUri.host != null && sourceUri.userInfo == null)
        val page = source.getInt("page")
        val sha = source.getString("sha256")
        require(page > 0 && sha.matches(Regex("[0-9a-f]{64}")))
        val sections = if (!details) emptyList() else obj.getJSONArray("sections").objects().map { s ->
            val topics = s.getJSONArray("topics").objects().map { t ->
                val start = t.getInt("page_start"); val end = t.getInt("page_end")
                require(start > 0 && end >= start)
                Topic(UUID.fromString(t.getString("id")).toString(), t.getString("title"), start, end)
            }
            Section(s.getString("title"), topics, UUID.fromString(s.getString("id")).toString())
        }
        val status = obj.text("registrationStatus")
        return Opportunity(
            id, obj.getString("title"), obj.getString("organization"), obj.getString("area"),
            sections, sourceUrl, page, sha, details,
            board = obj.text("board"), uf = obj.text("uf")?.takeIf { it in ufNames },
            registrationStart = obj.text("registrationStart"), registrationEnd = obj.text("registrationEnd"),
            registrationStatus = RegistrationStatus.entries.firstOrNull { it.wireValue == status },
            summary = if (details) obj.optJSONObject("summary")?.toSummary() else null
        )
    }
}

// Keep the document accessible if a partial summary has a missing or invalid citation.
private fun JSONObject.toSummary(): OpportunitySummary? {
    fun cited(key: String, limit: Int): CitedValue? {
        val field = optJSONObject(key) ?: return null
        val page = field.opt("page") as? Int ?: return null
        val value = field.text("value") ?: return null
        if (page !in 1..2000 || value.length > limit || value.any { it.isISOControl() }) return null
        return CitedValue(value, page)
    }
    val exam = cited("examDate", 10)?.takeIf { it.value.validCivilDate() }
    val summary = OpportunitySummary(cited("role", 200), cited("salary", 500), exam)
    return summary.takeIf { it.role != null || it.salary != null || it.examDate != null }
}

internal fun String.validCivilDate(): Boolean {
    if (formattedDate() == null) return false
    val (year, month, day) = split('-').map { it.toInt() }
    return runCatching {
        GregorianCalendar(TimeZone.getTimeZone("UTC")).apply {
            clear()
            isLenient = false
            set(year, month - 1, day)
        }.timeInMillis
    }.isSuccess
}

internal fun savedParameters(ids: List<String>, query: String, filters: CatalogFilters): String {
    require(ids.size in 1..100 && ids.distinct().size == ids.size)
    return buildString {
        append(catalogParameters(query, filters))
        for (id in ids) {
            require(UUID.fromString(id).toString() == id)
            append("&id=").append(id)
        }
        append("&limit=100&offset=0")
    }
}
private fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }
private fun JSONObject.text(key: String): String? = (opt(key) as? String)?.trim()?.takeIf { it.isNotEmpty() }

internal fun parseOptions(json: JSONObject): CatalogOptions {
    fun choices(name: String): List<String> {
        val values = json.getJSONArray(name)
        return (0 until values.length()).mapNotNull { values.opt(it) as? String }
            .map { it.trim() }.filter { it.isNotEmpty() && it.codePointCount(0, it.length) <= 200 && '\u0000' !in it }
            .distinct()
    }
    return CatalogOptions(choices("boards"), choices("ufs").filter { it in ufNames }, choices("areas"))
}

// Use exactly the same predicate for the preview count and every page of results.
internal fun catalogParameters(query: String, filters: CatalogFilters): String {
    require(query.codePointCount(0, query.length) <= 100 && '\u0000' !in query)
    return buildList<String> {
        fun parameter(key: String, value: String) = add("$key=${URLEncoder.encode(value, "UTF-8")}")
        parameter("q", query.trim())
        filters.boards.sorted().forEach { parameter("board", it) }
        filters.ufs.sorted().forEach { parameter("uf", it) }
        filters.areas.sorted().forEach { parameter("area", it) }
        filters.registrationStatus?.let { parameter("registrationStatus", it.wireValue) }
        filters.deadlineDays?.let { parameter("deadlineDays", it.toString()) }
    }.joinToString("&")
}
