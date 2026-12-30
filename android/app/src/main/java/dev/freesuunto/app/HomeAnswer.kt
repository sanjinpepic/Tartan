package dev.freesuunto.app

import android.content.Context
import android.content.Intent
import dev.freesuunto.app.shell.LiveUpdates
import org.json.JSONObject

/**
 * A question asked from the home screen (a launcher's Ask bar, the Aether Glance protocol) and the
 * coach's answer to it, kept for the glance card so the home shows what the coach said. Only these
 * questions: a conversation started in Tartan stays in Tartan. Gone after [KEEP].
 */
object HomeAnswer {
    private const val KEY = "answer"
    private const val SEND_KEY = "send_key"
    const val KEEP = 12 * 3_600_000L

    /**
     * The key a launcher sends back with a question to have it asked at once. Any app can open Tartan
     * with a question, and Android doesn't say which one did: the key is only on the card of an app
     * allowed [GlanceProvider.details], so having it shows the question came from there.
     */
    @Synchronized fun sendKey(context: Context): String {
        val p = context.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE)
        return p.getString(SEND_KEY, null) ?: java.util.UUID.randomUUID().toString().also { p.edit().putString(SEND_KEY, it).commit() }
    }

    /** Whether the question in [intent] is asked at once. A key works once: the card then has a new one. */
    @Synchronized fun sends(context: Context, intent: Intent): Boolean {
        val given = intent.getStringExtra(LiveUpdates.EXTRA_SEND) ?: return false
        val p = context.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE)
        if (given != p.getString(SEND_KEY, null)) return false
        p.edit().remove(SEND_KEY).commit()
        GlanceProvider.changed(context)
        return true
    }

    fun asking(context: Context, q: String) = put(context, JSONObject().put("q", q.take(300)).put("pending", true).put("at", System.currentTimeMillis()))

    fun answered(context: Context, q: String, text: String, by: String?, conversation: String?, error: String?) {
        if (error != null || text.isBlank()) { clear(context); return }
        put(context, JSONObject().put("q", q.take(300)).put("text", text.trim().take(900)).put("at", System.currentTimeMillis())
            .apply { by?.let { put("by", it) }; conversation?.let { put("conversation", it) } })
    }

    fun clear(context: Context) {
        context.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply()
        GlanceProvider.changed(context)
    }

    /** What the card shows: the latest, unless it's old (or still pending after ten minutes: it failed quietly). */
    fun read(context: Context, now: Long = System.currentTimeMillis()): JSONObject? {
        val o = runCatching { context.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE).getString(KEY, null)?.let(::JSONObject) }.getOrNull() ?: return null
        val age = now - o.optLong("at")
        return o.takeIf { age in 0 until KEEP && !(it.optBoolean("pending") && age > 10 * 60_000L) }
    }

    private fun put(context: Context, o: JSONObject) {
        context.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE).edit().putString(KEY, o.toString()).apply()
        GlanceProvider.changed(context)
    }
}
