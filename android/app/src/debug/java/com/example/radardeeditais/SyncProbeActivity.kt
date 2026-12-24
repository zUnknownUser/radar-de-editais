package com.example.radardeeditais
import android.app.Activity
import android.os.Bundle
import android.util.Log
import kotlinx.coroutines.runBlocking
class SyncProbeActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Thread {
            try {
                runBlocking { probe() }
                Log.i("RadarProbe", "PASS")
            } catch (e: Throwable) { Log.e("RadarProbe", "FAIL", e) }
            runOnUiThread { finish() }
        }.start()
    }
    private suspend fun probe() {
        val base = "http://10.0.2.2:3001"
        val catalog = CatalogApi(base, true)
        val item = catalog.list("").items.first()
        val topic = catalog.detail(item.id).sections.first().topics.first()
        val api = SyncApi(base, true)
        try { api.page("favorites", 0, "invalid"); error("401 expected") }
        catch (e: SyncHttp) { check(e.status == 401) }
        val db = "radar-probe-state.db"
        deleteDatabase(db)
        var store = SyncStore(this, db)
        val a = "mobile-probe-test-a"; val b = "mobile-probe-test-b"
        store.edit(a, "favorites", item.id, true)
        store.edit(a, "progress", topic.id, true)
        var engine = SyncEngine(api, store, { _, _ -> "test-a" }, { it == a })
        check(engine.sync(a) == SyncReport(0, 0))
        check(api.page("favorites", 0, "test-a").items.any { it.id == item.id && it.value && it.version == 1 })
        check(api.page("progress", 0, "test-a").items.any { it.id == topic.id && it.value })
        store.close()
        store = SyncStore(this, db)
        check(store.list(a, "favorites").single().let { it.id == item.id && it.value && !it.dirty && it.version == 1 })
        val bEngine = SyncEngine(api, store, { _, _ -> "test-b" }, { it == b })
        check(bEngine.sync(b) == SyncReport(0, 0))
        check(store.list(b, "favorites").isEmpty())
        val serverEdit = api.put("favorites", SyncEntry(item.id, true, 1, true), "test-a")
        check(serverEdit.value.version == 2 && !serverEdit.conflict)
        store.edit(a, "favorites", item.id, false)
        engine = SyncEngine(api, store, { _, _ -> "test-a" }, { it == a })
        check(engine.sync(a) == SyncReport(1, 1))
        check(store.list(a, "favorites").single().conflict?.version == 2)
        store.resolve(a, "favorites", item.id, true)
        check(engine.sync(a) == SyncReport(0, 0))
        check(api.page("favorites", 0, "test-a").items.single().let { !it.value && it.version == 3 })
        store.edit(b, "favorites", item.id, true)
        check(bEngine.sync(b) == SyncReport(0, 0))
        check(api.page("favorites", 0, "test-b").items.single().value)
        check(!store.list(a, "favorites").single().value)
        store.close()
        deleteDatabase(db)
    }
}
