package dev.freesuunto.app.shell

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.LocalDate
import java.util.Locale
import java.util.TimeZone

/** What every screen agrees on: start times and dates, sport names, minutes in a zone, the coach's words, the plan's weeks. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ShellRulesTest {
    private val zone = TimeZone.getDefault()
    private val locale = Locale.getDefault()

    @Before fun inNewYork() { TimeZone.setDefault(TimeZone.getTimeZone("America/New_York")); Locale.setDefault(Locale.UK) }
    @After fun back() { TimeZone.setDefault(zone); Locale.setDefault(locale) }

    /** With a local start: that, as it was there. Without: the start in the phone's own zone. */
    @Test fun startTimes() {
        val acts = parseActivities("""[{"id":"a","start":"2026-07-01T16:05:00Z","sport":"run"},{"id":"b","start":"2026-07-01T16:05:00Z","start_local":"2026-07-01T19:05:00","sport":"cross_country_skiing"}]""")
        assertEquals("2026-07-01T12:05", acts[0].start.toString())
        assertEquals("2026-07-01T19:05", acts[1].start.toString())
        assertEquals(listOf("Run", "Cross country skiing"), acts.map { it.name })
    }

    /** The year only when it isn't this year. */
    @Test fun yearsOnOldDates() {
        val today = LocalDate.of(2026, 10, 29)
        fun d(day: LocalDate, p: String) = day.format(dayPattern(p, day, today))
        assertEquals("4 Dec 2025", d(LocalDate.of(2025, 12, 4), "d MMM"))
        assertEquals("4 Mar", d(LocalDate.of(2026, 3, 4), "d MMM"))
        assertEquals("Thursday 4 December 2025", d(LocalDate.of(2025, 12, 4), "EEEE d MMMM"))
        assertTrue(dateShort("2019-05-02").endsWith("2019"))
    }

    @Test fun minutesInAZone() {
        assertEquals(listOf("0 min", "<1 min", "<1 min", "1 min"), listOf(0.0, 1.0, 59.0, 60.0).map { zoneTime(it) })
    }

    /** Line by line, as web/lib/md.ts: a list right under a line is still a list, numbered ones too. */
    @Test fun coachsWords() {
        assertEquals(
            listOf("#" to "This week", null to "Two things, both easy:", "•" to "Tue **easy**", "•" to "Thu tempo", null to "Then:", "1." to "Rest", "2." to "Run"),
            mdBlocks("## This week\nTwo things,\nboth easy:\n- Tue **easy**\n• Thu tempo\n\nThen:\n1. Rest\n2) Run"),
        )
    }

    /** The plan's target date marks its week, and the question to the coach names the date. */
    @Test fun aTargetThatIsntARace() {
        fun day(d: String) = """{"date":"$d","sessions":[]}"""
        val plan = """{"today":"2026-10-29","plan":{"title":"Build","summary":"","updated":"2026-10-26T07:00:00Z","target_date":"2026-11-07"},
            "weeks":[{"start":"2026-10-26","when":"current","planned":{"km":30,"minutes":200},"days":[${day("2026-10-26")},${day("2026-11-01")}]},{"start":"2026-11-02","when":"future","planned":{"minutes":150},"days":[${day("2026-11-02")},${day("2026-11-08")}]}]}"""
        val c = parseCoach(plan, null, null)
        assertEquals(listOf(false, true), c.weeks.map { it.race })
        assertEquals("Building to ${dateShort("2026-11-07")}", c.goal)
        assertEquals(dateShort("2026-11-07"), c.goalAsk)
    }
}
