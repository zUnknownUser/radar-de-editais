package com.example.radardeeditais

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.junit.Assert.*
import org.junit.Test

class CatalogDetailStateTest {
    private fun op(id: String) = Opportunity(id, id, "Org", "Area", emptyList())

    @Test fun successFailureRetryAndClose() = runBlocking {
        var fail = true
        val state = CatalogDetailState { id -> if (fail) throw IllegalStateException("offline") else op(id) }
        state.invalidate(true)
        state.refresh("a", state.generation)
        assertTrue(state.failed); assertFalse(state.loading); assertNull(state.item)
        fail = false; state.invalidate(true)
        assertFalse(state.failed); assertTrue(state.loading)
        state.refresh("a", state.generation)
        assertEquals(op("a"), state.item); assertFalse(state.failed); assertFalse(state.loading)
        state.invalidate(false)
        state.refresh(null, state.generation)
        assertNull(state.item); assertFalse(state.loading)
    }

    @Test fun staleResultCannotOverwriteNewSelection() = runBlocking {
        val started = CompletableDeferred<Unit>(); val gate = CompletableDeferred<Unit>()
        val state = CatalogDetailState { id -> if (id == "old") { started.complete(Unit); gate.await() }; op(id) }
        state.invalidate(true); val old = state.generation
        val job = launch { state.refresh("old", old) }
        started.await(); state.invalidate(true)
        assertNull(state.item); assertTrue(state.loading)
        state.refresh("new", state.generation)
        gate.complete(Unit); job.join()
        assertEquals(op("new"), state.item); assertFalse(state.loading); assertFalse(state.failed)
    }

    @Test fun cancellationDoesNotPublishEvenIfLoaderIgnoresIt() = runBlocking {
        val started = CompletableDeferred<Unit>(); val gate = CompletableDeferred<Unit>()
        val state = CatalogDetailState { id -> withContext(NonCancellable) { started.complete(Unit); gate.await(); op(id) } }
        state.invalidate(true)
        val job = launch { state.refresh("a", state.generation) }
        started.await(); job.cancel(); gate.complete(Unit); job.join()
        assertNull(state.item); assertFalse(state.failed); assertFalse(state.loading)
    }
}
