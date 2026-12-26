package com.example.radardeeditais

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import org.json.JSONObject
import java.net.URI

// A discovery has no public opportunity ID and cannot be saved or marked as studied.
internal data class DocumentEvidence(val label: String, val citation: CitedValue)
internal data class SourceDocument(
    val id: String, val title: String, val organization: String, val notice: String,
    val url: String, val sha256: String, val page: Int, val evidence: List<DocumentEvidence>,
    val laterPublication: Boolean, val observedAt: Long? = null, val originUrl: String? = null,
    val publishedOn: String? = null
)
internal data class SourcePage(val items: List<SourceDocument>, val nextOffset: Int?)

private val hash = Regex("[0-9a-f]{64}")
private val approvedHosts = setOf(
    "www.gov.br", "concursos.ufopa.edu.br", "progep.ufc.br", "www.ufsm.br", "jaguariaiva.pr.gov.br"
)

private fun JSONObject.nonBlank(key: String) = (get(key) as String).also { require(it.isNotBlank()) }
private fun JSONObject.pageNumber() = (get("page") as Int).also { require(it in 1..2000) }

private fun officialUri(url: String): URI {
    require(url.length <= 2048 && '%' !in url)
    val uri = URI(url)
    require(uri.scheme == "https" && uri.host in approvedHosts && uri.port == -1 &&
        uri.userInfo == null && uri.query == null && uri.fragment == null &&
        uri.rawAuthority == uri.host && uri.rawPath.startsWith("/"))
    return uri
}

private fun parseDocument(item: JSONObject): SourceDocument {
    require(item.getString("reviewStatus") == "unreviewed")
    val source = item.getJSONObject("source")
    val url = source.nonBlank("url")
    val uri = officialUri(url)
    val origin = if (item.isNull("originUrl")) null else item.nonBlank("originUrl").also {
        require(it != url && officialUri(it).host == uri.host)
    }
    val observed = if (item.isNull("observedAt")) null else parseSourceTimestamp(item.nonBlank("observedAt"))
    val published = if (item.isNull("publishedOn")) null else item.nonBlank("publishedOn").also {
        require(it.validCivilDate())
    }
    val id = item.nonBlank("id")
    val sha = source.nonBlank("sha256")
    require(hash.matches(id) && id == sha)
    val cited = item.getJSONArray("evidence")
    val evidence = List(cited.length()) { i ->
        val field = cited.getJSONObject(i)
        DocumentEvidence(field.nonBlank("label"), CitedValue(field.nonBlank("value"), field.pageNumber()))
    }
    return SourceDocument(
        id, item.nonBlank("title"), item.nonBlank("organization"), item.nonBlank("notice"),
        url, sha, source.pageNumber(), evidence, item.get("laterPublication") as Boolean, observed, origin, published
    )
}

internal fun parseSourcePage(json: JSONObject, offset: Int): SourcePage {
    val items = json.getJSONArray("items")
    require(items.length() <= 20)
    val parsed = List(items.length()) { parseDocument(items.getJSONObject(it)) }
    require(parsed.distinctBy { it.id }.size == parsed.size)
    val next = if (json.isNull("nextOffset")) null else json.get("nextOffset") as Int
    require(next == null || (parsed.isNotEmpty() && next == offset + parsed.size && next <= 1_000_000))
    return SourcePage(parsed, next)
}

// One instance per completed search. A failed page leaves prior pages and
// cursor intact. Hiding the list cancels a pending request until shown again.
internal class SourceDocuments(private val load: suspend (Int) -> SourcePage) {
    var items by mutableStateOf(emptyList<SourceDocument>())
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var expired by mutableStateOf(false)
        private set
    var requestedOffset by mutableStateOf<Int?>(0)
        private set
    var next by mutableStateOf<Int?>(0)
        private set

    fun requestNext() {
        if (requestedOffset != null) return
        error = null
        requestedOffset = next
    }

    suspend fun loadRequested() {
        val offset = requestedOffset ?: return
        try {
            val page = load(offset)
            currentCoroutineContext().ensureActive()
            items = (items + page.items).distinctBy { it.id }
            next = page.nextOffset
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            currentCoroutineContext().ensureActive()
            if (e is SyncHttp && e.status == 404) {
                items = emptyList()
                next = null
                expired = true
            } else {
                error = if (e.unauthorized) CATALOG_SIGN_IN else "Não foi possível consultar os documentos não revisados."
            }
        }
        requestedOffset = null
    }
}
