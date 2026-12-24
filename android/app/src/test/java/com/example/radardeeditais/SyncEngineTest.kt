package com.example.radardeeditais
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
class SyncEngineTest {
    class Memory : StateStore {
        val rows = mutableMapOf<Triple<String,String,String>, SyncEntry>()
        override fun edit(uid: String, kind: String, id: String, value: Boolean, label: String?) {
            val k = Triple(uid,kind,id); rows[k] = SyncModel.edit(rows[k],id,value,label)
        }
        override fun pull(uid: String, kind: String, remote: ServerValue) {
            val k = Triple(uid,kind,remote.id); rows[k] = SyncModel.pull(rows[k],remote)
        }
        override fun reply(uid: String, kind: String, sent: SyncEntry, remote: ServerValue, conflict: Boolean) {
            val k = Triple(uid,kind,sent.id); rows[k] = SyncModel.reply(rows.getValue(k),sent,remote,conflict)
        }
        override fun resolve(uid: String, kind: String, id: String, useLocal: Boolean) {
            val k = Triple(uid,kind,id); rows[k] = SyncModel.resolve(rows.getValue(k),useLocal)
        }
        override fun list(uid: String, kind: String) = rows.filterKeys { it.first == uid && it.second == kind }.values.toList()
    }
    class FakeApi : StateApi {
        val rows = mutableMapOf<Pair<String,String>, ServerValue>()
        var rejectOnce = true
        var onPut: ((String, SyncEntry) -> Unit)? = null
        var onPage: (() -> Unit)? = null
        override suspend fun page(kind: String, offset: Int, token: String): StatePage {
            if (rejectOnce) { rejectOnce = false; throw SyncHttp(401) }
            val list = rows.filterKeys { it.first == kind }.values.sortedBy { it.id }
            val items = list.drop(offset).take(1)
            onPage?.invoke()
            return StatePage(items, if (offset + items.size < list.size) offset + items.size else null)
        }
        override suspend fun put(kind: String, sent: SyncEntry, token: String): PutResult {
            onPut?.invoke(kind, sent); onPut = null
            val key = kind to sent.id
            val old = rows[key]
            if ((old?.version ?: 0) != sent.version) return PutResult(requireNotNull(old), true)
            val value = ServerValue(sent.id, sent.value, sent.version + 1)
            rows[key] = value
            return PutResult(value, false)
        }
    }
    @Test fun unavailableItemDoesNotBlockTheQueueOrBusyLoopAndCanRecover() = runBlocking {
        val store = Memory()
        val server = FakeApi().apply { rejectOnce = false }
        var unavailable = true
        var attempts = 0
        val api = object : StateApi by server {
            override suspend fun put(kind: String, sent: SyncEntry, token: String): PutResult {
                if (sent.id == "a") {
                    attempts++
                    if (unavailable) throw SyncHttp(404)
                }
                return server.put(kind, sent, token)
            }
        }
        store.edit("u", "favorites", "a", true, "Edital A")
        store.edit("u", "favorites", "b", true)
        store.edit("u", "progress", "c", true)
        val engine = SyncEngine(api, store, { _, _ -> "token" }, { true })
        val first = engine.sync("u")
        assertEquals(SyncReport(1, 0, 1), first)
        assertEquals(0, first.retryable)
        assertEquals("Edital A", store.rows.getValue(Triple("u", "favorites", "a")).label)
        assertTrue(store.rows.getValue(Triple("u", "favorites", "a")).dirty)
        assertEquals(true, server.rows["favorites" to "b"]?.value)
        assertEquals(true, server.rows["progress" to "c"]?.value)
        assertEquals(first, engine.sync("u"))
        assertEquals(1, attempts)
        unavailable = false
        assertEquals(SyncReport(0, 0), engine.sync("u", manual = true))
        assertEquals(2, attempts)
        assertEquals(true, server.rows["favorites" to "a"]?.value)
    }
    @Test fun unavailableRevisionDoesNotHideANewerEditOrBlockANewSession() = runBlocking {
        val store = Memory()
        val api = FakeApi().apply { rejectOnce = false }
        var attempts = 0
        api.onPut = { _, _ -> attempts++; throw SyncHttp(404) }
        store.edit("u", "progress", "x", true)
        fun session() = SyncEngine(api, store, { _, _ -> "token" }, { true })
        val first = session()
        first.sync("u")
        store.edit("u", "progress", "x", false)
        first.sync("u")
        assertEquals(2, attempts)
        api.onPut = null
        assertEquals(SyncReport(0, 0), session().sync("u"))
        assertEquals(false, api.rows["progress" to "x"]?.value)
    }
    @Test fun syncPaginatesRefreshesAndResolvesConflict() = runBlocking {
        val store = Memory(); val api = FakeApi(); var refreshes = 0
        api.rows["favorites" to "a"] = ServerValue("a", true, 2)
        api.rows["favorites" to "b"] = ServerValue("b", false, 3)
        store.edit("u", "favorites", "a", false)
        store.edit("u", "favorites", "c", true)
        store.edit("other", "favorites", "c", false)
        val engine = SyncEngine(api, store, { _, refresh -> if (refresh) refreshes++; "token" }, { it == "u" })
        val first = engine.sync("u")
        assertEquals(1, refreshes); assertEquals(SyncReport(1, 1), first)
        assertEquals(3, store.rows.getValue(Triple("u","favorites","b")).version)
        assertEquals(1, store.rows.getValue(Triple("u","favorites","c")).version)
        assertNotNull(store.rows.getValue(Triple("u","favorites","a")).conflict)
        store.resolve("u", "favorites", "a", true)
        assertEquals(SyncReport(0, 0), engine.sync("u"))
        assertEquals(ServerValue("a", false, 3), api.rows["favorites" to "a"])
        assertTrue(store.rows.getValue(Triple("other","favorites","c")).dirty)
    }
    @Test fun editDuringRequestSurvivesAndRetries() = runBlocking {
        val store = Memory(); val api = FakeApi().apply { rejectOnce = false }
        store.edit("u", "progress", "x", true)
        api.onPut = { kind, sent -> store.edit("u", kind, sent.id, false) }
        val engine = SyncEngine(api, store, { _, _ -> "token" }, { it == "u" })
        assertEquals(SyncReport(1, 0), engine.sync("u"))
        assertFalse(store.rows.getValue(Triple("u","progress","x")).value)
        assertEquals(SyncReport(0, 0), engine.sync("u"))
        assertEquals(ServerValue("x", false, 2), api.rows["progress" to "x"])
    }
    @Test fun accountChangePreventsApplyingReply() = runBlocking {
        val store = Memory(); val api = FakeApi().apply { rejectOnce = false }
        api.rows["favorites" to "a"] = ServerValue("a", true, 1)
        var current = true; api.onPage = { current = false }
        val engine = SyncEngine(api, store, { _, _ -> "token" }, { current })
        try { engine.sync("u"); fail("Expected account change") } catch (_: IllegalStateException) {}
        assertTrue(store.rows.isEmpty())
    }
    @Test fun failedWriteKeepsEditForRetry() = runBlocking {
        val store = Memory(); val api = FakeApi().apply { rejectOnce = false }
        store.edit("u", "favorites", "x", true)
        api.onPut = { _, _ -> throw java.io.IOException("offline") }
        val engine = SyncEngine(api, store, { _, _ -> "token" }, { it == "u" })
        try { engine.sync("u"); fail("Expected network failure") } catch (_: java.io.IOException) {}
        assertTrue(store.rows.getValue(Triple("u", "favorites", "x")).dirty)
        assertTrue(api.rows.isEmpty())
        api.onPut = null
        assertEquals(SyncReport(0, 0), engine.sync("u"))
        val local = store.rows.getValue(Triple("u", "favorites", "x"))
        assertFalse(local.dirty)
        assertEquals(1, local.version)
        assertEquals(ServerValue("x", true, 1), api.rows["favorites" to "x"])
    }
    @Test fun lostWriteReplyConvergesOnRetry() = runBlocking {
        val store = Memory(); val api = FakeApi().apply { rejectOnce = false }
        store.edit("u", "favorites", "x", true)
        api.onPut = { kind, sent ->
            api.rows[kind to sent.id] = ServerValue(sent.id, sent.value, sent.version + 1)
            throw java.io.IOException("reply lost")
        }
        val engine = SyncEngine(api, store, { _, _ -> "token" }, { it == "u" })
        try { engine.sync("u"); fail("Expected lost reply") } catch (_: java.io.IOException) {}
        val pending = store.rows.getValue(Triple("u", "favorites", "x"))
        assertTrue(pending.dirty)
        assertEquals(0, pending.version)
        assertEquals(ServerValue("x", true, 1), api.rows["favorites" to "x"])
        api.onPut = null
        assertEquals(SyncReport(0, 0), engine.sync("u"))
        val local = store.rows.getValue(Triple("u", "favorites", "x"))
        assertFalse(local.dirty)
        assertNull(local.conflict)
        assertEquals(1, local.version)
        assertEquals(ServerValue("x", true, 1), api.rows["favorites" to "x"])
    }
}
