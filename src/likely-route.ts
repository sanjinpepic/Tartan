/**
 * The way you'll likely run today, before you run it: the GPS line of a recent outdoor run of
 * about today's distance (a launcher's glance card draws it as a small breadcrumb). Recent and
 * close in distance wins; treadmill and virtual runs have no line, so they never count.
 */
import type { ActivityRow, Library } from "./library.ts";

export interface LikelyRoute {
  /** The run it comes from, by its name (or "Your 8 km on 12 Dec"). */
  name: string;
  km: number;
  /** When that run was (UTC ISO). */
  start: string;
  /** [lat, lng] pairs, rounded to 5 decimals, at most `max` of them. */
  line: Array<[number, number]>;
}

type Lib = Pick<Library, "activities" | "streams">;
const DAY = 86_400_000;
const indoor = /treadmill|virtual|indoor/i;

/** The candidates in order: closest in distance (within a quarter), then the most recent. */
export function rank(rows: ActivityRow[], km: number | null, now: number): ActivityRow[] {
  return rows
    .filter((r) => !indoor.test(r.sport) && !indoor.test(r.name ?? "") && (r.distance_km ?? 0) >= 1 && r.streams_from)
    .filter((r) => km == null || Math.abs(r.distance_km! - km) <= km * 0.25)
    .map((r) => ({ r, s: (km == null ? 0 : Math.abs(r.distance_km! - km) / km) + (now - Date.parse(r.start)) / DAY / 120 }))
    .sort((a, b) => a.s - b.s)
    .map((x) => x.r);
}

/** Evenly thinned to at most `max` points, ends kept, valid coordinates only. */
export function thinLine(raw: unknown, max = 48): Array<[number, number]> {
  const pts = (Array.isArray(raw) ? raw : []).filter(
    (p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && !(p[0] === 0 && p[1] === 0),
  );
  const pick = pts.length <= max ? pts : Array.from({ length: max }, (_, i) => pts[Math.round((i * (pts.length - 1)) / (max - 1))]!);
  return pick.map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5]);
}

export async function likelyRoute(lib: Lib, km: number | null, now = Date.now(), max = 48): Promise<LikelyRoute | null> {
  const rows = await lib.activities({ since: new Date(now - 90 * DAY).toISOString().slice(0, 10), sport: "run" });
  for (const r of rank(rows, km, now).slice(0, 4)) {
    const s = await lib.streams(r.id, ["latlng"], 400).catch(() => null);
    const line = thinLine((s?.streams as Record<string, unknown> | undefined)?.latlng, max);
    if (line.length < 8) continue;
    const day = new Date(r.start_local ?? r.start).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    return { name: r.name?.trim() || `Your ${Math.round(r.distance_km!)} km on ${day}`, km: Math.round(r.distance_km! * 10) / 10, start: r.start, line };
  }
  return null;
}
