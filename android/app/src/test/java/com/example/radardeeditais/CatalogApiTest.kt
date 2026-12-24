package com.example.radardeeditais

import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONException
import org.junit.Assert.*
import org.junit.Test

class CatalogApiTest {
    private val id = "11111111-1111-4111-8111-111111111111"
    private val sectionId = "22222222-2222-4222-8222-222222222222"
    private val topicId = "33333333-3333-4333-8333-333333333333"
    private fun catalog(base: String, allowEmulatorHttp: Boolean = false) =
        CatalogApi(base, allowEmulatorHttp) { error("Unexpected network request") }

    private val api = catalog("https://example.invalid")

    @Test fun sessionIsReportedOnlyAfterTwoUnauthorizedResponses() = runBlocking {
        var alerts = 0
        val client = CatalogApi("https://example.invalid", onUnauthorized = { alerts++ }) { error("No network") }
        val attempts = mutableListOf<Boolean>()
        val response = JSONObject()
        assertSame(response, client.authorized { refresh ->
            attempts.add(refresh)
            if (refresh) response else null
        })
        assertEquals(listOf(false, true), attempts)
        assertEquals(0, alerts)
        try {
            client.authorized { refresh -> if (refresh) throw java.io.IOException("offline") else null }
            fail("Expected a temporary connection failure")
        } catch (_: java.io.IOException) {}
        launch {
            client.authorized { refresh ->
                if (refresh) cancel()
                null
            }
        }.join()
        assertEquals(0, alerts)
        attempts.clear()
        try {
            client.authorized { refresh -> attempts.add(refresh); null }
            fail("Expected a rejected token")
        } catch (e: SyncHttp) {
            assertEquals(401, e.status)
        }
        assertEquals(listOf(false, true), attempts)
        assertEquals(1, alerts)
    }

    private fun record(): JSONObject = JSONObject()
        .put("id", id).put("title", "Edital sintético")
        .put("organization", "gão").put("area", "Teste")
        .put("source", JSONObject().put("url", "https://example.org/edital.pdf")
            .put("page", 3).put("sha256", "a".repeat(64)))
        .put("sections", JSONArray().put(JSONObject().put("id", sectionId).put("title", "Conteúdo")
            .put("topics", JSONArray().put(JSONObject().put("id", topicId).put("title", "Tema")
                .put("page_start", 4).put("page_end", 5)))))

    @Test fun validOriginsAndEmulatorException() {
        catalog("https://example.org")
        catalog("https://example.org/")
        catalog("http://10.0.2.2:3000", allowEmulatorHttp = true)
        listOf("http://example.org", "http://10.0.2.2:3000", "https://user@example.org",
            "https://example.org/path", "https://example.org?x=1", "https://example.org#part",
            "https:///missing-host").forEach { base ->
            assertThrows(IllegalArgumentException::class.java) { catalog(base) }
        }
        assertThrows(IllegalArgumentException::class.java) { catalog("http://example.org", allowEmulatorHttp = true) }
    }

    @Test fun preflightRejectsInvalidArgumentsBeforeNetwork() {
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.list("x".repeat(101)) } }
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.list("", -1) } }
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.list("", 1000001) } }
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.detail("../invalid") } }
    }

    @Test fun mapsListAndDetailWithProvenance() {
        val summary = api.parse(record(), false)
        assertEquals(id, summary.id)
        assertFalse(summary.loaded)
        assertTrue(summary.sections.isEmpty())
        val detail = api.parse(record(), true)
        assertTrue(detail.loaded)
        assertEquals("https://example.org/edital.pdf", detail.sourceUrl)
        assertEquals(3, detail.sourcePage)
        assertEquals("a".repeat(64), detail.sourceSha)
        assertEquals(sectionId, detail.sections.single().id)
        val topic = detail.sections.single().topics.single()
        assertEquals(topicId, topic.id)
        assertEquals(4, topic.pageStart)
        assertEquals(5, topic.pageEnd)
    }

    @Test fun optionalRegistrationIsParsedForListAndDetailWithoutInventingMissingDates() {
        val json = record().put("board", "FUB").put("uf", "BR")
            .put("registrationStart", "2027-04-05").put("registrationEnd", "2027-05-12")
            .put("registrationStatus", "open")
        for (details in listOf(true, false)) {
            val item = api.parse(json, details)
            assertEquals("FUB", item.board)
            assertEquals("BR", item.uf)
            assertEquals("2027-04-05", item.registrationStart)
            assertEquals(RegistrationStatus.Open, item.registrationStatus)
            assertEquals("Abertas até 12/05/2027", item.registrationCaption())
            assertEquals("Abrem em 05/04/2027", item.copy(registrationStatus = RegistrationStatus.Upcoming).registrationCaption())
            assertEquals("Encerradas em 12/05/2027", item.copy(registrationStatus = RegistrationStatus.Closed).registrationCaption())
        }
        val older = api.parse(record().put("uf", JSONObject.NULL).put("board", "  "), false)
        assertNull(older.uf)
        assertNull(older.board)
        assertNull(older.registrationCaption())
    }

    @Test fun rejectsInvalidProvenanceAndPageRanges() {
        listOf("http://example.org/file", "https://user@example.org/file").forEach { url ->
            val bad = record()
            bad.getJSONObject("source").put("url", url)
            assertThrows(IllegalArgumentException::class.java) { api.parse(bad, true) }
        }
        val zeroPage = record()
        zeroPage.getJSONObject("source").put("page", 0)
        assertThrows(IllegalArgumentException::class.java) { api.parse(zeroPage, true) }
        val badHash = record()
        badHash.getJSONObject("source").put("sha256", "A".repeat(64))
        assertThrows(IllegalArgumentException::class.java) { api.parse(badHash, true) }
        val reversed = record()
        reversed.getJSONArray("sections").getJSONObject(0).getJSONArray("topics").getJSONObject(0).put("page_end", 3)
        assertThrows(IllegalArgumentException::class.java) { api.parse(reversed, true) }
        val badId = record().put("id", "not-an-id")
        assertThrows(IllegalArgumentException::class.java) { api.parse(badId, true) }
        val noSource = record()
        noSource.remove("source")
        assertThrows(JSONException::class.java) { api.parse(noSource, true) }
    }
}
