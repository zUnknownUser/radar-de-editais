package com.example.radardeeditais

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

class CatalogDetailState(private val load: suspend (String) -> Opportunity) {
    var item by mutableStateOf<Opportunity?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set
    var generation by mutableIntStateOf(0)
        private set

    fun invalidate(hasSelection: Boolean) {
        generation++
        item = null
        failed = false
        loading = hasSelection
    }

    suspend fun refresh(id: String?, expected: Int) {
        if (expected != generation) return
        item = null
        failed = false
        if (id == null) { loading = false; return }
        loading = true
        try {
            val result = load(id)
            currentCoroutineContext().ensureActive()
            if (expected == generation) item = result
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            currentCoroutineContext().ensureActive()
            if (expected == generation) failed = true
        } finally {
            if (expected == generation) loading = false
        }
    }
}
