package com.example.radardeeditais
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Test
class AccountControllerTest {
    @Test fun rapidEditsAreOrderedAndDrainedOnClose() = runBlocking {
        val started = CountDownLatch(1); val release = CountDownLatch(1); val closed = CountDownLatch(1)
        var entry: SyncEntry? = null
        val store = object : StateStore {
            override fun edit(uid: String, kind: String, id: String, value: Boolean) {
                if (started.count > 0) { started.countDown(); check(release.await(5, TimeUnit.SECONDS)) }
                synchronized(this) { entry = SyncModel.edit(entry, id, value) }
            }
            override fun pull(uid: String, kind: String, remote: ServerValue) = Unit
            override fun reply(uid: String, kind: String, sent: SyncEntry, remote: ServerValue, conflict: Boolean) = Unit
            override fun resolve(uid: String, kind: String, id: String, useLocal: Boolean) = Unit
            override fun list(uid: String, kind: String) = synchronized(this) {
                if (kind == "favorites") listOfNotNull(entry) else emptyList()
            }
        }
        val api = object : StateApi {
            override suspend fun page(kind: String, offset: Int, token: String): StatePage = throw IOException("offline")
            override suspend fun put(kind: String, sent: SyncEntry, token: String): PutResult = throw IOException("offline")
        }
        val controller = AccountController("u", store, api, { _, _ -> "token" }, { true }, { closed.countDown() })
        withTimeout(5000) { controller.state.first { it.ready } }
        controller.toggle("favorites", "x")
        assertTrue(started.await(5, TimeUnit.SECONDS))
        controller.toggle("favorites", "x")
        assertFalse("x" in controller.state.value.favorites)
        controller.close()
        release.countDown()
        assertTrue(closed.await(5, TimeUnit.SECONDS))
        assertFalse(requireNotNull(entry).value)
        assertEquals(2L, requireNotNull(entry).revision)
        assertTrue(requireNotNull(entry).dirty)
    }
}
