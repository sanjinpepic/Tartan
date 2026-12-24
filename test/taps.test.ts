import { expect, test } from "bun:test";

test("a tapped notification opens the same place on both phones", async () => {
  (globalThis as { location?: unknown }).location ??= new URL("http://localhost/");
  const { tapScreen } = await import("../web/lib/taps.ts");
  expect(tapScreen({ key: "2026-12-24" })).toBe("#today");
  expect(tapScreen({ key: "x", after: true, kind: "strength", date: "2026-12-24" })).toBe("#lift/2026-12-24");
  expect(tapScreen({ key: "x", after: true, kind: "easy", date: "2026-12-24" })).toBe("#today");
  // Sunday's review is read on Coach.
  expect(tapScreen({ key: "review" })).toBe("#coach");
  // The note after a run opens the run; when it asks how you feel now, Today, where that's asked.
  expect(tapScreen({ key: "run", activity: "watch:1" })).toBeNull();
  expect(tapScreen({ key: "run", activity: "watch:1", ask: true })).toBe("#today");
});
