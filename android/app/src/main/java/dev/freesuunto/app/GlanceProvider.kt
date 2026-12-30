package dev.freesuunto.app

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

/**
 * Today, for launchers that show a glance page (the Aether Glance protocol, v1). It reads only
 * what the home-screen widget already shows (TodayWidget's prefs: the day's session, how you
 * are, the week's kilometres, a run being recorded) and nothing else, and only for an app the
 * person allowed to "read your Tartan summary" (`<applicationId>.permission.READ_GLANCE`).
 *
 * One row, one column `card`: the card as JSON. Actions open Tartan with the extras they carry
 * (`tartan.open` a screen, `tartan.ask` a question for the coach). [changed] tells observers.
 *
 * What the widget doesn't show is only for an app allowed that too (`GLANCE_DETAILS`, [details]):
 * `route`, the way you'll likely run; `done`, the week's workouts; `answer`, the coach's answer to a
 * question asked from the home screen (HomeAnswer), never a conversation started in Tartan; and
 * `tartan.send`, the key that has a question asked at once.
 */
class GlanceProvider : ContentProvider() {
    override fun onCreate() = true

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, args: Array<out String>?, sort: String?): Cursor {
        val ctx = context ?: return MatrixCursor(arrayOf(COLUMN))
        // How you feel is asked about by itself, and only for an app allowed that too: reading Today isn't enough.
        if (uri.lastPathSegment == CHECK) {
            ctx.enforceCallingOrSelfPermission(permission(ctx), "check-ins need ${permission(ctx)}")
            return MatrixCursor(arrayOf(COLUMN)).apply { addRow(arrayOf(check(ctx).toString())) }
        }
        return MatrixCursor(arrayOf(COLUMN)).apply { addRow(arrayOf(card(ctx, ctx.checkCallingOrSelfPermission(details(ctx)) == PackageManager.PERMISSION_GRANTED).toString())) }
    }

    override fun getType(uri: Uri) = "vnd.android.cursor.item/vnd.aether.glance"
    /** Something you told the home screen: kept (HomeInbox) until the engine files it. Null when it's nothing Tartan takes. */
    override fun insert(uri: Uri, values: ContentValues?): Uri? {
        val ctx = context ?: return null
        ctx.enforceCallingOrSelfPermission(permission(ctx), "check-ins need ${permission(ctx)}")
        val o = runCatching { JSONObject(values?.getAsString("told") ?: return null) }.getOrNull() ?: return null
        if (!HomeInbox.put(ctx, o)) return null
        changed(ctx)
        return uri(ctx, CHECK).buildUpon().appendPath(o.optString("id")).build()
    }
    override fun delete(uri: Uri, selection: String?, args: Array<out String>?) = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<out String>?) = 0

    companion object {
        const val COLUMN = "card"
        const val CHECK = "check"

        /** Its own permission: see the check-ins, answer them, and add a workout. */
        fun permission(context: Context) = "${context.packageName}.permission.CHECK_IN"

        /** Its own permission: the likely route, the week's workouts, the coach's answers, and asking it at once. */
        fun details(context: Context) = "${context.packageName}.permission.GLANCE_DETAILS"
        private fun uri(context: Context, path: String): Uri = Uri.parse("content://${context.packageName}.glance/$path")

        fun uri(context: Context): Uri = Uri.parse("content://${context.packageName}.glance/today")

        /** The widget's data changed (a sync, the app going to the background, a run's pace). */
        fun changed(context: Context) {
            runCatching { context.contentResolver.notifyChange(uri(context), null) }
        }

        /**
         * What the coach asks now about how you feel, or what you said: only while you've turned
         * the questions on. An answer waiting in the inbox counts as given.
         */
        fun check(context: Context, now: Long = System.currentTimeMillis()): JSONObject {
            val out = JSONObject().put("v", 1).put("on", false)
            val d = runCatching { context.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE).getString("data", null)?.let(::JSONObject) }.getOrNull() ?: return out
            val c = d.optJSONObject("check") ?: return out
            out.put("on", true).put("scale", JSONArray(listOf(R.string.anxiety_1, R.string.anxiety_2, R.string.anxiety_3, R.string.anxiety_4, R.string.anxiety_5).map { context.getString(it) }))
            val waiting = HomeInbox.all(context).filter { it.optString("kind") == "anxiety" && it.optString("when") != "now" }
            c.optJSONObject("ask")?.takeIf { a -> now < a.optLong("until", 0) }?.let { a ->
                val run = a.optString("run")
                if (waiting.none { it.optString("when") == a.optString("when") && it.optString("run") == run })
                    out.put("ask", JSONObject().put("when", a.optString("when")).put("run", run)
                        .put("question", context.getString(if (a.optString("when") == "before") R.string.anxiety_before_question else R.string.anxiety_after_question))
                        .put("detail", if (a.optString("when") == "before") "" else a.optString("detail")).put("until", a.optLong("until")))
            }
            return out
        }

        /** The card; with what the widget doesn't show only when [details] (the caller holds that permission). */
        fun card(context: Context, details: Boolean): JSONObject {
            val prefs = context.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE)
            val d = runCatching { prefs.getString("data", null)?.let(::JSONObject) }.getOrNull()
            val run = runCatching { prefs.getString("run", null)?.let(::JSONObject) }.getOrNull()
            val card = JSONObject()
                .put("v", 1)
                .put("app", "Tartan")
                .put("accent", "#E5484D")
                .put("updated", System.currentTimeMillis())
            if (d == null) {
                return card.put("title", "Open Tartan once")
                    .put("detail", "Your day appears here after Tartan's first sync.")
                    .put("actions", JSONArray().put(action("Open Tartan", "today")))
            }
            // the moment of today's session, when Tartan has one: a launcher raises the card before it
            d.optLong("at").takeIf { it > System.currentTimeMillis() - 15 * 60_000L }?.let {
                card.put("at", it).put("lead_min", d.optInt("lead_min", 60))
            }
            // the way you'll likely run it, as [lat, lng] pairs: a launcher draws it as a breadcrumb before the run
            d.optJSONObject("route")?.takeIf { details && run == null && (it.optJSONArray("line")?.length() ?: 0) >= 8 }?.let {
                card.put("route", JSONObject().put("label", it.optString("label")).put("km", it.optDouble("km", 0.0)).put("line", it.getJSONArray("line")))
            }
            card.put("eyebrow", d.optString("label").ifEmpty { d.optString("when") })
                .put("title", d.optString("title"))
                .put("detail", d.optString("detail"))
            d.optString("ready").takeIf { it.isNotEmpty() }?.let {
                card.put("status", JSONObject().put("text", it).put("tone", d.optString("tone", "accent")))
            }
            val goal = d.optDouble("goal", 0.0)
            card.put("progress", JSONObject().put("value", d.optDouble("km", 0.0)).put("goal", goal).put("label", d.optString("week")).put("unit", "km"))
            d.optJSONArray("days")?.let { days ->
                val bars = JSONArray()
                for (i in 0 until days.length()) {
                    val o = days.optJSONObject(i) ?: continue
                    val letter = runCatching {
                        java.time.LocalDate.parse(o.optString("date").take(10)).dayOfWeek
                            .getDisplayName(java.time.format.TextStyle.NARROW, java.util.Locale.getDefault())
                    }.getOrDefault("")
                    bars.put(JSONObject().put("label", letter).put("value", o.optDouble("km", 0.0))
                        .put("today", o.optBoolean("today")).put("future", o.optBoolean("future")))
                }
                card.put("bars", bars)
            }
            if (run != null) {
                card.put("live", JSONObject()
                    .put("title", run.optString("title").ifEmpty { "Your run" })
                    .put("line", run.optString("line"))
                    .put("paused", run.optBoolean("paused"))
                    .put("moving_s", run.optLong("moving_s"))
                    .put("from", run.optLong("from")))
            }
            // the coach's answer to what was asked from the home screen (or that it's answering)
            if (details) HomeAnswer.read(context)?.let { a ->
                card.put("answer", JSONObject().put("q", a.optString("q")).put("text", a.optString("text")).put("pending", a.optBoolean("pending"))
                    .put("by", a.optString("by")).put("at", a.optLong("at"))
                    .put("action", JSONObject().put("label", "Continue").put("extras", JSONObject().put("tartan.open", "chat")
                        .apply { a.optString("conversation").takeIf { it.isNotEmpty() }?.let { put("tartan.conversation", it) } })))
            }
            // the week's workouts, for the home's own timeline; tapped, the workout opens
            if (details) d.optJSONArray("done")?.let { a ->
                val runs = JSONArray()
                // told to the home while Tartan was closed: there at once, and as Tartan has it once it's filed
                HomeInbox.all(context).filter { it.optString("kind") == "workout" }.forEach { o ->
                    val sport = o.optString("sport")
                    runs.put(JSONObject().put("title", if (sport == "WeightTraining") "Strength" else sport).put("sport", sport).put("at", o.optLong("at") - o.optInt("min") * 60_000L).put("km", o.optDouble("km", 0.0)).put("min", o.optInt("min")))
                }
                for (i in 0 until a.length()) {
                    val o = a.optJSONObject(i) ?: continue
                    runs.put(JSONObject().put("title", o.optString("name")).put("sport", o.optString("sport")).put("at", o.optLong("start")).put("km", o.optDouble("km", 0.0)).put("min", o.optInt("min"))
                        .put("extras", JSONObject().put("tartan.activity", o.optString("id"))))
                }
                card.put("done", runs)
            }
            val actions = JSONArray()
            actions.put(if (run != null) action("Back to your run", "record") else action("Start a run", "record"))
            // the box opens Tartan with the question; with the key it's asked at once (a new conversation), and
            // "asks": "coach" lets a launcher send its coaching questions here
            actions.put(JSONObject().put("label", "Ask your coach").put("input", "tartan.ask").put("hint", "How should I run today?")
                .apply { if (details) put("asks", "coach").put("extras", JSONObject().put("tartan.send", HomeAnswer.sendKey(context))) })
            actions.put(action("Coach", "coach"))
            return card.put("actions", actions)
        }

        private fun action(label: String, open: String) =
            JSONObject().put("label", label).put("extras", JSONObject().put("tartan.open", open))
    }
}
