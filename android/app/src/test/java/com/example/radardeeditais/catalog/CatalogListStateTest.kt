package com.example.radardeeditais
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.*
import org.junit.Test

class CatalogListStateTest {
    private fun op(id: String) = Opportunity(id, id, "Org", "Area", emptyList())

    @Test fun authorizationErrorKeepsLoadedRowsAndNamesTheSessionProblem() = runBlocking {
        var rejected = true
        val state = CatalogListState({ _, offset, _ ->
            if (rejected || offset > 0) throw SyncHttp(401)
            CatalogPage(listOf(op("a")), 20)
        }, 0)
        state.refresh("", state.generation)
        assertEquals(CATALOG_SIGN_IN, state.error)
        rejected = false
        state.invalidate()
        state.refresh("", state.generation)
        state.loadMore(this)
        yield()
        assertEquals(CATALOG_SIGN_IN, state.error)
        assertEquals(listOf(op("a")), state.entries)
        assertEquals(20, state.next)
    }

    @Test fun reapplyingTheSameDeadlineRefreshesTheFirstPageAndDropsOldOffsets() = runBlocking {
        val filters = CatalogFilters(deadlineDays = 0)
        var calls = 0
        val state = CatalogListState({ _, offset, applied ->
            assertEquals(0, offset)
            assertEquals(filters, applied)
            if (++calls == 1) CatalogPage(listOf(op("ontem")), 20) else CatalogPage(listOf(op("hoje")), null)
        }, 0)
        state.refresh("", state.generation, filters)
        assertFalse(state.needsPage)
        state.invalidate()
        assertTrue(state.needsPage)
        assertNull(state.next)
        state.refresh("", state.generation, filters)
        assertEquals(listOf(op("hoje")), state.entries)
        assertEquals(2, calls)
    }

    @Test fun savedSearchResultsAppearOnceWithoutMutatingTheFeed() {
        val feed = listOf(op("a"))
        val hits = listOf(op("a"), op("b"), op("b"), op("c"))
        assertEquals(listOf(op("a"), op("b")), feed.includingSaved(hits, setOf("a", "b")))
        assertEquals(listOf(op("a")), feed)
        assertEquals(feed, feed.includingSaved(hits, emptySet()))
    }

    @Test fun pagesAreMergedAndDuplicateRequestsBlocked() = runBlocking {
        val a = op("a"); val b = op("b"); val calls = mutableListOf<Pair<String, Int>>()
        val state = CatalogListState({ query, offset, _ ->
            calls += query to offset
            if (offset == 0) CatalogPage(listOf(a), 20) else CatalogPage(listOf(a, b), null)
        }, 0)
        state.refresh("  busca  ", state.generation)
        assertEquals(listOf(a), state.entries); assertEquals(20, state.next)
        val outcomes = mutableListOf<Boolean>()
        state.loadMore(this) { outcomes += it }
        state.loadMore(this) { outcomes += it }
        assertTrue(state.loading)
        yield()
        assertEquals(listOf(a, b), state.entries); assertNull(state.next); assertFalse(state.loading)
        assertEquals(listOf("busca" to 0, "busca" to 20), calls)
        assertEquals(listOf(true), outcomes)
    }

    @Test fun latePageCannotOverwriteNewQuery() = runBlocking {
        val started = CompletableDeferred<Unit>(); val release = CompletableDeferred<Unit>()
        val old = op("old"); val late = op("late"); val fresh = op("fresh")
        val state = CatalogListState({ query, offset, _ ->
            if (offset != 0) { started.complete(Unit); release.await(); CatalogPage(listOf(late), null) }
            else if (query == "new") CatalogPage(listOf(fresh), null) else CatalogPage(listOf(old), 20)
        }, 0)
        state.refresh("old", state.generation)
        state.loadMore(this) { fail("Outdated requests must not display notices") }
        started.await()
        state.invalidate(); assertTrue(state.entries.isEmpty()); assertNull(state.next); assertTrue(state.loading); state.refresh("new", state.generation)
        release.complete(Unit); yield()
        assertEquals(listOf(fresh), state.entries); assertNull(state.next); assertFalse(state.loading); assertNull(state.error)
    }

    @Test fun filterOnlyPaginationAndRetryReuseFirstPageCriteria() = runBlocking {
        val applied = CatalogFilters(ufs = setOf("BR", "BA"), deadlineDays = 7)
        val calls = mutableListOf<Pair<Int, CatalogFilters>>()
        val state = CatalogListState({ term, offset, filters ->
            assertEquals("", term)
            calls += offset to filters
            when (calls.size) {
                1 -> CatalogPage(listOf(op("a")), 20)
                2 -> error("offline")
                else -> CatalogPage(listOf(op("b")), null)
            }
        }, 0)
        state.refresh("", state.generation, applied)
        state.loadMore(this)
        yield()
        assertNotNull(state.error)
        assertEquals(20, state.next)
        state.loadMore(this)
        yield()
        assertEquals(listOf(0 to applied, 20 to applied, 20 to applied), calls)
        assertEquals(listOf(op("a"), op("b")), state.entries)
        assertNull(state.error)
        assertNull(state.next)
    }

    @Test fun failureRetryAndCancellation() = runBlocking {
        var fail = true
        val gate = CompletableDeferred<Unit>()
        val started = CompletableDeferred<Unit>()
        val state = CatalogListState({ query, _, _ ->
            if (query == "wait") { started.complete(Unit); gate.await() }
            if (fail) throw IllegalStateException("offline")
            CatalogPage(emptyList(), null)
        }, 0)
        state.refresh("first", state.generation); assertNotNull(state.error); assertFalse(state.loading)
        fail = false; state.invalidate(); state.refresh("first", state.generation)
        assertNull(state.error); assertFalse(state.loading)
        state.invalidate()
        val job = launch { state.refresh("wait", state.generation) }
        started.await(); assertTrue(state.loading); job.cancelAndJoin()
        assertFalse(state.loading); assertNull(state.error)
    }
}
