package com.example.radardeeditais

import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Test

class CatalogDayTest {
    @Test fun midnightInBrasiliaChangesTheKeyExactlyAtTheDeadlineAndAfterResume() {
        fun time(iso: String) = Instant.parse(iso).toEpochMilli()
        val boundary = time("2027-01-01T03:00:00Z")
        assertEquals(boundary, nextBrasiliaMidnight(time("2026-12-31T23:59:00Z")))
        assertEquals(boundary, nextBrasiliaMidnight(boundary - 1))
        assertEquals(time("2027-01-02T03:00:00Z"), nextBrasiliaMidnight(boundary))
        assertEquals(time("2027-01-05T03:00:00Z"), nextBrasiliaMidnight(time("2027-01-04T17:00:00Z")))
    }
}
