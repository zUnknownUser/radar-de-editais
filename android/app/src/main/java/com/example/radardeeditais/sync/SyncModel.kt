package com.example.radardeeditais
data class ServerValue(val id: String, val value: Boolean, val version: Int)
data class SyncEntry(
    val id: String, val value: Boolean, val version: Int = 0, val dirty: Boolean = false,
    val revision: Long = 0, val conflict: ServerValue? = null, val label: String? = null
)
object SyncModel {
    fun edit(old: SyncEntry?, id: String, value: Boolean, label: String? = null): SyncEntry {
        val entry = old ?: SyncEntry(id, false)
        require(entry.id == id)
        val conflict = entry.conflict
        if (conflict != null && conflict.value == value) return resolve(entry, useLocal = false)
        if (entry.value == value && old != null) return entry
        return entry.copy(value = value, dirty = true, revision = entry.revision + 1, label = label ?: entry.label)
    }
    fun pull(old: SyncEntry?, remote: ServerValue): SyncEntry {
        require(remote.version > 0)
        if (old == null) return SyncEntry(remote.id, remote.value, remote.version)
        require(old.id == remote.id)
        if (remote.version <= old.version || remote.version < (old.conflict?.version ?: 0)) return old
        if (old.dirty) {
            if (remote.value == old.value) return old.copy(version = remote.version, dirty = false, conflict = null)
            return if (old.conflict != null) old.copy(conflict = remote) else old
        }
        return old.copy(value = remote.value, version = remote.version, conflict = null)
    }
    fun reply(current: SyncEntry, sent: SyncEntry, remote: ServerValue, conflict: Boolean): SyncEntry {
        require(current.id == sent.id && sent.id == remote.id && sent.dirty && remote.version > 0)
        if (remote.version < current.version) return current
        if (!conflict || remote.value == sent.value || remote.value == current.value) {
            return current.copy(version = remote.version, dirty = current.value != remote.value, conflict = null)
        }
        return current.copy(conflict = remote)
    }
    fun resolve(entry: SyncEntry, useLocal: Boolean): SyncEntry {
        val remote = requireNotNull(entry.conflict)
        return if (useLocal) entry.copy(version = remote.version, dirty = entry.value != remote.value, conflict = null)
        else entry.copy(value = remote.value, version = remote.version, dirty = false, revision = entry.revision + 1, conflict = null)
    }
}
