package com.example.radardeeditais

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CatalogFiltersTest {
    @Test fun countAndResultsUseRepeatedEncodedParametersAndIncludeToday() {
        val filters = CatalogFilters(
            boards = setOf("Água + Terra", "A&B"), ufs = setOf("SP", "BR"),
            areas = setOf("Saúde", "TI"), registrationStatus = RegistrationStatus.Open, deadlineDays = 0
        )
        assertEquals(5, filters.categoryCount)
        assertEquals(
            "q=S%C3%A3o+%2B+C&board=A%26B&board=%C3%81gua+%2B+Terra&uf=BR&uf=SP" +
                "&area=Sa%C3%BAde&area=TI&registrationStatus=open&deadlineDays=0",
            catalogParameters(" São + C ", filters)
        )
        assertEquals("q=", catalogParameters("", CatalogFilters()))
    }

    @Test fun filtersWithoutTextNeverUseTheFeedAndChangesLeaveTheOriginalUntouched() {
        val original = CatalogFilters(deadlineDays = 0)
        assertFalse(original.usesFeed(""))
        val closed = original.toggleStatus(RegistrationStatus.Closed)
        assertNull(closed.deadlineDays)
        assertEquals(0, original.deadlineDays)
        assertEquals("q=&registrationStatus=closed", catalogParameters("", closed))
        val cleared = closed.toggleStatus(RegistrationStatus.Closed)
        assertTrue(cleared.usesFeed(" "))
        assertFalse(cleared.usesFeed("cargo"))
    }

    @Test fun publishedOptionsAreCleanAndSelectionLimitsMatchTheApi() {
        val options = parseOptions(JSONObject()
            .put("boards", JSONArray().put(" FUB ").put("").put("FUB").put(JSONObject.NULL))
            .put("ufs", JSONArray().put("BR").put("SP").put("XX"))
            .put("areas", JSONArray()))
        assertEquals(listOf("FUB"), options.boards)
        assertEquals(listOf("BR", "SP"), options.ufs)
        assertTrue(options.areas.isEmpty())
        assertEquals(28, CatalogFilters(ufs = ufNames.keys.toSet()).ufs.size)
        for (facet in listOf(CatalogFacet.Area, CatalogFacet.Board)) {
            assertThrows(IllegalArgumentException::class.java) {
                CatalogFilters().withValues(facet, (1..6).map { it.toString() }.toSet())
            }
        }
        assertThrows(IllegalArgumentException::class.java) { CatalogFilters(deadlineDays = 8) }
    }
}
