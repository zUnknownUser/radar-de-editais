package com.example.radardeeditais
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

// The unfiltered feed keeps its own order and pagination, even after a search.
internal fun List<Opportunity>.includingSaved(hits: List<Opportunity>, favorites: Set<String>): List<Opportunity> {
    if (hits.isEmpty() || favorites.isEmpty()) return this
    return (this + hits.filter { it.id in favorites }).distinctBy { it.id }
}

internal class CatalogListState(
    private val load: suspend (String, Int, CatalogFilters) -> CatalogPage,
    private val debounceMillis: Long = 300,
) {
    private var pagination: Job? = null
    private var currentQuery = ""
    private var currentFilters = CatalogFilters()

    var entries by mutableStateOf<List<Opportunity>>(emptyList())
        private set
    var next by mutableStateOf<Int?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var generation by mutableIntStateOf(0)
        private set
    var needsPage = true
        private set

    fun invalidate(keepVisible: Boolean = false) {
        generation++
        needsPage = true
        pagination?.cancel()
        if (!keepVisible) entries = emptyList()
        next = null; error = null; loading = true
    }

    suspend fun refresh(query: String, expected: Int, filters: CatalogFilters = CatalogFilters()) {
        if (expected != generation) return
        if (query.trim() != currentQuery || filters != currentFilters) entries = emptyList()
        next = null; error = null; loading = true
        try {
            delay(debounceMillis)
            if (expected != generation) return
            val page = load(query.trim(), 0, filters)
            currentCoroutineContext().ensureActive()
            if (expected == generation) {
                currentQuery = query.trim()
                currentFilters = filters
                needsPage = false
                entries = page.items
                next = page.nextOffset
            }
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) {
            currentCoroutineContext().ensureActive()
            if (expected == generation) {
                needsPage = false
                error = if (e.unauthorized) CATALOG_SIGN_IN else "Não foi possível carregar o catálogo."
            }
        }
        finally { if (expected == generation) loading = false }
    }

    fun loadMore(scope: CoroutineScope, onResult: (Boolean) -> Unit = {}) {
        val offset = next ?: return
        if (loading) return
        val expected = generation
        // A pagination cursor is valid only with the search that produced it.
        val activeQuery = currentQuery
        val filters = currentFilters
        loading = true; error = null
        pagination = scope.launch {
            try {
                val page = load(activeQuery, offset, filters)
                currentCoroutineContext().ensureActive()
                if (expected == generation) {
                    entries = (entries + page.items).distinctBy { it.id }
                    next = page.nextOffset
                    onResult(true)
                }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                currentCoroutineContext().ensureActive()
                if (expected == generation) {
                    error = if (e.unauthorized) CATALOG_SIGN_IN else "Não foi possível carregar mais resultados."
                    onResult(false)
                }
            }
            finally { if (expected == generation) loading = false }
        }
    }
}
