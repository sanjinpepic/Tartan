package dev.freesuunto.app.shell

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import dev.freesuunto.app.R
import org.json.JSONObject
import java.util.Locale

/** What the coach asks now: before the run or after it (then which run), in the engine's words. */
data class AnxAsk(val before: Boolean, val run: String?, val question: String, val detail: String)

/** The answer that stands, 1 calm to 5 very anxious, in a line. */
data class AnxSaid(val before: Boolean, val run: String?, val level: Int, val text: String)

/** One week (its Monday): the averages before and after runs, null without answers, and its runs. */
data class AnxWeek(val week: String, val current: Boolean, val km: Double, val before: Double?, val after: Double?, val arriving: Double?)

/** Anxiety before and after runs (GET /api/anxiety, src/anxiety.ts). `weeks` oldest first. */
data class Anxious(val on: Boolean, val ask: AnxAsk?, val said: AnxSaid?, val weeks: List<AnxWeek>, val lines: List<String>, val amount: String?, val care: String?)

fun parseAnxious(json: String): Anxious {
    fun JSONObject.text(k: String) = if (isNull(k)) null else optString(k).ifEmpty { null }
    fun JSONObject.dbl(k: String) = if (isNull(k)) null else optDouble(k).takeUnless { it.isNaN() }
    val v = JSONObject(json)
    val weeks = v.optJSONArray("weeks")
    val lines = v.optJSONArray("lines")
    return Anxious(
        v.optBoolean("on"),
        v.optJSONObject("ask")?.let { AnxAsk(it.optString("when") == "before", it.text("run"), it.optString("question"), it.optString("detail")) },
        v.optJSONObject("said")?.let { AnxSaid(it.optString("when") == "before", it.text("run"), it.optInt("level"), it.optString("text")) },
        (0 until (weeks?.length() ?: 0)).mapNotNull { weeks!!.optJSONObject(it) }.map { AnxWeek(it.optString("week"), it.optBoolean("current"), it.optDouble("km", 0.0), it.dbl("before"), it.dbl("after"), it.dbl("arriving")) },
        (0 until (lines?.length() ?: 0)).map { lines!!.optString(it) },
        v.optJSONObject("amount")?.text("text"), v.text("care"),
    )
}

/**
 * The coach's question on Today, before a run and after it: five taps from calm to very anxious,
 * or Not now. Answered, the line it left, with Change. Nothing while the questions are off.
 */
@Composable
fun AnxietyAsk(m: TodayModel, modifier: Modifier = Modifier) {
    val cs = MaterialTheme.colorScheme
    val v = m.anxious?.takeIf { it.on } ?: return
    val said = v.said
    var changing by remember(v) { mutableStateOf(false) }
    if (v.ask == null && said == null) return
    val view = LocalView.current
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(28.dp)).background(cs.surfaceContainer).animateContentSize().padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (v.ask == null && !changing) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(said!!.text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                TextButton(onClick = { changing = true }) { Text(stringResource(R.string.common_change)) }
            }
            return@Column
        }
        val before = v.ask?.before ?: said!!.before
        val run = if (v.ask != null) v.ask.run else said!!.run
        // The coach's mark says who asks: no line above the heading (DESIGN.md, Headings).
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(cs.primaryContainer), contentAlignment = Alignment.Center) { Icon(Glyphs["coach"], null, tint = cs.onPrimaryContainer) }
            Column(Modifier.weight(1f).padding(start = 14.dp)) {
                Text(v.ask?.question ?: stringResource(if (before) R.string.anxiety_before_question else R.string.anxiety_after_question), style = MaterialTheme.typography.titleLarge)
                v.ask?.detail?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant) }
            }
        }
        val names = listOf(R.string.anxiety_1, R.string.anxiety_2, R.string.anxiety_3, R.string.anxiety_4, R.string.anxiety_5).map { stringResource(it) }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            names.forEachIndexed { i, name ->
                val on = v.ask == null && said?.level == i + 1
                val spoken = "${i + 1}, $name"
                Text(
                    "${i + 1}",
                    style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center,
                    color = if (on) cs.onPrimary else if (m.busy) cs.onSurface.copy(alpha = 0.4f) else cs.onSurface,
                    modifier = Modifier.weight(1f).semantics { contentDescription = spoken; selected = on }
                        .let { if (m.busy) it else it.press(scale = 0.94f, role = Role.RadioButton, onClick = { view.feel(Haptic.Click); m.sayAnxious(before, run, i + 1) }) }
                        .clip(RoundedCornerShape(if (on) 20.dp else 12.dp)).background(if (on) cs.primary else cs.surfaceContainerHigh).padding(vertical = 12.dp),
                )
            }
        }
        Row(Modifier.clearAndSetSemantics {}) {
            Text(names.first(), style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant, modifier = Modifier.weight(1f))
            Text(names.last(), style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant)
        }
        TextButton(onClick = { if (v.ask == null) changing = false else m.sayAnxious(before, run, null) }, enabled = !m.busy, contentPadding = PaddingValues(0.dp)) {
            Text(stringResource(if (v.ask == null) R.string.anxiety_keep else R.string.common_not_now))
        }
    }
}

private fun one(x: Double) = String.format(Locale.getDefault(), "%.1f", x)

/** A row per week, newest first: before and after runs on one line from calm to very anxious, and the km. */
@Composable
fun AnxietyWeeks(v: Anxious) {
    val cs = MaterialTheme.colorScheme
    // Tartan for after (what running left), the outline's gray for before: Pace Blue and Effort Orange mean something else.
    val after = cs.primary
    val before = cs.outline
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        v.lines.forEach { Text(it, style = MaterialTheme.typography.bodyLarge) }
        if (v.lines.isEmpty()) Text(stringResource(if (v.weeks.isEmpty()) R.string.anxiety_nothing_yet else R.string.anxiety_answer_both), style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant)
        if (v.weeks.isEmpty()) return@Column
        Column {
            Row(Modifier.padding(start = LEFT, end = RIGHT).clearAndSetSemantics {}) {
                Text(stringResource(R.string.anxiety_1), style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant, modifier = Modifier.weight(1f))
                Text(stringResource(R.string.anxiety_5), style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant)
            }
            v.weeks.takeLast(12).reversed().forEach { w ->
                val label = if (w.current) stringResource(R.string.common_this_week) else dateShort(w.week)
                val far = stringResource(R.string.common_n_km, km(w.km, 0))
                val b = w.before ?: w.arriving
                val spoken = listOfNotNull(
                    label,
                    if (b != null && w.after != null) stringResource(R.string.anxiety_week_both, one(b), one(w.after)) else if (b != null) stringResource(R.string.anxiety_week_before, one(b)) else stringResource(R.string.anxiety_week_none),
                    far,
                ).joinToString(", ")
                Row(Modifier.fillMaxWidth().height(36.dp).clearAndSetSemantics { contentDescription = spoken }, verticalAlignment = Alignment.CenterVertically) {
                    Text(label, style = MaterialTheme.typography.bodyMedium, maxLines = 1, modifier = Modifier.width(LEFT))
                    BoxWithConstraints(Modifier.weight(1f).height(DOT), contentAlignment = Alignment.CenterStart) {
                        val room = maxWidth - DOT
                        fun at(level: Double) = room * ((level - 1) / 4).toFloat()
                        Box(Modifier.fillMaxWidth().height(2.dp).background(cs.surfaceContainerHighest))
                        if (b != null && w.after != null) {
                            val (lo, hi) = minOf(b, w.after) to maxOf(b, w.after)
                            Box(Modifier.offset(x = at(lo) + DOT / 2).width(at(hi) - at(lo)).height(4.dp).background(after.copy(alpha = 0.34f)))
                        }
                        if (b != null) Box(Modifier.offset(x = at(b)).size(DOT).clip(CircleShape).background(before))
                        if (w.after != null) Box(Modifier.offset(x = at(w.after)).size(DOT).clip(CircleShape).background(after))
                    }
                    Text(far, style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(RIGHT))
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Key(before, stringResource(R.string.anxiety_key_before), round = true)
            Key(after, stringResource(R.string.anxiety_key_after), round = true)
        }
        v.amount?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
        v.care?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = cs.onSecondaryContainer, modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cs.secondaryContainer).padding(horizontal = 16.dp, vertical = 12.dp)) }
    }
}

private val DOT = 12.dp
private val LEFT = 84.dp
private val RIGHT = 64.dp
