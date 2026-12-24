package com.example.radardeeditais

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.util.Calendar
import java.util.TimeZone
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

// The server evaluates deadlines in São Paulo, even when the device is elsewhere.
internal fun nextBrasiliaMidnight(now: Long): Long {
    val clock = Calendar.getInstance(TimeZone.getTimeZone("America/Sao_Paulo"))
    clock.timeInMillis = now
    clock.add(Calendar.DAY_OF_MONTH, 1)
    clock.set(Calendar.HOUR_OF_DAY, 0)
    clock.set(Calendar.MINUTE, 0)
    clock.set(Calendar.SECOND, 0)
    clock.set(Calendar.MILLISECOND, 0)
    return clock.timeInMillis
}

@Composable
internal fun rememberCatalogDay(): Long {
    val owner = LocalLifecycleOwner.current
    var boundary by remember { mutableLongStateOf(nextBrasiliaMidnight(System.currentTimeMillis())) }
    LaunchedEffect(owner) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (isActive) {
                val now = System.currentTimeMillis()
                boundary = nextBrasiliaMidnight(now)
                delay((boundary - now).coerceAtLeast(1))
            }
        }
    }
    return boundary
}
