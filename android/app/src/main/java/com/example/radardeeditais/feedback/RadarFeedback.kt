package com.example.radardeeditais

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf

internal val LocalRadarFeedback = staticCompositionLocalOf<RadarFeedback> {
    error("RadarFeedbackHost must wrap this screen")
}

// Owned by the active app window. Events are never persisted or replayed on sign-in.
internal class RadarFeedback {
    class Item(val notice: RadarNotice) {
        val isAlert = notice.button != null
    }

    var current by mutableStateOf<Item?>(null)
        private set
    private var next: Item? = null

    fun show(notice: RadarNotice) {
        val item = Item(notice)
        val visible = current
        if (visible != null) {
            if (visible.notice == notice) return
            if (visible.isAlert) {
                if (item.isAlert || next?.isAlert != true) next = item
                return
            }
            if (!item.isAlert && visible.notice.tone == NoticeTone.Error && notice.tone != NoticeTone.Error) {
                next = item
                return
            }
        }
        // Keep only the latest edit when the user is checking several topics.
        next = null
        current = item
    }

    fun dismiss(item: Item) {
        if (current !== item) return
        current = next
        next = null
    }

    fun dismissIfVisible(notice: RadarNotice) {
        if (next?.notice == notice) next = null
        current?.takeIf { !it.isAlert && it.notice == notice }?.let(::dismiss)
    }

    fun clear() {
        next = null
        current = null
    }
}
