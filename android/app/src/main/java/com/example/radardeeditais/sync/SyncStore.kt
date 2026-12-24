package com.example.radardeeditais
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID
class SyncStore(context: Context, databaseName: String = "radar-account-state.db") : SQLiteOpenHelper(context.applicationContext, databaseName, null, 2), StateStore {
    private val columns = arrayOf("id", "value", "version", "dirty", "revision", "conflict_value", "conflict_version", "label")
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE state (uid TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, value INTEGER NOT NULL, version INTEGER NOT NULL, dirty INTEGER NOT NULL, revision INTEGER NOT NULL, conflict_value INTEGER, conflict_version INTEGER, label TEXT, PRIMARY KEY(uid,kind,id))")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        check(oldVersion == 1 && newVersion == 2)
        db.execSQL("ALTER TABLE state ADD COLUMN label TEXT")
    }
    private fun validate(uid: String, kind: String, id: String) {
        require(uid.isNotEmpty() && uid.length <= 128 && kind in setOf("favorites", "progress"))
        require(UUID.fromString(id).toString() == id)
    }
    private fun Cursor.entry(): SyncEntry {
        val id = getString(0)
        val conflict = if (isNull(6)) null else ServerValue(id, getInt(5) != 0, getInt(6))
        return SyncEntry(id, getInt(1) != 0, getInt(2), getInt(3) != 0, getLong(4), conflict, getString(7))
    }
    private fun save(db: SQLiteDatabase, uid: String, kind: String, entry: SyncEntry) {
        val values = ContentValues().apply {
            put("uid", uid); put("kind", kind); put("id", entry.id); put("value", if (entry.value) 1 else 0)
            put("version", entry.version); put("dirty", if (entry.dirty) 1 else 0); put("revision", entry.revision)
            put("label", entry.label)
            if (entry.conflict == null) { putNull("conflict_value"); putNull("conflict_version") }
            else { put("conflict_value", if (entry.conflict.value) 1 else 0); put("conflict_version", entry.conflict.version) }
        }
        check(db.insertWithOnConflict("state", null, values, SQLiteDatabase.CONFLICT_REPLACE) != -1L)
    }
    private fun transaction(write: (SQLiteDatabase) -> Unit) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            write(db)
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }
    private fun update(uid: String, kind: String, id: String, change: (SyncEntry?) -> SyncEntry) {
        validate(uid, kind, id)
        transaction { db ->
            val old = db.query("state", columns, "uid=? AND kind=? AND id=?", arrayOf(uid, kind, id), null, null, null)
                .use { if (it.moveToFirst()) it.entry() else null }
            val next = change(old)
            require(next.id == id)
            if (old != next) save(db, uid, kind, next)
        }
    }
    @Synchronized override fun edit(uid: String, kind: String, id: String, value: Boolean, label: String?) =
        update(uid, kind, id) { SyncModel.edit(it, id, value, label) }
    override fun pull(uid: String, kind: String, remote: ServerValue) = pullPage(uid, kind, listOf(remote))
    @Synchronized override fun pullPage(uid: String, kind: String, items: List<ServerValue>) {
        if (items.isEmpty()) return
        require(items.size <= 100)
        items.forEach { validate(uid, kind, it.id) }
        val placeholders = items.joinToString(",") { "?" }
        val args = arrayOf(uid, kind) + items.map { it.id }
        transaction { db ->
            val rows = mutableMapOf<String, SyncEntry>()
            db.query("state", columns, "uid=? AND kind=? AND id IN ($placeholders)", args, null, null, null).use { c ->
                while (c.moveToNext()) rows[c.getString(0)] = c.entry()
            }
            for (item in items) {
                val old = rows[item.id]
                val next = SyncModel.pull(old, item)
                if (old != next) save(db, uid, kind, next)
            }
        }
    }
    @Synchronized override fun reply(uid: String, kind: String, sent: SyncEntry, remote: ServerValue, conflict: Boolean) = update(uid, kind, sent.id) {
        SyncModel.reply(requireNotNull(it), sent, remote, conflict)
    }
    @Synchronized override fun resolve(uid: String, kind: String, id: String, useLocal: Boolean) = update(uid, kind, id) { SyncModel.resolve(requireNotNull(it), useLocal) }
    @Synchronized override fun list(uid: String, kind: String): List<SyncEntry> {
        require(uid.isNotEmpty() && uid.length <= 128 && kind in setOf("favorites", "progress"))
        val db = readableDatabase
        val result = mutableListOf<SyncEntry>()
        db.query("state", columns, "uid=? AND kind=?", arrayOf(uid,kind), null,null,"id").use { c ->
            while (c.moveToNext()) result.add(c.entry())
        }
        return result
    }
}
