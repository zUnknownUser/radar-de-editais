package com.example.radardeeditais

import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class SavedCatalogTest {
    private val noFilters = CatalogFilters()
    private fun item(id: String) = Opportunity(id, "Edital $id", "Órgão", "Área", emptyList())

    @Test fun idRequestsAreBoundedAndPreserveTheServerFilterParameters() {
        val ids = List(101) { UUID(0L, it.toLong()).toString() }
        val filters = CatalogFilters(boards = setOf("A & B"), ufs = setOf("SP"), deadlineDays = 0)
        val parameters = savedParameters(ids.take(2), " ação ", filters)
        assertEquals(catalogParameters("ação", filters) + "&id=${ids[0]}&id=${ids[1]}&limit=100&offset=0", parameters)
        for (invalid in listOf(emptyList(), ids, ids.take(1) + ids.first(), listOf("bad"))) {
            assertTrue(runCatching { savedParameters(invalid, "", noFilters) }.isFailure)
        }
    }

    @Test fun allSavedPagesAreIndependentOfTheFeedAndCacheMissesAreScopedToTheSession() = runBlocking {
        val ids = (1..205).map { it.toString() }.toSet()
        val batches = mutableListOf<Int>()
        fun session() = SavedCatalog { batch, _, _ ->
            batches.add(batch.size)
            batch.filterNot { it == "202" }.map(::item)
        }
        val saved = session()
        assertTrue(saved.lookup(emptySet(), "", noFilters).items.isEmpty())
        val first = saved.lookup(ids, "", noFilters)
        assertEquals(204, first.items.size)
        assertNull(first.nextOffset)
        assertFalse(first.items.any { it.id == "202" })
        assertEquals(first, saved.lookup(ids, "", noFilters))
        val later = saved.lookup(ids - "1" + "206", "", noFilters)
        assertTrue(later.items.any { it.id == "206" })
        assertFalse(later.items.any { it.id == "1" })
        assertEquals(listOf(100, 100, 5, 1), batches)
        session().lookup(setOf("202"), "", noFilters)
        assertEquals(listOf(100, 100, 5, 1, 1), batches)
    }

    @Test fun matchingASavedSearchDoesNotChangeTheUnfilteredCache() = runBlocking {
        val ids = setOf("a", "b")
        val selected = CatalogFilters(areas = setOf("Educação"))
        var calls = 0
        val saved = SavedCatalog { batch, query, filters ->
            calls++
            assertEquals(ids, batch.toSet())
            if (query == "professor" && filters == selected) listOf(item("b")) else batch.map(::item)
        }
        val first = saved.lookup(ids, "", noFilters)
        assertEquals(listOf(item("b")), saved.lookup(ids, "professor", selected).items)
        assertEquals(first, saved.lookup(ids, "", noFilters))
        assertEquals(2, calls)
    }

    @Test fun aMatchInTheLastBatchIsFoundWithoutShowingThePreviousSearch() = runBlocking {
        val ids = (1..205).map { it.toString().padStart(3, '0') }.toSet()
        val batches = mutableListOf<Int>()
        val filters = CatalogFilters(ufs = setOf("SP"))
        val saved = SavedCatalog { batch, query, applied ->
            assertEquals(filters, applied)
            batches.add(batch.size)
            batch.filter { it == query }.map(::item)
        }
        val state = CatalogListState({ term, _, applied -> saved.lookup(ids, term, applied) }, 0)
        state.refresh("001", state.generation, filters)
        assertEquals(listOf(item("001")), state.entries)
        state.invalidate()
        assertTrue(state.loading)
        assertTrue(state.entries.isEmpty())
        state.refresh("205", state.generation, filters)
        assertEquals(listOf(item("205")), state.entries)
        assertEquals(listOf(100, 100, 5, 100, 100, 5), batches)
        assertNull(state.next)
    }

    @Test fun failureAndCancellationDoNotCommitPartialLookups() = runBlocking {
        val ids = (1..101).map { it.toString() }.toSet()
        val waiting = CompletableDeferred<Unit>()
        var calls = 0
        val saved = SavedCatalog { batch, _, _ ->
            when (++calls) {
                2 -> throw IOException("offline")
                4 -> {
                    waiting.complete(Unit)
                    CompletableDeferred<Unit>().await()
                }
            }
            batch.map(::item)
        }
        try { saved.lookup(ids, "", noFilters); fail("Expected error") } catch (_: IOException) {}
        val job = launch { saved.lookup(ids, "", noFilters) }
        waiting.await()
        job.cancelAndJoin()
        assertEquals(101, saved.lookup(ids, "", noFilters).items.size)
        assertEquals(6, calls)
    }

    @Test fun conflictLabelsIdentifyTheEditalSectionAndTopic() {
        val section = Section("Português", listOf(Topic("t", "Verbos", 1, 1)), "s")
        assertEquals("Edital A · Português · Verbos", item("A").copy(sections = listOf(section)).topicLabel("t"))
    }
}
