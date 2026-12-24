package com.example.radardeeditais
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
data class SyncReport(val pending: Int, val conflicts: Int)
class SyncEngine(private val api: StateApi, private val store: StateStore,
                 private val token: suspend (String, Boolean) -> String,
                 private val isCurrent: (String) -> Boolean) {
    private val mutex = Mutex()
    suspend fun sync(uid: String): SyncReport = mutex.withLock {
        withContext(Dispatchers.IO) {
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
                    page.items.forEach { store.pull(uid, kind, it) }
                    val next = page.nextOffset
                    require(next == null || (page.items.isNotEmpty() && next > offset && next <= 1000000))
                    if (next == null) break
                    offset = next
                } while (true)
                alive()
                val pending = store.list(uid, kind).filter { it.dirty && it.conflict == null }
                for (sent in pending) {
                    val result = request { api.put(kind, sent, it) }
                    alive()
                    store.reply(uid, kind, sent, result.value, result.conflict)
                }
            }
            alive()
            val all = kinds.flatMap { store.list(uid, it) }
            SyncReport(all.count { it.dirty }, all.count { it.conflict != null })
        }
    }
}
