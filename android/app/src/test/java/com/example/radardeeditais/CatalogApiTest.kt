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

    @Test fun summaryOnlyRendersCitedFieldsAndValidCivilDates() {
        val json = record().put("summary", JSONObject()
            .put("role", JSONObject().put("value", "Professor").put("page", 1))
            .put("salary", JSONObject().put("value", "R$ 4.000"))
            .put("examDate", JSONObject().put("value", "2026-02-29").put("page", 2)))
        assertEquals(OpportunitySummary(CitedValue("Professor", 1), null, null), api.parse(json, true).summary)
        json.getJSONObject("summary").getJSONObject("examDate").put("value", "2028-02-29")
        assertEquals("29/02/2028", api.parse(json, true).summary?.examDate?.value.formattedDate())
    }

    @Test fun searchResumesByIdAndRetainsInterestWhenTheJobExpires() = runBlocking {
        val response = JSONObject().put("id", id).put("state", "running")
            .put("sourcesTotal", 2).put("sourcesChecked", 1).put("sourcesCached", 1)
            .put("expiresAt", "2099-08-07T10:20:30.777Z")
        val latest = JSONObject().put("interest", "Universidade").put("job", response)
        val restored = requireNotNull(parseLatestSearch(latest))
        val updates = mutableListOf<SourceSearch>()
        val refreshed = trackSourceSearch(restored.interest, restored.search.ticket, { error("Duplicated POST") },
            { job -> assertEquals(id, job); parseSourceTicket(response.put("state", "partial")) }, updates::add)
        assertTrue(refreshed)
        assertFalse(updates.single().busy)
        val expired = parseLatestSearch(latest.put("job", JSONObject.NULL))
        assertEquals("Universidade", expired?.interest)
        assertEquals(SEARCH_EXPIRED, expired?.search?.error)
        assertNull(parseLatestSearch(latest.put("interest", JSONObject.NULL)))
        assertFalse(trackSourceSearch(restored.interest, restored.search.ticket, { error("Duplicated POST") },
            { throw SyncHttp(404) }, updates::add))
        assertEquals(SEARCH_EXPIRED, updates.last().error)
        assertTrue(parseSourceTicket(response.put("expiresAt", "2000-01-01T00:00:00.000Z")).expired())
        assertThrows(IllegalArgumentException::class.java) { parseSourceTicket(response.put("sourcesCached", 2)) }
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.startSearch("  ") } }
        Unit
    }

    @Test fun slowRenewalWaitsPastTheFirstMinuteAndEditsDiscardResponses() = runBlocking {
        val expired = LatestSearch("Universidade", SourceSearch(error = SEARCH_EXPIRED))
        val queued = LatestSearch("Universidade", SourceSearch(SourceTicket(id, SearchPhase.Queued, 0, 2, 0, null)))
        val completed = LatestSearch("Universidade", SourceSearch(SourceTicket(id, SearchPhase.Complete, 2, 2, 2, null)))
        val replies = listOf(expired, expired, queued, queued, completed).iterator()
        val waits = mutableListOf<Long>()
        val applied = mutableListOf<LatestSearch?>()
        observeLatestSourceInterest(true, { true }, { replies.next() }, {
            applied.add(it)
            it != completed
        }, { waits.add(it) })
        assertEquals(completed, applied.last())
        assertEquals(listOf(60_000L, 120_000L, 240_000L, 240_000L), waits)
        var active = true
        observeLatestSourceInterest(true, { active }, { active = false; completed }, { error("Stale response") })
        val changes = mutableListOf<SourceSearch>()
        trackSourceSearch("Universidade", queued.search.ticket, { error("Duplicate POST") },
            { error("Background GET") }, changes::add, canPoll = { false })
        assertTrue(changes.single().needsReconciliation)
        assertFalse(changes.single().busy)
    }

    @Test fun provisionalPagesRejectUnapprovedSourcesAndRetryOnlyFailedPage() = runBlocking {
        val source = JSONObject().put("sha256", "a".repeat(64)).put("page", 1)
            .put("url", "https://concursos.ufopa.edu.br/concursos/publicacoes/7/download/")
        val item = JSONObject().put("id", "a".repeat(64)).put("title", "Professor").put("organization", "Exemplo")
            .put("reviewStatus", "unreviewed")
            .put("notice", "7/2026").put("source", source).put("laterPublication", true).put("evidence", JSONArray())
        val page = JSONObject().put("items", JSONArray().put(item)).put("nextOffset", 1)
        val requests = mutableListOf<Int>()
        val state = SourceDocuments { offset ->
            requests.add(offset)
            when (requests.size) {
                1 -> parseSourcePage(page, offset)
                2 -> throw SyncHttp(503)
                else -> SourcePage(emptyList(), null)
            }
        }
        state.loadRequested()
        state.requestNext()
        state.loadRequested()
        assertTrue(state.items.single().laterPublication)
        assertNotNull(state.error)
        state.requestNext()
        state.loadRequested()
        assertNull(state.error)
        assertEquals(listOf(0, 1, 1), requests)
        val expired = SourceDocuments { offset -> if (offset == 0) parseSourcePage(page, offset) else throw SyncHttp(404) }
        expired.loadRequested()
        expired.requestNext()
        expired.loadRequested()
        assertTrue(expired.expired && expired.items.isEmpty())
        val origin = "https://concursos.ufopa.edu.br/concursos/"
        item.put("observedAt", "2026-12-26T10:20:30.123Z").put("originUrl", origin)
        item.put("publishedOn", "2026-04-05")
        val document = parseSourcePage(page, 0).items.single()
        assertEquals("05/04/2026", document.publishedOn.formattedDate())
        assertEquals(origin, document.originUrl)
        assertNotNull(document.observedAt)
        item.put("publishedOn", "2026-02-29")
        assertThrows(IllegalArgumentException::class.java) { parseSourcePage(page, 0) }
        item.remove("publishedOn")
        item.put("originUrl", "https://www.gov.br/concursos/")
        assertThrows(IllegalArgumentException::class.java) { parseSourcePage(page, 0) }
        item.put("originUrl", origin).put("observedAt", "2026-12-26")
        assertThrows(IllegalArgumentException::class.java) { parseSourcePage(page, 0) }
        item.remove("observedAt")
        item.remove("originUrl")
        item.put("reviewStatus", "published")
        assertThrows(IllegalArgumentException::class.java) { parseSourcePage(page, 0) }
        item.put("reviewStatus", "unreviewed").put("id", "b".repeat(64))
        assertThrows(IllegalArgumentException::class.java) { parseSourcePage(page, 0) }
        item.put("id", "a".repeat(64))
        source.put("url", "https://www.gov.br.example.org/edital.pdf")
        assertThrows(IllegalArgumentException::class.java) { parseSourcePage(page, 0) }
        Unit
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
