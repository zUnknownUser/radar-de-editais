package com.example.radardeeditais

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder
import java.util.UUID

data class CatalogPage(val items: List<Opportunity>, val nextOffset: Int?)

class CatalogApi(base: String, allowEmulatorHttp: Boolean = false) {
    private val origin: String
    init {
        val uri = URI(base)
        require(uri.host != null && uri.userInfo == null && uri.query == null && uri.fragment == null && (uri.path.isNullOrEmpty() || uri.path == "/"))
        require(uri.scheme == "https" || (allowEmulatorHttp && uri.scheme == "http" && uri.host == "10.0.2.2"))
        origin = base.trimEnd('/')
    }
    private suspend fun get(path: String): JSONObject = withContext(Dispatchers.IO) {
        val conn = URI(origin + path).toURL().openConnection() as HttpURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 10000
            conn.readTimeout = 15000
            conn.setRequestProperty("Accept", "application/json")
            if (conn.responseCode != 200) throw IllegalStateException("HTTP_${conn.responseCode}")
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
            JSONObject(out.toString(Charsets.UTF_8.name()))
        } finally { conn.disconnect() }
    }
    suspend fun list(query: String, offset: Int = 0): CatalogPage {
        require(query.length <= 100 && offset in 0..1000000)
        val q = URLEncoder.encode(query, "UTF-8")
        val json = get("/v1/opportunities?q=$q&limit=20&offset=$offset")
        val items = json.getJSONArray("items").objects().map { parse(it, false) }
        val next = if (json.isNull("nextOffset")) null else json.getInt("nextOffset")
        require(next == null || next > offset)
        return CatalogPage(items, next)
    }
    suspend fun detail(id: String): Opportunity {
        val canonical = UUID.fromString(id).toString()
        return parse(get("/v1/opportunities/$canonical"), true)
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
        return Opportunity(id, obj.getString("title"), obj.getString("organization"), obj.getString("area"), sections, sourceUrl, page, sha, details)
    }
}
private fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }
