package com.example.radardeeditais
import org.junit.Assert.*
import org.junit.Test
class SyncModelTest {
    private val id = "123"
    @Test fun editingToMatchRemoteClearsTheConflictAndAdoptsItsVersion() {
        val local = SyncModel.edit(null, id, true, "Edital A · Direito · Atos")
        val conflict = SyncModel.reply(local, local, ServerValue(id, false, 5), true)
        assertEquals(local.label, conflict.label)
        val agreed = SyncModel.edit(conflict, id, false)
        assertFalse(agreed.dirty)
        assertFalse(agreed.value)
        assertNull(agreed.conflict)
        assertEquals(5, agreed.version)
        assertEquals(2L, agreed.revision)
    }
    @Test fun newRemoteValueReconcilesWithoutAdoptingStaleVersions() {
        val local = SyncModel.edit(null, id, true)
        val conflict = SyncModel.reply(local, local, ServerValue(id, false, 5), true)
        assertEquals(conflict, SyncModel.pull(conflict, ServerValue(id, true, 4)))
        val revised = SyncModel.pull(conflict, ServerValue(id, false, 6))
        assertEquals(6, revised.conflict?.version)
        val agreed = SyncModel.pull(revised, ServerValue(id, true, 7))
        assertEquals(7, agreed.version)
        assertFalse(agreed.dirty)
        assertNull(agreed.conflict)
    }
    @Test fun localFirstAndPullPreservesPending() {
        val first = SyncModel.edit(null, id, true)
        assertTrue(first.dirty)
        assertEquals(0, first.version)
        assertEquals(first, SyncModel.pull(first, ServerValue(id, false, 5)))
        val done = SyncModel.reply(first, first, ServerValue(id, true, 1), false)
        assertFalse(done.dirty)
        assertEquals(1, done.version)
        val newer = SyncModel.pull(done, ServerValue(id, false, 2))
        assertFalse(newer.value)
        assertEquals(newer, SyncModel.pull(newer, ServerValue(id, true, 1)))
    }
    @Test fun editDuringRequestIsNotLost() {
        val sent = SyncModel.edit(null, id, true)
        val changed = SyncModel.edit(sent, id, false)
        val ack = SyncModel.reply(changed, sent, ServerValue(id, true, 1), false)
        assertTrue(ack.dirty)
        assertFalse(ack.value)
        assertEquals(1, ack.version)
        val result = SyncModel.reply(ack, ack, ServerValue(id, false, 2), false)
        assertFalse(result.dirty)
        assertFalse(result.value)
    }
    @Test fun lostResponseAndConflictResolution() {
        val sent = SyncModel.edit(null, id, true)
        val converged = SyncModel.reply(sent, sent, ServerValue(id, true, 1), true)
        assertFalse(converged.dirty)
        val clash = SyncModel.reply(sent, sent, ServerValue(id, false, 7), true)
        assertEquals(7, clash.conflict?.version)
        val keep = SyncModel.resolve(clash, true)
        assertTrue(keep.dirty)
        assertTrue(keep.value)
        assertEquals(7, keep.version)
        val accept = SyncModel.resolve(clash, false)
        assertFalse(accept.dirty)
        assertFalse(accept.value)
        assertEquals(7, accept.version)
    }
}
