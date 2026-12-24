package com.example.radardeeditais
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Test
class AccountControllerTest {
    private suspend fun AccountController.nextEvent() = withTimeout(5000) { events.first() }

    @Test fun catalogAndSyncShareOneSessionWarningWhileLocalEditsRemainAvailable() = runBlocking {
        val store = SyncEngineTest.Memory()
        val server = SyncEngineTest.FakeApi().apply { rejectOnce = false }
        val controller = AccountController("u", store, server, { _, _ -> "token" }, { true }, {})
        val client = CatalogApi("https://example.invalid", onUnauthorized = controller::requireAuthentication) {
            error("No network")
        }
        try {
            withTimeout(5000) { controller.state.first { it.status == "Sincronizado" } }
            coroutineScope {
                repeat(3) {
                    launch(Dispatchers.Default) {
                        try { client.authorized { null }; fail("Expected 401") } catch (_: SyncHttp) {}
                    }
                }
                launch(Dispatchers.Default) { controller.requireAuthentication() }
            }
            assertEquals(AccountEvent.SyncAuth, controller.nextEvent())
            assertTrue(controller.state.value.authIssue)
            controller.toggle("favorites", "saved")
            assertEquals(AccountEvent.FavoriteSaved, controller.nextEvent())
            assertEquals("Entre novamente para sincronizar", controller.state.value.status)
            assertTrue(controller.state.value.favorites.contains("saved"))
            controller.retry()
            assertEquals(AccountEvent.SyncComplete, controller.nextEvent())
            assertFalse(controller.state.value.authIssue)
            assertEquals(true, server.rows["favorites" to "saved"]?.value)
        } finally { controller.close() }
    }

    @Test fun oneUnavailableWarningAndNoAutomaticRetryUntilRequested() = runBlocking {
        val store = SyncEngineTest.Memory()
        store.edit("u", "favorites", "a", true)
        val server = SyncEngineTest.FakeApi().apply { rejectOnce = false }
        var attempts = 0
        val api = object : StateApi by server {
            override suspend fun put(kind: String, sent: SyncEntry, token: String): PutResult {
                if (sent.id == "a" && ++attempts == 1) throw SyncHttp(404)
                return server.put(kind, sent, token)
            }
        }
        val controller = AccountController("u", store, api, { _, _ -> "token" }, { true }, {})
        try {
            assertEquals(AccountEvent.SyncUnavailable, controller.nextEvent())
            assertEquals(1, controller.state.value.unavailable)
            controller.toggle("progress", "b", "Edital B · Português · Verbos")
            assertEquals(AccountEvent.TopicDone, controller.nextEvent())
            withTimeout(5000) { controller.state.first { it.status == "Itens indisponíveis" } }
            assertEquals(1, attempts)
            controller.retry()
            assertEquals(AccountEvent.SyncComplete, controller.nextEvent())
            assertEquals(0, controller.state.value.unavailable)
            assertEquals(2, attempts)
        } finally { controller.close() }
    }

    @Test fun onlyCommittedEditsEmitLocalSuccessEvenWhileWaitingForSync() = runBlocking {
        val memory = SyncEngineTest.Memory()
        memory.pull("u", "favorites", ServerValue("restored", true, 1))
        val store = object : StateStore by memory {
            override fun edit(uid: String, kind: String, id: String, value: Boolean, label: String?) {
                if (id == "broken") throw IOException("out of space")
                memory.edit(uid, kind, id, value, label)
            }
        }
        val api = object : StateApi by SyncEngineTest.FakeApi() {
            override suspend fun page(kind: String, offset: Int, token: String): StatePage = awaitCancellation()
        }
        val controller = AccountController("u", store, api, { _, _ -> "token" }, { true }, {})
        try {
            withTimeout(5000) { controller.state.first { it.ready } }
            controller.toggle("favorites", "broken")
            assertEquals(AccountEvent.LocalSaveFailed, controller.nextEvent())
            withTimeout(5000) { controller.state.first { it.favorites == setOf("restored") } }
            controller.toggle("favorites", "x")
            assertEquals(AccountEvent.FavoriteSaved, controller.nextEvent())
            controller.toggle("favorites", "x")
            assertEquals(AccountEvent.FavoriteRemoved, controller.nextEvent())
            controller.toggle("progress", "y")
            assertEquals(AccountEvent.TopicDone, controller.nextEvent())
            controller.toggle("progress", "y")
            assertEquals(AccountEvent.TopicReopened, controller.nextEvent())
        } finally { controller.close() }
    }

    @Test fun repeatedAutomaticFailuresProduceOneWarningAndOneRecovery() = runBlocking {
        var failures = 2
        val api = object : StateApi by SyncEngineTest.FakeApi() {
            override suspend fun page(kind: String, offset: Int, token: String): StatePage {
                if (failures-- > 0) throw IOException("offline")
                return StatePage(emptyList(), null)
            }
        }
        val controller = AccountController("u", SyncEngineTest.Memory(), api, { _, _ -> "token" },
            { true }, {}, initialRetryMillis = 10)
        try {
            assertEquals(AccountEvent.SyncPending, controller.nextEvent())
            assertEquals(AccountEvent.SyncRestored, controller.nextEvent())
            controller.retry()
            assertEquals(AccountEvent.SyncComplete, controller.nextEvent())
        } finally { controller.close() }
    }

    @Test fun manualRetryBypassesBackoffAndDistinguishesAuthenticationErrors() = runBlocking {
        var attempts = 0
        val api = object : StateApi by SyncEngineTest.FakeApi() {
            override suspend fun page(kind: String, offset: Int, token: String): StatePage {
                when (++attempts) {
                    1, 2 -> throw SyncHttp(401)
                    3 -> throw IOException("offline")
                }
                return StatePage(emptyList(), null)
            }
        }
        val controller = AccountController("u", SyncEngineTest.Memory(), api, { _, _ -> "token" },
            { true }, {}, initialRetryMillis = 60_000)
        try {
            assertEquals(AccountEvent.SyncAuth, controller.nextEvent())
            controller.retry()
            assertEquals(AccountEvent.SyncFailed, controller.nextEvent())
            controller.retry()
            assertEquals(AccountEvent.SyncComplete, controller.nextEvent())
        } finally { controller.close() }
    }

    @Test fun failedInitialReadCanRecoverWithoutReopeningTheScreen() = runBlocking {
        var unreadable = true
        val store = object : StateStore by SyncEngineTest.Memory() {
            override fun list(uid: String, kind: String): List<SyncEntry> {
                if (unreadable) {
                    unreadable = false
                    throw IOException("storage")
                }
                return emptyList()
            }
        }
        val controller = AccountController("u", store, SyncEngineTest.FakeApi(), { _, _ -> "token" }, { true }, {})
        try {
            assertEquals(AccountEvent.LocalLoadFailed, controller.nextEvent())
            controller.retry()
            assertEquals(AccountEvent.SyncComplete, controller.nextEvent())
            assertTrue(controller.state.value.ready)
            assertNull(controller.state.value.error)
        } finally { controller.close() }
    }

    @Test fun conflictNotificationDoesNotEchoAsLocalFavoriteEdits() = runBlocking {
        val memory = SyncEngineTest.Memory()
        memory.edit("u", "favorites", "x", true)
        val api = SyncEngineTest.FakeApi()
        api.rows["favorites" to "x"] = ServerValue("x", false, 3)
        val controller = AccountController("u", memory, api, { _, _ -> "token" }, { true }, {})
        try {
            assertEquals(AccountEvent.Conflicts, controller.nextEvent())
            controller.resolve("favorites", "x", false)
            assertEquals(AccountEvent.ConflictResolved, controller.nextEvent())
            withTimeout(5000) { controller.state.first { it.conflicts.isEmpty() } }
            assertTrue(controller.state.value.favorites.isEmpty())
        } finally { controller.close() }
    }

    @Test fun rapidEditsAreOrderedAndDrainedOnClose() = runBlocking {
        val started = CountDownLatch(1); val release = CountDownLatch(1); val closed = CountDownLatch(1)
        var entry: SyncEntry? = null
        val store = object : StateStore {
            override fun edit(uid: String, kind: String, id: String, value: Boolean, label: String?) {
                if (started.count > 0) { started.countDown(); check(release.await(5, TimeUnit.SECONDS)) }
                synchronized(this) { entry = SyncModel.edit(entry, id, value, label) }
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
