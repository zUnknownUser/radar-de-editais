package com.example.radardeeditais
import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID
class SyncStore(context: Context, databaseName: String = "radar-account-state.db") : SQLiteOpenHelper(context.applicationContext, databaseName, null, 1), StateStore {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE state (uid TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, value INTEGER NOT NULL, version INTEGER NOT NULL, dirty INTEGER NOT NULL, revision INTEGER NOT NULL, conflict_value INTEGER, conflict_version INTEGER, PRIMARY KEY(uid,kind,id))")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) { error("Migration required") }
    private fun validate(uid: String, kind: String, id: String) {
        require(uid.isNotEmpty() && uid.length <= 128 && kind in setOf("favorites", "progress"))
        require(UUID.fromString(id).toString() == id)
    }
    private fun read(db: SQLiteDatabase, uid: String, kind: String, id: String): SyncEntry? {
        db.query("state", arrayOf("value","version","dirty","revision","conflict_value","conflict_version"), "uid=? AND kind=? AND id=?", arrayOf(uid,kind,id), null,null,null).use { c ->
            if (!c.moveToFirst()) return null
            val conflict = if (c.isNull(5)) null else ServerValue(id, c.getInt(4) != 0, c.getInt(5))
            return SyncEntry(id, c.getInt(0) != 0, c.getInt(1), c.getInt(2) != 0, c.getLong(3), conflict)
        }
    }
    private fun save(db: SQLiteDatabase, uid: String, kind: String, entry: SyncEntry) {
        val values = ContentValues().apply {
            put("uid", uid); put("kind", kind); put("id", entry.id); put("value", if (entry.value) 1 else 0)
            put("version", entry.version); put("dirty", if (entry.dirty) 1 else 0); put("revision", entry.revision)
            if (entry.conflict == null) { putNull("conflict_value"); putNull("conflict_version") }
            else { put("conflict_value", if (entry.conflict.value) 1 else 0); put("conflict_version", entry.conflict.version) }
        }
        check(db.insertWithOnConflict("state", null, values, SQLiteDatabase.CONFLICT_REPLACE) != -1L)
    }
    private fun update(uid: String, kind: String, id: String, change: (SyncEntry?) -> SyncEntry) {
        validate(uid, kind, id)
        val db = writableDatabase
        db.beginTransaction()
        try {
            val next = change(read(db, uid, kind, id))
            require(next.id == id)
            save(db, uid, kind, next)
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }
    @Synchronized override fun edit(uid: String, kind: String, id: String, value: Boolean) = update(uid, kind, id) { SyncModel.edit(it, id, value) }
    @Synchronized override fun pull(uid: String, kind: String, remote: ServerValue) = update(uid, kind, remote.id) { SyncModel.pull(it, remote) }
    @Synchronized override fun reply(uid: String, kind: String, sent: SyncEntry, remote: ServerValue, conflict: Boolean) = update(uid, kind, sent.id) {
        SyncModel.reply(requireNotNull(it), sent, remote, conflict)
    }
    @Synchronized override fun resolve(uid: String, kind: String, id: String, useLocal: Boolean) = update(uid, kind, id) { SyncModel.resolve(requireNotNull(it), useLocal) }
    @Synchronized override fun list(uid: String, kind: String): List<SyncEntry> {
        require(uid.isNotEmpty() && uid.length <= 128 && kind in setOf("favorites", "progress"))
        val db = readableDatabase
        val result = mutableListOf<SyncEntry>()
        db.query("state", arrayOf("id"), "uid=? AND kind=?", arrayOf(uid,kind), null,null,"id").use { c ->
            while (c.moveToNext()) result.add(requireNotNull(read(db, uid, kind, c.getString(0))))
        }
        return result
    }
}
