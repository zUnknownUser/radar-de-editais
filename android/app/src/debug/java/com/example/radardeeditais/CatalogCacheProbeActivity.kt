package com.example.radardeeditais
import android.app.Activity
import android.os.Bundle
import android.util.Log
import java.io.File
import java.util.UUID

class CatalogCacheProbeActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val root = File(cacheDir, "probe-" + UUID.randomUUID())
        try {
            val c = CatalogCache(root)
            val payload = "public-test".toByteArray()
            c.write("https://one.test", "/a", payload)
            check(c.read("https://one.test", "/a")!!.bytes.contentEquals(payload))
            check(c.read("https://two.test", "/a") == null)
            check(c.read("https://one.test", "/b") == null)
            val file = root.listFiles()!!.single()
            file.writeBytes(byteArrayOf(1, 2, 3))
            check(c.read("https://one.test", "/a") == null)
            c.write("https://one.test", "/oversize", ByteArray(2 * 1024 * 1024 + 1))
            check(c.read("https://one.test", "/oversize") == null)
            repeat(25) { c.write("https://one.test", "/$it", "item-$it".toByteArray()) }
            check(root.listFiles()!!.count { it.name.matches(Regex("[0-9a-f]{64}")) } <= 20)
            check(c.read("https://one.test", "/24")!!.bytes.contentEquals("item-24".toByteArray()))
            Log.i("RadarCacheProbe", "PASS")
        } catch (e: Exception) {
            Log.e("RadarCacheProbe", "FAIL", e)
        } finally {
            root.deleteRecursively()
            finish()
        }
    }
}
