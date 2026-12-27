/**
 * Anxiety, before and after a run, in your own numbers: 1 calm … 5 very anxious. The coach asks on
 * Today before a planned run and again when the run comes in (or in the chat), and each week says
 * what running did to it: before against after, this week against last, and the weeks you ran more
 * against the weeks you ran less. Off until you turn it on (Settings, Training times). An answer
 * can also be about no run at all ("now", from the home screen): kept beside them, and never
 * counted as before or after one.
 *
 * What it isn't: a test or a diagnosis. It never changes the plan or readiness, the words say what
 * went together and not what caused what, and when it stays high for two weeks they say to talk to
 * someone. Kept in coach/anxiety.json with the rest of your data.
 */
import { readJson, type Disk } from "./disk.ts";
import { sportFamily } from "./merge.ts";
import { mondayOf } from "./plan.ts";

export const FILE = "coach/anxiety.json";
export type Level = 1 | 2 | 3 | 4 | 5;
export const LEVELS = [1, 2, 3, 4, 5] as const;
/** The scale's words, 1 to 5. */
export const LEVEL_NAME: Record<Level, string> = { 1: "calm", 2: "a little anxious", 3: "anxious", 4: "quite anxious", 5: "very anxious" };

const HOUR = 3600_000;
/** An answer before a run counts for a run that starts within this long. */
const BEFORE_MS = 12 * HOUR;
/** "Now" for a run just started: the watch's clock and the phone's differ a little. */
const SLACK_MS = 5 * 60_000;
/** How it felt after a run is asked this long, no longer: later it's a guess. */
export const AFTER_MS = 12 * HOUR;
/** A difference smaller than this is "about the same". */
const SAME = 0.3;
/** Weeks needed on each side before more running is held against less. */
const EACH_SIDE = 3;

export interface Entry {
  when: "before" | "after" | "now";
  /** When it was answered (ISO, UTC). */
  at: string;
  /** Missing: asked, and put away with Not now. */
  level?: Level;
  /** After: the run (its id in the library, and its start should the id change). */
  run?: string;
  start?: string;
}
export type Entries = Record<string, Entry>;

export interface Run {
  id: string;
  /** Epoch ms. */
  start: number;
  end: number;
  /** Local day, YYYY-MM-DD. */
  date: string;
  km: number;
  name: string;
}

export interface RatedRun extends Run {
  before?: Level;
  after?: Level;
}

export interface AnxietyWeek {
  /** Its Monday. */
  week: string;
  current: boolean;
  runs: number;
  km: number;
  /** Runs with both answers, and their averages; null without any. */
  rated: number;
  before: number | null;
  after: number | null;
  /** After minus before: under zero, lower after running. */
  change: number | null;
  /** The average before a run over every run answered before, and how many. */
  arriving: number | null;
  arriving_n: number;
  /** The average of the answers about no run, and how many; left out without any. */
  other?: number;
  other_n?: number;
}

/** The weeks you ran more against the weeks you ran less: how anxious you were before runs in each. */
export interface Amount {
  state: "soon" | "lower" | "higher" | "same";
  /** Full weeks still needed before it says anything. */
  weeks_needed: number;
  /** A week counts as more from this many km. */
  from_km?: number;
  more?: number;
  less?: number;
  text: string;
}

export interface Ask {
  when: "before" | "after";
  /** After: the run. */
  run?: string;
  question: string;
  detail: string;
  /** Asked no longer than this (epoch ms). */
  until?: number;
}

export interface Said {
  when: "before" | "after";
  level: Level;
  run?: string;
  text: string;
}

export interface AnxietyView {
  on: boolean;
  /** What the coach asks now, if anything. */
  ask: Ask | null;
  /** The answer that stands now (the last run's, or the next one's), to change. */
  said: Said | null;
  /** Oldest first, the current week last; from the first week with an answer. */
  weeks: AnxietyWeek[];
  /** The week in words, the most useful line first. */
  lines: string[];
  amount: Amount | null;
  /** It's been high for two weeks: a word about talking to someone. */
  care: string | null;
}

type Row = { id: string; start: string; start_local?: string; sport: string; name?: string; distance_km?: number; moving_min?: number; elapsed_min?: number };
type PlanLike = { today: string; weeks: Array<{ days: Array<{ date: string; sessions: Array<{ kind: string; title: string; status?: string; duration_min?: number }> }> }> };

const NOT_RUNS = new Set(["rest", "strength", "cross", "swim", "ride"]);
const one = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const round1 = (n: number) => Math.round(n * 10) / 10;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const isLevel = (v: unknown): v is Level => LEVELS.includes(v as Level);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/** The runs among the workouts, oldest first (as short as the note after a run takes them). */
export function runsOf(rows: Row[]): Run[] {
  return rows
    .filter((r) => sportFamily(r.sport) === "run" && ((r.distance_km ?? 0) >= 0.5 || (r.moving_min ?? 0) >= 5) && Number.isFinite(Date.parse(r.start)))
    .map((r) => {
      const start = Date.parse(r.start);
      return { id: r.id, start, end: start + (r.elapsed_min ?? r.moving_min ?? 0) * 60_000, date: r.start_local?.slice(0, 10) ?? new Date(start).toLocaleDateString("sv"), km: r.distance_km ?? 0, name: r.name ?? "Run" };
    })
    .sort((a, b) => a.start - b.start);
}

const isAfter = (e: Entry, r: Run) => e.when === "after" && (e.run === r.id || (!!e.start && Math.abs(Date.parse(e.start) - r.start) < SLACK_MS));

/**
 * Each run with its answers. Before: the last one given in the 12 hours up to its start, and since
 * the run before it began (so an answer counts for one run only). After: the one given for that run.
 */
export function rate(runs: Run[], entries: Entries): RatedRun[] {
  const all = Object.values(entries).filter((e) => isLevel(e.level)).sort((a, b) => a.at.localeCompare(b.at));
  return runs.map((r, i) => {
    const from = Math.max(r.start - BEFORE_MS, (runs[i - 1]?.start ?? -Infinity) + SLACK_MS);
    const before = all.filter((e) => e.when === "before" && Date.parse(e.at) > from && Date.parse(e.at) <= r.start + SLACK_MS).at(-1)?.level;
    const after = all.filter((e) => isAfter(e, r)).at(-1)?.level;
    return { ...r, ...(before ? { before } : {}), ...(after ? { after } : {}) };
  });
}

/** Week by week, oldest first, the last one holding `today`. */
export function weekly(rated: RatedRun[], today: string, weeks: number, entries: Entries = {}): AnxietyWeek[] {
  const now = mondayOf(today);
  const others = Object.values(entries).flatMap((e) => (e.when === "now" && e.level ? [{ level: e.level, date: new Date(e.at).toLocaleDateString("sv") }] : []));
  return Array.from({ length: weeks }, (_, i) => {
    const week = addDays(now, -7 * (weeks - 1 - i));
    const end = addDays(week, 7);
    const rs = rated.filter((r) => r.date >= week && r.date < end);
    const both = rs.filter((r) => r.before && r.after);
    const arriving = rs.flatMap((r) => (r.before ? [r.before] : []));
    const [b, a] = [mean(both.map((r) => r.before!)), mean(both.map((r) => r.after!))];
    const other = others.filter((x) => x.date >= week && x.date < end).map((x) => x.level);
    return { week, current: week === now, runs: rs.length, km: round1(rs.reduce((n, r) => n + r.km, 0)), rated: both.length, before: b, after: a, change: b === null || a === null ? null : a - b, arriving: mean(arriving), arriving_n: arriving.length, ...(other.length ? { other: mean(other)!, other_n: other.length } : {}) };
  });
}

/**
 * More running against less: the full weeks with answers, split at the middle by km, and how
 * anxious you were before runs in each half. Says nothing until there are three weeks a side.
 */
export function byAmount(weeks: AnxietyWeek[]): Amount {
  const full = weeks.filter((w) => !w.current && w.arriving !== null).sort((a, b) => a.km - b.km);
  const need = EACH_SIDE * 2 - full.length;
  if (need > 0) return { state: "soon", weeks_needed: need, text: `${need} more full week${need === 1 ? "" : "s"} with answers, and this says whether the weeks you run more are calmer.` };
  const half = Math.floor(full.length / 2);
  const [lo, hi] = [full.slice(0, half), full.slice(-half)];
  const [less, more] = [mean(lo.map((w) => w.arriving!))!, mean(hi.map((w) => w.arriving!))!];
  const from_km = Math.round(hi[0]!.km);
  const flat = Math.round(lo.at(-1)!.km) >= from_km;
  if (flat) return { state: "same", weeks_needed: 0, text: "Your weeks are all about the same length, so there's no more or less to compare yet." };
  const d = more - less;
  const state = Math.abs(d) < 0.5 ? "same" : d < 0 ? "lower" : "higher";
  const nums = `${one(more)} before runs in weeks of ${from_km} km and up, ${one(less)} in shorter ones`;
  const text =
    state === "lower" ? `The weeks you run more are calmer: ${nums}. They go together; it doesn't prove one causes the other.`
    : state === "higher" ? `The weeks you run more are more anxious: ${nums}. They go together; it doesn't prove one causes the other.`
    : `How much you run in a week makes no clear difference: ${nums}.`;
  return { state, weeks_needed: 0, from_km, more: round1(more), less: round1(less), text };
}

/** A week's before and after in a sentence; null without a run that has both. */
export function weekLine(w: AnxietyWeek, lead: string): string | null {
  if (w.change === null) return null;
  const runs = `${w.rated} run${w.rated === 1 ? "" : "s"}`;
  const d = Math.abs(w.change);
  const how = d < SAME ? "about the same" : `${one(d)} ${w.change < 0 ? "lower" : "higher"}`;
  return `${lead}: ${one(w.before!)} before, ${one(w.after!)} after, over ${runs}. ${how.charAt(0).toUpperCase()}${how.slice(1)} after running.`;
}

/** This week's start against the last's, when both have two answers or more. */
function trendLine(now: AnxietyWeek | undefined, last: AnxietyWeek | undefined, lead: string): string | null {
  if (!now || !last || now.arriving_n < 2 || last.arriving_n < 2) return null;
  const d = now.arriving! - last.arriving!;
  if (Math.abs(d) < SAME) return `${lead} at ${one(now.arriving!)}, about the same as the week before.`;
  return `${lead} at ${one(now.arriving!)}, ${d < 0 ? "down" : "up"} from ${one(last.arriving!)} the week before.`;
}

const CARE = "It's been high for two weeks now. Running can help, but it isn't the only help: talk to someone you trust, or to your doctor.";
/** Two weeks in a row at 4 or more before runs, on two answers or more each, the later one ending at `i`. */
const careAt = (ws: AnxietyWeek[], i: number) => i > 0 && [ws[i]!, ws[i - 1]!].every((w) => w.arriving_n >= 2 && w.arriving! >= 4);

/** The facts of the week that starts on `week`, for the coach's weekly review; [] without answers. */
export function reviewFacts(rated: RatedRun[], week: string): string[] {
  const ws = weekly(rated, week, 13).map((w) => ({ ...w, current: false }));
  const w = ws.at(-1)!;
  const amount = byAmount(ws);
  return [weekLine(w, "That week"), trendLine(w, ws.at(-2), "Runs started"), w.arriving_n && amount.state !== "soon" ? amount.text : null, careAt(ws, ws.length - 1) ? CARE : null].filter((x): x is string => !!x);
}

/** What the coach asks now: about the run that just came in, else before today's run. */
export function askNow(runs: Run[], entries: Entries, plan: PlanLike | null, now: number, today: string): Ask | null {
  const last = runs.at(-1);
  const all = Object.values(entries);
  if (last && now >= last.end && now - last.end <= AFTER_MS && !all.some((e) => isAfter(e, last)))
    return { when: "after", run: last.id, question: "How anxious did you feel after your run?", detail: [last.name, last.km ? `${one(last.km)} km` : null].filter(Boolean).join(" · "), until: last.end + AFTER_MS };
  // Before: a run planned and not done; or, with no plan for today, a day without a run yet.
  const day = plan?.weeks.flatMap((w) => w.days).find((d) => d.date === today);
  const next = day?.sessions.find((s) => !NOT_RUNS.has(s.kind) && s.status !== "done");
  if (day ? !next : runs.some((r) => r.date === today)) return null;
  if (standing(entries, runs, now, today)) return null;
  return { when: "before", question: "How anxious do you feel before your run?", detail: next ? `${next.title}. Best answered as you head out.` : "If you're running today. Best answered as you head out.", until: Date.parse(`${addDays(today, 1)}T00:00:00`) };
}

/** The answer (or Not now) already given today for the run still to come: its key and entry. */
function standing(entries: Entries, runs: Run[], now: number, today: string): [string, Entry] | null {
  const since = Math.max(now - BEFORE_MS, (runs.at(-1)?.start ?? -Infinity) + SLACK_MS);
  return Object.entries(entries).filter(([, e]) => e.when === "before" && Date.parse(e.at) > since && new Date(e.at).toLocaleDateString("sv") === today).sort(([, a], [, b]) => a.at.localeCompare(b.at)).at(-1) ?? null;
}

/** The answer that stands, in a line, to look back at or change. */
function saidNow(rated: RatedRun[], entries: Entries, now: number, today: string): Said | null {
  const next = standing(entries, rated, now, today)?.[1];
  const last = rated.at(-1);
  // The newest answer: one about the run just done comes after an older one about a run to come.
  const since = last ? Object.values(entries).filter((e) => e.level && isAfter(e, last)).map((e) => e.at).sort().at(-1) : undefined;
  if (next?.level && !(since && since >= next.at)) return { when: "before", level: next.level, text: `${next.level} of 5 before this run, ${LEVEL_NAME[next.level]}.${next.level >= 4 ? " Take the first ten minutes easy. Turning back is fine." : ""}` };
  if (!last?.after || now - last.end > AFTER_MS) return null;
  const { before: b, after: a } = last;
  const text = !b ? `${a} of 5 after your run, ${LEVEL_NAME[a]}.` : a < b ? `${b} before, ${a} after: lower than when you set off.` : a > b ? `${b} before, ${a} after: higher this time. One run doesn't say much.` : `${b} before, ${a} after: the same.`;
  return { when: "after", level: a, run: last.id, text };
}

export class Anxiety {
  constructor(private readonly disk: Disk) {}

  async entries(): Promise<Entries> {
    const d = await readJson<Entries>(this.disk, FILE);
    return d && typeof d === "object" && !Array.isArray(d) ? d : {};
  }

  /** Keep an answer (no level: Not now). Answering again for the same run takes the first one's place. */
  async save(a: { when: string; level?: number; run?: { id: string; start: string | number } }, rows: Row[], now = Date.now()): Promise<Entry> {
    if (a.when !== "before" && a.when !== "after" && a.when !== "now") throw new Error("before or after the run?");
    if (a.when === "now" && a.level === undefined) throw new Error("anxiety is 1 (calm) to 5 (very anxious)");
    if (a.level !== undefined && !isLevel(a.level)) throw new Error("anxiety is 1 (calm) to 5 (very anxious)");
    if (a.when === "after" && !a.run) throw new Error("which run?");
    const all = await this.entries();
    const at = new Date(now).toISOString();
    const entry: Entry = { when: a.when, at, ...(a.level ? { level: a.level as Level } : {}), ...(a.when === "after" ? { run: a.run!.id, start: new Date(a.run!.start).toISOString() } : {}) };
    const same = a.when === "after" ? Object.keys(all).find((k) => isAfter(all[k]!, { id: entry.run!, start: Date.parse(entry.start!) } as Run)) : a.when === "now" ? undefined : standing(all, runsOf(rows), now, new Date(now).toLocaleDateString("sv"))?.[0];
    all[same ?? (a.when === "after" ? `after:${entry.run}` : `${a.when}:${at}`)] = entry;
    await this.disk.write(FILE, JSON.stringify(all));
    return entry;
  }

  /** Takes back the answer given at [at] (epoch ms); false when there's none. */
  async remove(at: number): Promise<boolean> {
    const all = await this.entries();
    const k = Object.keys(all).find((x) => Date.parse(all[x]!.at) === at);
    if (!k) return false;
    delete all[k];
    await this.disk.write(FILE, JSON.stringify(all));
    return true;
  }

  /** Everything the screens and the coach show, from the workouts of the last `weeks` weeks. */
  async view(o: { on: boolean; rows: Row[]; plan: PlanLike | null; today: string; weeks?: number; now?: number }): Promise<AnxietyView> {
    const now = o.now ?? Date.now();
    const entries = await this.entries();
    const runs = runsOf(o.rows);
    const rated = rate(runs, entries);
    const all = weekly(rated, o.today, o.weeks ?? 12, entries);
    const first = all.findIndex((w) => w.arriving_n || w.rated || w.other_n);
    const weeks = first < 0 ? [] : all.slice(first);
    const [cur, last] = [weeks.at(-1), weeks.at(-2)];
    const lines = [
      (cur && weekLine(cur, "This week")) ?? (last && weekLine(last, "Last week")),
      trendLine(cur, last, "You're starting runs this week"),
      cur?.other_n ? `Away from runs this week: ${one(cur.other!)}, over ${cur.other_n} answer${cur.other_n === 1 ? "" : "s"}.` : null,
    ].filter((x): x is string => !!x);
    return {
      on: o.on,
      ask: o.on ? askNow(runs, entries, o.plan, now, o.today) : null,
      said: o.on ? saidNow(rated, entries, now, o.today) : null,
      weeks,
      lines,
      amount: weeks.length ? byAmount(weeks) : null,
      care: careAt(weeks, weeks.length - 1) || careAt(weeks, weeks.length - 2) ? CARE : null,
    };
  }
}

/** The library rows `weeks` weeks of the view need (from the first week's Monday, a day to spare). */
export const sinceFor = (today: string, weeks: number) => addDays(mondayOf(today), -7 * (weeks - 1) - 1);
