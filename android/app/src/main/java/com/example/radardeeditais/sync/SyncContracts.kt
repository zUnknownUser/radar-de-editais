package com.example.radardeeditais
interface StateStore {
    fun edit(uid: String, kind: String, id: String, value: Boolean, label: String? = null)
    fun pull(uid: String, kind: String, remote: ServerValue)
    fun pullPage(uid: String, kind: String, items: List<ServerValue>) {
        items.forEach { pull(uid, kind, it) }
    }
    fun reply(uid: String, kind: String, sent: SyncEntry, remote: ServerValue, conflict: Boolean)
    fun resolve(uid: String, kind: String, id: String, useLocal: Boolean)
    fun list(uid: String, kind: String): List<SyncEntry>
}
interface StateApi {
    suspend fun page(kind: String, offset: Int, token: String): StatePage
    suspend fun put(kind: String, sent: SyncEntry, token: String): PutResult
}
