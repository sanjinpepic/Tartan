/**
 * What you tell your home screen (a launcher you allowed, through the phone's GlanceProvider): how
 * anxious you feel, a workout nothing recorded, or that one of those was a mistake. Tartan may be
 * closed when you say it, so the phone keeps it (HomeInbox) and it's filed here when Tartan next
 * runs, with the time you said it. Each has its own id, so filing it twice changes nothing.
 */
import { Anxiety, sinceFor } from "./anxiety.ts";
import type { Library } from "./library.ts";
import { LOGGED_SPORTS } from "./logged.ts";
import { sportFamily } from "./merge.ts";
import { today } from "./plan.ts";

export interface Told {
  id: string;
  kind: "anxiety" | "workout" | "undo";
  /** When it was said (epoch ms). */
  at: number;
  /** anxiety: before or after a run, or now (no run about). */
  when?: string;
  level?: number;
  run?: string;
  /** workout */
  sport?: string;
  km?: number;
  min?: number;
  name?: string;
  /** undo: the id of what's taken back, and when that was said. */
  of?: string;
  of_at?: number;
}

const DAY = 86400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const day = (ms: number) => new Date(ms).toLocaleDateString("sv");
/** Kept at most this long before it's filed: a time further back, or ahead, isn't believed. */
const OLDEST = 14 * DAY;

/** Files one. What it says it did; throws when it can't be anything. */
export async function file(lib: Library, t: Told, now = Date.now()): Promise<"kept" | "already" | "gone"> {
  if (!t || typeof t.id !== "string" || !/^[\w-]{4,40}$/.test(t.id)) throw new Error("which one?");
  const at = Number(t.at);
  if (!(at > now - OLDEST && at < now + 5 * 60_000)) throw new Error("when?");
  if (t.kind === "undo") {
    const [felt, logged] = [await new Anxiety(lib.disk).remove(Number(t.of_at)), await lib.logged.remove(String(t.of))];
    if (logged) lib.invalidate();
    return felt || logged ? "gone" : "already";
  }
  if (t.kind === "anxiety") {
    const run = t.run ? await lib.find(String(t.run)) : undefined;
    await new Anxiety(lib.disk).save({ when: String(t.when ?? ""), ...(t.level == null ? {} : { level: t.level }), ...(run ? { run } : {}) }, await lib.activities({ since: sinceFor(day(at), 1) }), at);
    return "kept";
  }
  if (t.kind !== "workout") throw new Error("what is it?");
  const sport = LOGGED_SPORTS.find((s) => s === t.sport);
  if (!sport) throw new Error("which sport?");
  const [km, min] = [Number(t.km ?? 0), Number(t.min ?? 0)];
  if (!(km > 0 && km <= 500) && !(min >= 1 && min <= 1440)) throw new Error("how far, or how long?");
  if ((await lib.logged.all()).some((w) => w.id === t.id)) return "already";
  const date = day(at) > today() ? today() : day(at);
  // A recording of it (the watch, Strava) says more than your words do.
  const since = new Date(`${date}T00:00:00`).toISOString();
  const until = new Date(`${date}T23:59:59.999`).toISOString();
  const same = (await lib.activities({ since, until })).filter((r) => sportFamily(r.sport) === sportFamily(sport) && !(r.sources.length === 1 && r.sources[0] === "logged"));
  if (same.some((r) => !km || !r.distance_km || Math.abs(r.distance_km - km) <= Math.max(0.6, km * 0.15))) return "already";
  // Said when it was done: it started that much earlier, if that's still the same day.
  const began = new Date(at - min * 60_000);
  const time = day(began.getTime()) === date ? `${pad(began.getHours())}:${pad(began.getMinutes())}` : "00:00";
  await lib.logged.add({ date, time, sport, name: (t.name?.trim() || NAMES[sport] || sport).slice(0, 60), ...(min >= 1 ? { minutes: Math.round(min) } : {}), ...(km > 0 ? { distance_m: Math.round(km * 1000) } : {}) }, t.id);
  lib.invalidate();
  return "kept";
}

const NAMES: Partial<Record<(typeof LOGGED_SPORTS)[number], string>> = { WeightTraining: "Strength", NordicSki: "Ski" };
