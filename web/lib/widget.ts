/**
 * What the home-screen widget shows (android TodayWidget): today's session and its detail, how
 * you are (the morning check's word when it says go easy, else readiness), the week's km, and
 * the sync board's lanes. Sent after each sync and when the app goes to the background; the
 * widget draws it and keeps the "2h" times moving itself.
 */
import { registerPlugin } from "@capacitor/core";
import { dateShort, fmtDuration, num } from "./dom.ts";
import { getLanes } from "./lanes.ts";
import { app, isNative, log } from "../state.ts";
import type { Activity, PlanView, TodayView } from "../types.ts";
import type { AnxietyView } from "../../src/anxiety.ts";
import * as watch from "../watch.ts";
import { usualStart } from "./usual-start.ts";

const Widget = registerPlugin<{ update(d: Record<string, unknown>): Promise<void> }>("TartanWidget");

/** A session you'd run outside (not strength, rides, swims or a treadmill). */
const isRun = (x: { kind?: string; title?: string; sport?: string }) =>
  !/strength|cross|gym|bike|ride|swim|treadmill|mobility|yoga/i.test(`${x.kind ?? ""} ${x.sport ?? ""} ${x.title ?? ""}`);

export async function updateWidget(): Promise<void> {
  if (!isNative) return;
  try {
    const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
    const [t, plan, r, ax, recent] = await Promise.all([
      app.api.json<TodayView>("/api/today"),
      app.api.json<PlanView>("/api/plan").catch(() => null),
      app.api.json<{ checkin: unknown; readiness: { level: "ready" | "go easy" | "rest" } }>("/api/readiness").catch(() => null),
      app.api.json<AnxietyView>("/api/anxiety?weeks=4").catch(() => null),
      app.api.json<Activity[]>(`/api/library/activities?limit=20&since=${encodeURIComponent(weekAgo)}`).catch(() => null),
    ]);
    const week = plan?.weeks.find((w) => w.when === "current");
    const day = week?.days.find((d) => d.date === plan?.today);
    const s = day?.sessions.find((x) => x.kind !== "rest");
    const what = (x: NonNullable<typeof s>) => [x.duration_min ? fmtDuration(x.duration_min) : x.distance_km ? `${num(x.distance_km, x.distance_km < 10 ? 1 : 0)} km` : "", x.target ?? ""].filter(Boolean).join(" · ");
    // A rest day: the next session, so the widget is still worth a glance.
    const next = !s ? plan?.weeks.flatMap((w) => w.days).find((d) => d.date > (plan?.today ?? "") && d.sessions.some((x) => x.kind !== "rest")) : undefined;
    const nextS = next?.sessions.find((x) => x.kind !== "rest");
    const title = !s ? "Rest day" : s.status === "done" ? `${s.title}: done` : s.title;
    const detail = s && s.status !== "done" ? what(s) : nextS ? `Next: ${nextS.title}, ${new Date(`${next!.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long" })}` : plan ? "" : "Make a plan on the Coach tab.";
    const easy = !!r?.checkin && r.readiness.level !== "ready";
    const ready = easy ? (r!.readiness.level === "rest" ? "Rest or very easy" : "Go easy today") : t.readiness.state === "new" ? "Getting to know you" : t.readiness.title;
    const tone = easy || t.readiness.state === "tired" ? "warn" : t.readiness.state === "fresh" || t.readiness.state === "rested" ? "good" : "accent";
    const planned = week ? week.planned.km || week.target_km || 0 : 0;
    const km = week ? week.done.km : t.week.km;
    const lanes = getLanes();
    // When today's session is likely: the time of day of your last run, if that's still ahead.
    // A launcher's glance page (Aether) raises the card onto its home an hour before.
    const at = s && s.status !== "done" ? usualStart(t.last?.activity.start_local ?? t.last?.activity.start) : undefined;
    // The way you'll likely run it (a launcher draws it as a breadcrumb before the run): a recent run of about this distance.
    const runKm = s ? (s.distance_km ?? (s.duration_min ? s.duration_min / 6 : null)) : null;
    const route = s && s.status !== "done" && isRun(s)
      ? await app.api.json<{ name: string; km: number; line: Array<[number, number]> } | null>(`/api/likely-route${runKm ? `?km=${runKm.toFixed(1)}` : ""}`).catch(() => null)
      : null;
    await Widget.update({
      ...(at ? { at, lead_min: 60 } : {}),
      ...(route ? { route: { label: route.name, km: route.km, line: route.line } } : {}),
      // For a home screen allowed your check-ins (GlanceProvider, its own permission): what's asked and what stands.
      ...(ax?.on ? { check: { ask: ax.ask, said: ax.said } } : {}),
      // The week's workouts, for the home's own timeline.
      done: (recent ?? []).map((a) => ({ id: a.id, name: a.name ?? a.sport, sport: a.sport, start: Date.parse(a.start), km: a.distance_km ?? 0, min: Math.round(a.moving_min ?? a.elapsed_min ?? 0) })),
      when: dateShort(new Date()),
      label: s ? "Today's session" : "",
      title,
      detail,
      ready,
      tone,
      // The week as Today draws it (the widget's ring and day bars): its kilometres, the goal, each day.
      km,
      goal: planned || t.week.usual_km || 0,
      days: t.week.days.map((x) => ({ date: x.date, km: x.km, future: x.future, today: x.date === (plan?.today ?? new Date().toLocaleDateString("sv")) })),
      week: planned ? `${num(km, 1)} of ${num(planned, 0)} km this week` : `${num(km, 1)} km this week`,
      watch_on: !!watch.lastSync() || !!lanes.watch.ok,
      watch_at: lanes.watch.ok ?? 0,
      watch_failed: !!lanes.watch.error,
      strava_on: !!lanes.strava.ok,
      strava_at: lanes.strava.ok ?? 0,
      strava_failed: !!lanes.strava.error,
    });
  } catch (e) {
    log(`Widget: ${(e as Error).message}`);
  }
}

