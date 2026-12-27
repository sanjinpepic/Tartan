package dev.freesuunto.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * What you told your home screen (a launcher you allowed), until Tartan's engine files it
 * (web/lib/home-inbox.ts). The engine only runs with the app, so an answer given while Tartan is
 * closed waits here, on the phone, with the time you gave it; the home sees it as answered at once.
 */
object HomeInbox {
    private const val PREFS = "tartan.home"
    private const val KEY = "inbox"
    private const val MANY = 100
    private val KINDS = setOf("anxiety", "workout", "undo")

    /** Set while the engine runs: something came. */
    @Volatile var came: (() -> Unit)? = null

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    @Synchronized fun all(c: Context): List<JSONObject> = runCatching {
        val a = JSONArray(prefs(c).getString(KEY, "[]"))
        (0 until a.length()).map { a.getJSONObject(it) }
    }.getOrDefault(emptyList())

    /** Keeps [o]; false when it's nothing Tartan takes. The same id twice is one. */
    @Synchronized fun put(c: Context, o: JSONObject): Boolean {
        val id = o.optString("id")
        if (!Regex("[\\w-]{4,40}").matches(id) || o.optString("kind") !in KINDS || o.optLong("at") <= 0) return false
        val had = all(c)
        if (had.any { it.optString("id") == id }) return true
        if (had.size >= MANY) return false
        // taken back before it was ever filed: neither is
        val of = o.optString("of")
        val left = if (o.optString("kind") == "undo" && had.any { it.optString("id") == of }) had.filterNot { it.optString("id") == of } else had + o
        // (committed: the launcher says "saved" on the strength of this)
        if (!prefs(c).edit().putString(KEY, JSONArray(left).toString()).commit()) return false
        came?.invoke()
        return true
    }

    @Synchronized fun filed(c: Context, ids: Set<String>) {
        prefs(c).edit().putString(KEY, JSONArray(all(c).filterNot { it.optString("id") in ids }).toString()).commit()
    }
}
