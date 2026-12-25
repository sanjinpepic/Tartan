/**
 * The planned session's and the coach's words, as the phones say them (CoachData.kt, TodayCards.kt,
 * ChatScreen.kt): no page in here, so they're tested on their own (test/web-plan-words.test.ts).
 */
import pkg from "../../package.json";
import type { Choice } from "../../src/day-swap.ts";
import { dateShort } from "../lib/dom.ts";
import type { PlanView, SessionKind } from "../types.ts";

export const KIND_LABEL: Record<SessionKind, string> = {
  easy: "Easy", long: "Long", tempo: "Tempo", intervals: "Intervals", hills: "Hills",
  recovery: "Recovery", race: "Race", strength: "Strength", cross: "Cross-training", swim: "Swim", ride: "Ride", rest: "Rest",
};
/** The session's kind as a word, unless its name already says it ("Easy run" isn't followed by "Easy"). */
export const kindWord = (kind: SessionKind, title: string) => (title.toLowerCase().includes(KIND_LABEL[kind].toLowerCase()) ? "" : KIND_LABEL[kind]);
/** A target as read: ranges with a proper dash, and without a leading kind word the line already says ("easy, 103-119 bpm" is "103–119 bpm"). */
export function tidyTarget(target: string, kind: SessionKind): string {
  const [ranged, word] = [target.replace(/(\d)\s?-\s?(\d)/g, "$1–$2"), `${KIND_LABEL[kind].toLowerCase()}, `];
  return ranged.toLowerCase().startsWith(word) ? ranged.slice(word.length) : ranged;
}

export const fullDay = (iso = "") => new Date(`${iso}T12:00:00`).toLocaleDateString([], { weekday: "long" });

/** A choice as a few words on a button. */
export function choiceLabel(c: Choice): string {
  switch (c.to) {
    case "swim": return "Swim instead";
    case "ride": return "Ride instead";
    case "treadmill": return "Treadmill instead";
    case "short": return `Shorter, ${c.minutes ?? 20} min`;
    case "move": return `Move to ${fullDay(c.day)}`;
    case "nudge": return "Give me a nudge";
    default: return "Run anyway";
  }
}

/** The change you took, in a line. */
export function takenLine(title: string, c: Choice): string {
  switch (c.to) {
    case "swim": return `A ${c.minutes ?? 0} min swim instead of ${title} today.`;
    case "ride": return `A ${c.minutes ?? 0} min ride instead of ${title} today.`;
    case "treadmill": return `${title} on the treadmill today.`;
    case "short": return `${title} cut to ${c.minutes ?? 0} easy minutes today.`;
    default: return `${title} moved to ${fullDay(c.day)}.`;
  }
}

/** What to send for a choice; `why`: the reason it was suggested, or that you asked. */
export const changeBody = (at: { date: string; kind: string }, c: Choice, why: string) =>
  c.to === "run" ? { date: at.date, kind: at.kind, to: "keep", reason: "ran anyway" } : { date: at.date, kind: at.kind, to: c.to, reason: why, ...(c.day ? { day: c.day } : {}) };

/** What to ask first, from what you have: a plan or not, a race or a date ahead or not. */
export function starters(v: Pick<PlanView, "plan" | "goals" | "today"> | null): string[] {
  const race = v?.goals.race?.date && v.goals.race.date >= v.today ? v.goals.race : null;
  const date = race?.date ?? (v?.plan?.target_date && v.plan.target_date >= v.today ? v.plan.target_date : null);
  const goal = race?.name ?? (date ? dateShort(new Date(`${date}T12:00:00`)) : null);
  return [
    "How is my training going?",
    v?.plan ? "Should I change anything this week?" : "Make me a training plan",
    "Was my last run too hard?",
    goal ? `Am I on track for ${goal}?` : "What race could I aim for?",
    "Why has my easy pace changed?",
  ];
}

/** A reported reply as a GitHub issue, filled in and short enough for a link: why, what was asked, what came back, who wrote it. */
export function reportIssue(reason: string, note: string, r: { question: string; reply: string; by?: string }): string {
  const quote = (s: string, max: number) => s.slice(0, max).split("\n").map((l) => `> ${l}`).join("\n");
  const body = [
    `**Why:** ${reason}`,
    ...(note.trim() ? [`**Note:** ${note.trim()}`] : []),
    `**Answered by:** ${r.by ?? "?"}`,
    `**Tartan:** ${pkg.version}, web`,
    "",
    "**Asked:**",
    quote(r.question, 800),
    "",
    "**Reply:**",
    quote(r.reply, 3000),
  ].join("\n");
  return `https://github.com/sanjinpepic/Tartan/issues/new?${new URLSearchParams({ title: `Coach reply reported: ${reason}`.slice(0, 120), body: body.slice(0, 5500), labels: "coach-report" })}`;
}
