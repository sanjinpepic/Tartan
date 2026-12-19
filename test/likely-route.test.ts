import { describe, expect, test } from "bun:test";
import { likelyRoute, rank, thinLine } from "../src/likely-route.ts";
import type { ActivityRow } from "../src/library.ts";

const now = Date.parse("2026-12-17T12:00:00Z");
const row = (id: string, km: number, daysAgo: number, sport = "Run", streams = true): ActivityRow =>
  ({ id, start: new Date(now - daysAgo * 86_400_000).toISOString(), sport, name: `Run ${id}`, distance_km: km, sources: ["watch"], ...(streams ? { streams_from: "watch" } : {}) }) as ActivityRow;
const loop = (n: number) => Array.from({ length: n }, (_, i) => [59.34 + Math.sin(i / 10) / 100, 18.05 + Math.cos(i / 10) / 100]);

describe("likely route", () => {
  test("close in distance and recent wins; treadmills and lines-less runs never", () => {
    const rows = [row("far", 15, 1), row("old", 8, 80), row("near", 7.6, 3), row("mill", 8, 1, "Treadmill"), row("nogps", 8, 1, "Run", false)];
    expect(rank(rows, 8, now).map((r) => r.id)).toEqual(["near", "old"]);
    expect(rank(rows, null, now)[0]!.id).toBe("far");
  });

  test("a line is thinned, rounded and cleaned of empty fixes", () => {
    const line = thinLine([[0, 0], ...loop(400), ["x", 1]], 48);
    expect(line.length).toBe(48);
    expect(line[0]).toEqual([59.34, 18.06]);
    expect(String(line[5]![0]).split(".")[1]!.length).toBeLessThanOrEqual(5);
  });

  test("skips a run whose line is missing and takes the next", async () => {
    const lib = {
      activities: async () => [row("a", 8, 1), row("b", 8.2, 4)],
      streams: async (id: string) => ({ streams: { latlng: id === "a" ? [] : loop(200) } }),
    };
    const r = await likelyRoute(lib as never, 8, now);
    expect(r?.name).toBe("Run b");
    expect(r?.km).toBe(8.2);
    expect(r?.line.length).toBe(48);
    expect(await likelyRoute({ activities: async () => [], streams: async () => ({}) } as never, 8, now)).toBeNull();
  });
});
