package com.example.radardeeditais

import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

// Owned by a single signed-in session. A missing item is only authoritative for an
// unfiltered lookup. Filtered searches must always use the same server predicate as Todos.
internal class SavedCatalog(
    private val fetch: suspend (List<String>, String, CatalogFilters) -> List<Opportunity>
) {
    private val cache = linkedMapOf<String, Opportunity?>()

    suspend fun lookup(ids: Set<String>, query: String, filters: CatalogFilters): CatalogPage {
        val all = filters.usesFeed(query)
        if (all) cache.keys.retainAll(ids)
        val requested = if (all) ids - cache.keys else ids
        val fetched = linkedMapOf<String, Opportunity?>()
        for (batch in requested.sorted().chunked(100)) {
            val items = fetch(batch, query, filters)
            currentCoroutineContext().ensureActive()
            require(items.all { it.id in batch } && items.distinctBy { it.id }.size == items.size)
            for (item in items) fetched[item.id] = item
            if (all) for (id in batch) if (id !in fetched) fetched[id] = null
        }
        // Commit complete responses only. A failed or cancelled batch must not hide later IDs.
        if (all) cache.putAll(fetched)
        val entries = if (all) cache.values else fetched.values
        return CatalogPage(entries.filterNotNull(), null)
    }
}
