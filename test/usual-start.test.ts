import { describe, expect, test } from "bun:test";
import { usualStart } from "../web/lib/usual-start.ts";

describe("usualStart: when today's session is likely, from the last run", () => {
  const now = new Date(2026, 11, 17, 9, 30);
  test("later today at the last run's clock time", () => {
    const at = usualStart("2026-12-15T18:05:00", now)!;
    const d = new Date(at);
    expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([17, 18, 5]);
  });
  test("nothing once that time has passed, or without a time", () => {
    expect(usualStart("2026-12-15T07:10:00", now)).toBeUndefined();
    expect(usualStart(undefined, now)).toBeUndefined();
    expect(usualStart("2026-12-15", now)).toBeUndefined();
  });
});
