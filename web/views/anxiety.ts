/**
 * Anxiety before and after a run (src/anxiety.ts): the coach's question on Today, and what running
 * did to it week by week, on Progress. Off until it's turned on in Settings; then neither shows.
 */
import type { AnxietyView, AnxietyWeek } from "../../src/anxiety.ts";
import { legend, tableTwin } from "../lib/charts.ts";
import { dateShort, el, icon, num } from "../lib/dom.ts";
import { act, app } from "../state.ts";

const NAMES = ["Calm", "A little anxious", "Anxious", "Quite anxious", "Very anxious"];
/** Rows on the card; the table holds the rest. */
const ROWS = 12;

export const readAnxiety = (weeks = 12): Promise<AnxietyView | null> => app.api.json<AnxietyView>(`/api/anxiety?weeks=${weeks}`).catch(() => null);

/** The coach's question, or the answer that stands with a way to change it. Null: nothing to ask. */
export function askCard(first: AnxietyView, changed: (v: AnxietyView) => void): HTMLElement | null {
  if (!first.on || (!first.ask && !first.said)) return null;
  const card = el("section", { class: "card coach-ask", "aria-label": "Your coach asks", "data-reveal": "" });
  const send = (b: HTMLButtonElement, body: object) =>
    act(b, "Your answer", async () => {
      const res = await app.api.request("/api/anxiety", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const next = (await res.json()) as AnxietyView & { error?: string };
      if (!res.ok) throw new Error(next.error ?? `HTTP ${res.status}`);
      changed(next);
      paint(next);
    });
  const question = (v: AnxietyView, about: { when: "before" | "after"; run?: string }, title: string, detail: string, level?: number) => {
    const chips = NAMES.map((name, i) => {
      const b = el("button", { type: "button", role: "radio", class: "chip action answer", "aria-checked": String(level === i + 1), "aria-label": `${i + 1}, ${name.toLowerCase()}` }, String(i + 1));
      b.onclick = () => void send(b, { when: about.when, level: i + 1, ...(about.run ? { run: about.run } : {}) });
      return b;
    });
    const later = el("button", { type: "button", class: "text-btn" }, level ? "Keep it" : "Not now");
    later.onclick = () => (level ? paint(v) : void send(later, { when: about.when, ...(about.run ? { run: about.run } : {}) }));
    card.replaceChildren(
      // The coach's mark says who asks: no line above the heading (DESIGN.md, Headings).
      el("div", { class: "ask-head" }, el("span", { class: "row-ic", "aria-hidden": "true" }, icon("coach")), el("div", {}, el("h2", {}, title), detail ? el("p", { class: "sub" }, detail) : null)),
      el("div", { class: "ask-scale", role: "radiogroup", "aria-label": title }, ...chips),
      el("div", { class: "ask-ends", "aria-hidden": "true" }, el("span", {}, NAMES[0]!), el("span", {}, NAMES[4]!)),
      later,
    );
  };
  const paint = (v: AnxietyView) => {
    if (v.ask) return question(v, v.ask, v.ask.question, v.ask.detail);
    const said = v.said;
    if (!said) return card.remove();
    const change = el("button", { type: "button", class: "text-btn" }, "Change");
    change.onclick = () => question(v, said, said.when === "before" ? "How anxious do you feel before your run?" : "How anxious did you feel after your run?", "", said.level);
    card.replaceChildren(el("p", { class: "ask-said", "aria-live": "polite" }, said.text, " ", change));
  };
  paint(first);
  return card;
}

const at = (level: number) => `${((level - 1) / 4) * 100}%`;

/** One week: where it stood before runs and after them on the 1 to 5 line, and the km. */
function weekRow(w: AnxietyWeek): HTMLElement {
  const track = el("span", { class: "anx-track", "aria-hidden": "true" });
  if (w.before !== null && w.after !== null) {
    const [lo, hi] = [Math.min(w.before, w.after), Math.max(w.before, w.after)];
    track.append(el("i", { class: "anx-line", style: `left:${at(lo)};width:${((hi - lo) / 4) * 100}%` }), el("i", { class: "anx-dot before", style: `left:${at(w.before)}` }), el("i", { class: "anx-dot after", style: `left:${at(w.after)}` }));
  } else if (w.arriving !== null) track.append(el("i", { class: "anx-dot before", style: `left:${at(w.arriving)}` }));
  const said = w.before !== null && w.after !== null ? `${num(w.before, 1)} before, ${num(w.after, 1)} after` : w.arriving !== null ? `${num(w.arriving, 1)} before` : "no answers";
  return el("li", {}, el("span", { class: "anx-week" }, w.current ? "This week" : dateShort(new Date(w.week))), track, el("span", { class: "anx-km" }, `${num(w.km, w.km < 10 ? 1 : 0)} km`), el("span", { class: "sr-only" }, said));
}

/** What running did to it, a row per week. Null while the questions are off. */
export function anxietyCard(v: AnxietyView): HTMLElement | null {
  if (!v.on) return null;
  const head = (sub: string) => el("div", { class: "card-head" }, el("div", {}, el("h2", {}, "Anxiety and running"), el("p", { class: "sub" }, sub)));
  if (!v.weeks.length)
    return el("section", { class: "card anxiety", "data-reveal": "" }, head("Before and after your runs, week by week"), el("p", { class: "empty" }, "Nothing yet. Answer your coach on Today before a run and after it, and the week shows here."));
  const rows = [...v.weeks].reverse();
  const one = (n: number | null) => (n === null ? "–" : num(n, 1));
  return el(
    "section",
    { class: "card anxiety", "data-reveal": "" },
    head(v.lines[0] ?? "Answer before and after the same run to see what it does."),
    v.lines[1] ? el("p", {}, v.lines[1]) : null,
    el("div", { class: "anx-ends", "aria-hidden": "true" }, el("span", {}, "1, calm"), el("span", {}, "5, very anxious")),
    el("ol", { class: "anx-weeks" }, ...rows.slice(0, ROWS).map(weekRow)),
    legend([{ name: "Before runs", color: "var(--s-context)", shape: "rect" }, { name: "After runs", color: "var(--primary)", shape: "rect" }]),
    v.amount ? el("p", {}, v.amount.text) : null,
    v.care ? el("p", { class: "anx-care" }, v.care) : null,
    el("p", { class: "footnote" }, "The average of your own answers, over runs where you gave both. It isn't a test or a diagnosis."),
    tableTwin(["Week", "Before", "After", "Runs", "Distance"], rows.map((w) => [w.week, one(w.before ?? w.arriving), one(w.after), String(w.runs), `${num(w.km, 1)} km`])),
  );
}
