package com.example.radardeeditais

import android.util.AtomicFile
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.security.MessageDigest

// Best-effort cache for public catalogue responses only. Not account state.
class CatalogCache(private val root: File) {
    data class Entry(val bytes: ByteArray, val savedAt: Long)
    companion object {
        private val lock = Any()
        private const val VERSION = 1
        private const val MAX_BYTES = 2 * 1024 * 1024
        private const val MAX_FILES = 20
        private val fileName = Regex("[0-9a-f]{64}")
        private fun digest(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes)
        private fun key(origin: String, path: String) = digest((origin + "\n" + path).toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it.toInt() and 255) }
    }

    fun read(origin: String, path: String): Entry? = synchronized(lock) {
        val file = File(root, key(origin, path))
        try {
            DataInputStream(AtomicFile(file).openRead()).use { input ->
                require(input.readInt() == VERSION)
                val savedAt = input.readLong()
                val length = input.readInt()
                require(savedAt > 0 && savedAt <= System.currentTimeMillis() + 60_000 && length in 1..MAX_BYTES)
                val expected = ByteArray(32); input.readFully(expected)
                val bytes = ByteArray(length); input.readFully(bytes)
                require(input.read() == -1 && MessageDigest.isEqual(expected, digest(bytes)))
                Entry(bytes, savedAt)
            }
        } catch (_: Exception) { null }
    }

    fun write(origin: String, path: String, bytes: ByteArray) = synchronized(lock) {
        if (bytes.isEmpty() || bytes.size > MAX_BYTES) return@synchronized
        if (!root.isDirectory && !root.mkdirs()) return@synchronized
        val file = File(root, key(origin, path))
        val atomic = AtomicFile(file)
        val stream = atomic.startWrite()
        try {
            val output = DataOutputStream(stream)
            output.writeInt(VERSION); output.writeLong(System.currentTimeMillis())
            output.writeInt(bytes.size); output.write(digest(bytes)); output.write(bytes); output.flush()
            atomic.finishWrite(stream)
        } catch (e: Exception) {
            atomic.failWrite(stream)
            throw e
        }
        root.listFiles()?.filter { it.isFile && fileName.matches(it.name) }
            ?.sortedWith(compareByDescending<File> { it.name == file.name }.thenByDescending { it.lastModified() })?.drop(MAX_FILES)?.forEach { AtomicFile(it).delete() }
    }
}
