package dev.freesuunto.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The launcher glance card is built only from what the Today widget already shows. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class GlanceProviderTest {
    private val ctx: Context = ApplicationProvider.getApplicationContext()
    private val prefs get() = ctx.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE)

    @Test fun beforeFirstSyncAsksToOpenTartan() {
        prefs.edit().clear().commit()
        val card = GlanceProvider.card(ctx, true)
        assertEquals(1, card.getInt("v"))
        assertEquals("Open Tartan once", card.getString("title"))
        assertEquals("today", card.getJSONArray("actions").getJSONObject(0).getJSONObject("extras").getString("tartan.open"))
    }

    @Test fun dayWeekAndLiveRun() {
        val data = JSONObject()
            .put("label", "Easy run").put("title", "8 km easy").put("detail", "Zone 2, flat")
            .put("ready", "Ready").put("tone", "good").put("km", 21.5).put("goal", 40.0).put("week", "21.5 of 40 km")
            .put("days", org.json.JSONArray()
                .put(JSONObject().put("date", "2026-12-14").put("km", 10.0))
                .put(JSONObject().put("date", "2026-12-15").put("km", 11.5).put("today", true))
                .put(JSONObject().put("date", "2026-12-16").put("km", 0.0).put("future", true)))
        prefs.edit().clear()
            .putString("data", data.toString())
            .putString("run", JSONObject().put("title", "Morning run").put("line", "5:12 /km").put("moving_s", 600).put("from", 1_000L).toString())
            .commit()
        val card = GlanceProvider.card(ctx, true)
        assertEquals("Easy run", card.getString("eyebrow"))
        assertEquals("good", card.getJSONObject("status").getString("tone"))
        assertEquals(40.0, card.getJSONObject("progress").getDouble("goal"), 0.0)
        val bars = card.getJSONArray("bars")
        assertEquals(3, bars.length())
        assertTrue(bars.getJSONObject(1).getBoolean("today"))
        assertFalse(bars.getJSONObject(0).getString("label").isEmpty())
        assertEquals("Morning run", card.getJSONObject("live").getString("title"))
        val actions = card.getJSONArray("actions")
        assertEquals("record", actions.getJSONObject(0).getJSONObject("extras").getString("tartan.open"))
        assertEquals("tartan.ask", actions.getJSONObject(1).getString("input"))
    }

    @Test fun theLikelyRouteRidesAlongUntilTheRunStarts() {
        val line = org.json.JSONArray().apply { repeat(12) { put(org.json.JSONArray().put(59.34 + it / 1000.0).put(18.05)) } }
        val data = JSONObject().put("title", "8 km easy").put("route", JSONObject().put("label", "River loop").put("km", 8.1).put("line", line))
        prefs.edit().clear().putString("data", data.toString()).commit()
        val route = GlanceProvider.card(ctx, true).getJSONObject("route")
        assertEquals("River loop", route.getString("label"))
        assertEquals(12, route.getJSONArray("line").length())
        // once running, the live tile takes over
        prefs.edit().putString("run", JSONObject().put("title", "Run").put("from", 1L).toString()).commit()
        assertFalse(GlanceProvider.card(ctx, true).has("route"))
    }

    @Test fun providerServesOneCardRow() {
        prefs.edit().clear().commit()
        val p = GlanceProvider().apply { attachInfo(ctx, null) }
        p.query(GlanceProvider.uri(ctx), null, null, null, null).use { c ->
            assertTrue(c.moveToFirst())
            assertEquals(1, c.count)
            assertEquals(1, JSONObject(c.getString(c.getColumnIndexOrThrow(GlanceProvider.COLUMN))).getInt("v"))
        }
    }

    // ---- check-ins: their own permission, answered from the home screen ----

    private val soon get() = System.currentTimeMillis() + 3_600_000L
    private fun asked(until: Long = soon) = prefs.edit().clear().putString("data", JSONObject().put("title", "8 km easy")
        .put("done", org.json.JSONArray().put(JSONObject().put("id", "r7").put("name", "Evening run").put("sport", "Run").put("start", 5_000L).put("km", 8.2).put("min", 46)))
        .put("check", JSONObject().put("ask", JSONObject().put("when", "after").put("run", "r7").put("question", "q").put("detail", "Evening run · 8.2 km").put("until", until))
            .put("said", JSONObject().put("when", "before").put("level", 4).put("text", "4 of 5"))).toString()).commit()
    private fun told(vararg p: Pair<String, Any>) = JSONObject().apply { p.forEach { (k, v) -> put(k, v) } }

    @Test fun howYouFeelIsNeverOnTheCard() {
        asked()
        val card = GlanceProvider.card(ctx, true).toString()
        assertFalse(card, "nxious" in card || "\"check\"" in card || "4 of 5" in card)
        val run = GlanceProvider.card(ctx, true).getJSONArray("done").getJSONObject(0)
        assertEquals("r7", run.getJSONObject("extras").getString("tartan.activity")); assertEquals(8.2, run.getDouble("km"), 0.0)
        // an app without its permission gets nothing, and can write nothing
        org.robolectric.Shadows.shadowOf(ApplicationProvider.getApplicationContext<android.app.Application>()).denyPermissions(GlanceProvider.permission(ctx))
        val p = GlanceProvider().apply { attachInfo(ctx, null) }; val uri = android.net.Uri.parse("content://${ctx.packageName}.glance/check")
        for (f in listOf({ p.query(uri, null, null, null, null) }, { p.insert(uri, android.content.ContentValues().apply { put("told", "{}") }) }))
            assertTrue(runCatching { f() }.exceptionOrNull() is SecurityException)
    }

    @Test fun askedOnceAndAnsweredAtOnce() {
        ctx.getSharedPreferences("tartan.home", Context.MODE_PRIVATE).edit().clear().commit()
        prefs.edit().clear().commit(); assertFalse("off until turned on in Tartan", GlanceProvider.check(ctx).getBoolean("on"))
        asked(until = 1L); assertFalse("too late to ask", GlanceProvider.check(ctx).has("ask"))
        asked()
        val c = GlanceProvider.check(ctx)
        assertEquals("r7", c.getJSONObject("ask").getString("run")); assertEquals(5, c.getJSONArray("scale").length())
        assertFalse("earlier answers stay in Tartan", c.has("said"))
        val a = told("id" to "abcd1234", "kind" to "anxiety", "when" to "after", "run" to "r7", "level" to 2, "at" to 1_000L)
        assertTrue(HomeInbox.put(ctx, a)); assertTrue("the same twice is one", HomeInbox.put(ctx, a)); assertEquals(1, HomeInbox.all(ctx).size)
        assertFalse(GlanceProvider.check(ctx).has("ask"))
        // taken back before Tartan ran: as if never said, and asked again
        assertTrue(HomeInbox.put(ctx, told("id" to "undo1234", "kind" to "undo", "of" to "abcd1234", "at" to 1_000L)))
        assertTrue(HomeInbox.all(ctx).isEmpty()); assertTrue(GlanceProvider.check(ctx).has("ask"))
        assertFalse(HomeInbox.put(ctx, told("id" to "abcd1234", "kind" to "delete-everything", "at" to 1_000L)))
        HomeInbox.put(ctx, told("id" to "run12345", "kind" to "workout", "sport" to "Run", "km" to 5.0, "min" to 30, "at" to 1_900_000L))
        val said = GlanceProvider.card(ctx, true).getJSONArray("done").getJSONObject(0); assertEquals("Run", said.getString("title")); assertEquals(100_000L, said.getLong("at"))
        HomeInbox.filed(ctx, setOf("run12345"))
        HomeInbox.put(ctx, a); HomeInbox.filed(ctx, setOf("abcd1234")); assertTrue(HomeInbox.all(ctx).isEmpty())
    }

    // ---- what the widget doesn't show: its own permission ----

    @Test fun routeWorkoutsAnswersAndTheKeyNeedTheirOwnPermission() {
        val line = org.json.JSONArray().apply { repeat(12) { put(org.json.JSONArray().put(59.34 + it / 1000.0).put(18.05)) } }
        prefs.edit().clear().putString("data", JSONObject().put("title", "8 km easy").put("route", JSONObject().put("label", "River loop").put("km", 8.1).put("line", line))
            .put("done", org.json.JSONArray().put(JSONObject().put("id", "r7").put("name", "Evening run").put("sport", "Run"))).toString()).commit()
        HomeAnswer.answered(ctx, "How far?", "Eight easy ones.", null, "c1", null)
        val app = org.robolectric.Shadows.shadowOf(ApplicationProvider.getApplicationContext<android.app.Application>())
        val p = GlanceProvider().apply { attachInfo(ctx, null) }
        fun served() = p.query(GlanceProvider.uri(ctx), null, null, null, null).use { it.moveToFirst(); JSONObject(it.getString(0)) }
        app.denyPermissions(GlanceProvider.details(ctx))
        val plain = served()
        assertEquals("8 km easy", plain.getString("title"))
        for (k in listOf("route", "done", "answer")) assertFalse(k, plain.has(k))
        assertFalse("tartan.send" in plain.toString()); assertFalse("59.34" in plain.toString())
        assertEquals("tartan.ask", plain.getJSONArray("actions").getJSONObject(1).getString("input"))
        app.grantPermissions(GlanceProvider.details(ctx))
        val full = served()
        for (k in listOf("route", "done", "answer")) assertTrue(k, full.has(k))
        assertEquals(HomeAnswer.sendKey(ctx), full.getJSONArray("actions").getJSONObject(1).getJSONObject("extras").getString("tartan.send"))
    }

    @Test fun onlyTheCardsKeyAsksAtOnceAndOnlyOnce() {
        prefs.edit().clear().commit()
        fun ask(send: String?) = android.content.Intent().putExtra("tartan.ask", "How far?").apply { send?.let { putExtra("tartan.send", it) } }
        assertFalse("no key made yet", HomeAnswer.sends(ctx, ask("1")))
        val key = HomeAnswer.sendKey(ctx)
        for (s in listOf(null, "", "1", "true")) assertFalse("$s", HomeAnswer.sends(ctx, ask(s)))
        assertFalse(HomeAnswer.sends(ctx, android.content.Intent().putExtra("tartan.send", true)))
        assertEquals("a wrong one doesn't use it up", key, HomeAnswer.sendKey(ctx))
        assertTrue(HomeAnswer.sends(ctx, ask(key)))
        assertFalse("once", HomeAnswer.sends(ctx, ask(key)))
        assertFalse(key == HomeAnswer.sendKey(ctx))
    }
}
