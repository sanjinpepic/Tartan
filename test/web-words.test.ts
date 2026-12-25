/** The web's small wordings that must say what the phones say (web/lib/dom.ts). */
import { describe, expect, test } from "bun:test";
import { ago, sportTitle, startOf, weatherLine, weekDelta, zoneTime } from "../web/lib/dom.ts";

describe("a week against the week before", () => {
  test("a week under way is never set against a whole one", () => {
    expect(weekDelta(12.4, 37.4, " km", 1, true)).toBe(`so far · week before ${(37.4).toLocaleString([], { minimumFractionDigits: 1 })} km`);
    expect(weekDelta(12.4, 0, " km", 1, true)).toBe("so far");
  });
  test("a whole week is", () => {
    expect(weekDelta(30, 25, " km", 1, false)).toBe(`+${(5).toLocaleString([], { minimumFractionDigits: 1 })} km on the week before`);
    expect(weekDelta(25, 30, " km", 0, false)).toBe("−5 km on the week before");
    expect(weekDelta(25.02, 25, " km", 1, false)).toBe("same as the week before");
    expect(weekDelta(25, 0, " km", 1, false)).toBe("");
  });
});

test("a few seconds in a zone aren't none", () => {
  expect([0, 1, 59, 60, 3600].map(zoneTime)).toEqual(["0 min", "<1 min", "<1 min", "1 min", "1 h 00"]);
});

test("a workout without a name reads as its sport", () => {
  expect(sportTitle("running")).toBe("Running");
  expect(sportTitle("cross_country_skiing")).toBe("Cross country skiing");
});

test("a start in another time zone shows the clock where it was done", () => {
  expect(startOf({ start: "2026-07-14T22:30:00Z", start_local: "2026-07-15T07:30:00Z" }).getHours()).toBe(7);
  expect(startOf({ start: "2026-07-14T22:30:00Z" }).getTime()).toBe(Date.parse("2026-07-14T22:30:00Z"));
});

test("the weather in a line: what it felt like only when it differs, the wind only when there is some", () => {
  expect(weatherLine({ temp_c: 4.2, feels_c: 0.3, condition: "rain", sky: "Light rain", wind_kmh: 18 })).toBe("Light rain, 4° (feels 0°), wind 18\u00a0km/h");
  expect(weatherLine({ temp_c: 12, feels_c: 12.4, condition: "clear", sky: "Clear", wind_kmh: 0 })).toBe("Clear, 12°");
});

test("how long ago, in the phones' words", () => {
  const before = (min: number) => ago(new Date(Date.now() - min * 60_000 - 500));
  expect([0, 1, 5, 60, 150, 1440, 4000].map(before)).toEqual(["just now", "1 minute ago", "5 minutes ago", "1 hour ago", "2 hours ago", "1 day ago", "2 days ago"]);
});
