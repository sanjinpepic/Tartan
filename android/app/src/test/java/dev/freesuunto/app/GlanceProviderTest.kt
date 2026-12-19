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
        val card = GlanceProvider.card(ctx)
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
        val card = GlanceProvider.card(ctx)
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
        val route = GlanceProvider.card(ctx).getJSONObject("route")
        assertEquals("River loop", route.getString("label"))
        assertEquals(12, route.getJSONArray("line").length())
        // once running, the live tile takes over
        prefs.edit().putString("run", JSONObject().put("title", "Run").put("from", 1L).toString()).commit()
        assertFalse(GlanceProvider.card(ctx).has("route"))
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
}
