package com.example.radardeeditais
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
data class SyncReport(val pending: Int, val conflicts: Int, val unavailable: Int = 0) {
    val retryable: Int get() = pending - conflicts - unavailable
}
class SyncEngine(private val api: StateApi, private val store: StateStore,
                 private val token: suspend (String, Boolean) -> String,
                 private val isCurrent: (String) -> Boolean) {
    private val mutex = Mutex()
    // Only the automatic retry suppression is scoped to this session. The edit remains dirty in SQLite.
    private data class Key(val uid: String, val kind: String, val id: String)
    private val unavailable = mutableMapOf<Key, Long>()
    suspend fun sync(uid: String, manual: Boolean = false): SyncReport = mutex.withLock {
        withContext(Dispatchers.IO) {
            if (manual) unavailable.keys.removeAll { it.uid == uid }
            suspend fun alive() {
                currentCoroutineContext().ensureActive()
                check(isCurrent(uid)) { "Account changed" }
            }
            suspend fun <T> request(action: suspend (String) -> T): T {
                alive()
                val first = token(uid, false)
                alive()
                return try { action(first) } catch (e: SyncHttp) {
                    if (e.status != 401) throw e
                    alive()
                    val fresh = token(uid, true)
                    alive()
                    action(fresh)
                }
            }
            val kinds = listOf("favorites", "progress")
            for (kind in kinds) {
                var offset = 0
                do {
                    val page = request { api.page(kind, offset, it) }
                    alive()
                    require(page.items.size <= 100)
                    store.pullPage(uid, kind, page.items)
                    val next = page.nextOffset
                    require(next == null || (page.items.isNotEmpty() && next > offset && next <= 1000000))
                    if (next == null) break
                    offset = next
                } while (true)
                alive()
                val pending = store.list(uid, kind).filter { it.dirty && it.conflict == null }
                for (sent in pending) {
                    val key = Key(uid, kind, sent.id)
                    if (unavailable[key] == sent.revision) continue
                    val result = try {
                        request { api.put(kind, sent, it) }
                    } catch (e: SyncHttp) {
                        if (e.status != 404) throw e
                        alive()
                        unavailable[key] = sent.revision
                        continue
                    }
                    alive()
                    unavailable.remove(key)
                    store.reply(uid, kind, sent, result.value, result.conflict)
                }
            }
            alive()
            var dirty = 0
            var conflicts = 0
            val blocked = mutableSetOf<Key>()
            for (kind in kinds) for (entry in store.list(uid, kind)) {
                if (!entry.dirty) continue
                dirty++
                val key = Key(uid, kind, entry.id)
                if (entry.conflict != null) conflicts++
                else if (unavailable[key] == entry.revision) blocked.add(key)
            }
            unavailable.keys.removeAll { it.uid == uid && it !in blocked }
            SyncReport(dirty, conflicts, blocked.size)
        }
    }
}
