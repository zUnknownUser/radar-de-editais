package com.example.radardeeditais

import org.junit.Assert.*
import org.junit.Test

class RadarFeedbackTest {
    @Test fun repeatedMessagesAreCoalescedAndOldTimersCannotCloseNewerMessages() {
        val feedback = RadarFeedback()
        feedback.show(RadarNotice.TopicDone)
        val first = requireNotNull(feedback.current)
        feedback.show(RadarNotice.TopicDone)
        assertSame(first, feedback.current)
        feedback.show(RadarNotice.TopicReopened)
        feedback.dismiss(first)
        assertEquals(RadarNotice.TopicReopened, feedback.current?.notice)
    }

    @Test fun statusUpdatesCannotReplaceAnAlert() {
        val feedback = RadarFeedback()
        feedback.show(RadarNotice.LocalSaveFailed)
        val alert = requireNotNull(feedback.current)
        feedback.show(RadarNotice.SyncPending)
        feedback.show(RadarNotice.SyncRestored)
        assertTrue(alert.isAlert)
        assertSame(alert, feedback.current)
        feedback.dismiss(alert)
        assertEquals(RadarNotice.SyncRestored, feedback.current?.notice)
    }

    @Test fun retryClearsOnlyItsOwnErrorAndAccountChangesDiscardTheQueue() {
        val feedback = RadarFeedback()
        feedback.show(RadarNotice.CatalogFailed)
        feedback.show(RadarNotice.SyncPending)
        feedback.dismissIfVisible(RadarNotice.DetailFailed)
        assertEquals(RadarNotice.CatalogFailed, feedback.current?.notice)
        feedback.dismissIfVisible(RadarNotice.CatalogFailed)
        assertEquals(RadarNotice.SyncPending, feedback.current?.notice)
        feedback.show(RadarNotice.LocalLoadFailed)
        feedback.show(RadarNotice.SyncAuth)
        feedback.clear()
        assertNull(feedback.current)
    }
}
