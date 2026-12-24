package com.example.radardeeditais
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.util.UUID
class SyncHttp(val status: Int) : Exception("Sync HTTP $status")
data class StatePage(val items: List<ServerValue>, val nextOffset: Int?)
data class PutResult(val value: ServerValue, val conflict: Boolean)
class SyncApi(base: String, allowTestHttp: Boolean = false) : StateApi {
    private val origin: String
    init {
        val uri = URI(base.trim())
        require(uri.host != null && uri.userInfo == null && uri.query == null && uri.fragment == null && (uri.path.isNullOrEmpty() || uri.path == "/"))
        require(uri.scheme == "https" || (allowTestHttp && uri.scheme == "http" && uri.host == "10.0.2.2"))
        origin = base.trim().trimEnd('/')
    }
    private fun row(json: JSONObject): ServerValue {
        val id = json.getString("id")
        require(UUID.fromString(id).toString() == id)
        val value = json.get("value") as? Boolean ?: error("invalid value")
        val number = json.get("version") as? Number ?: error("invalid version")
        val version = number.toLong()
        require(version in 1..2147483646L && number.toString() == version.toString())
        return ServerValue(id, value, version.toInt())
    }
    private suspend fun call(method: String, path: String, token: String, body: JSONObject? = null): Pair<Int, JSONObject> = withContext(Dispatchers.IO) {
        require(token.isNotEmpty() && token.length <= 16384 && token.none { it == '\r' || it == '\n' })
        val conn = URI(origin + path).toURL().openConnection() as HttpURLConnection
        try {
            conn.instanceFollowRedirects = false; conn.connectTimeout = 10000; conn.readTimeout = 15000; conn.requestMethod = method
            conn.setRequestProperty("Accept", "application/json")
            conn.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                conn.doOutput = true; conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            if (status != 200 && status != 409) throw SyncHttp(status)
            val out = ByteArrayOutputStream()
            val stream = if (status == 200) conn.inputStream else conn.errorStream
            requireNotNull(stream).use { input ->
                val buf = ByteArray(8192)
                while (true) {
                    val n = input.read(buf); if (n < 0) break
                    require(out.size() + n <= 1048576)
                    out.write(buf, 0, n)
                }
            }
            status to JSONObject(out.toString(Charsets.UTF_8.name()))
        } finally { conn.disconnect() }
    }
    override suspend fun page(kind: String, offset: Int, token: String): StatePage {
        require(kind in setOf("favorites", "progress") && offset in 0..1000000)
        val (_, json) = call("GET", "/v1/me/$kind?limit=100&offset=$offset", token)
        val array = json.getJSONArray("items")
        require(array.length() <= 100)
        val items = (0 until array.length()).map { row(array.getJSONObject(it)) }
        require(items.map { it.id }.toSet().size == items.size)
        val next = if (json.isNull("nextOffset")) null else json.getInt("nextOffset")
        require(next == null || (next > offset && next <= 1000000))
        return StatePage(items, next)
    }
    override suspend fun put(kind: String, sent: SyncEntry, token: String): PutResult {
        require(kind in setOf("favorites", "progress") && sent.dirty && sent.version in 0..2147483645)
        require(UUID.fromString(sent.id).toString() == sent.id)
        val body = JSONObject().put("value", sent.value).put("expectedVersion", sent.version)
        val (status, json) = call("PUT", "/v1/me/$kind/${sent.id}", token, body)
        val remote = row(if (status == 409) json.getJSONObject("current") else json)
        require(remote.id == sent.id && remote.version > sent.version)
        if (status == 200) require(remote.value == sent.value && remote.version == sent.version + 1)
        return PutResult(remote, status == 409)
    }
}
