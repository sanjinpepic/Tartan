/** The web's words around the plan and the chat, which must say what the phones say (web/views/plan-words.ts). */
import { describe, expect, test } from "bun:test";
import type { PlanView } from "../web/types.ts";
import { changeBody, choiceLabel, fullDay, kindWord, reportIssue, starters, takenLine, tidyTarget } from "../web/views/plan-words.ts";

describe("changing today's session", () => {
  const at = { date: "2026-10-14", kind: "easy" };
  const thursday = fullDay("2026-10-15");
  test("a choice on a button", () => {
    expect([{ to: "swim" }, { to: "ride" }, { to: "treadmill" }, { to: "short", minutes: 25 }, { to: "short" }, { to: "move", day: "2026-10-15" }, { to: "nudge" }, { to: "run" }].map((c) => choiceLabel(c as Parameters<typeof choiceLabel>[0]))).toEqual([
      "Swim instead", "Ride instead", "Treadmill instead", "Shorter, 25 min", "Shorter, 20 min", `Move to ${thursday}`, "Give me a nudge", "Run anyway",
    ]);
  });
  test("the change you took", () => {
    expect(takenLine("Easy run", { to: "swim", minutes: 40 })).toBe("A 40 min swim instead of Easy run today.");
    expect(takenLine("Easy run", { to: "treadmill" })).toBe("Easy run on the treadmill today.");
    expect(takenLine("Easy run", { to: "short", minutes: 20 })).toBe("Easy run cut to 20 easy minutes today.");
    expect(takenLine("Easy run", { to: "move", day: "2026-10-15" })).toBe(`Easy run moved to ${thursday}.`);
  });
  test("Run anyway keeps the plan; the rest say why, a move says the day", () => {
    expect(changeBody(at, { to: "run" }, "heavy rain")).toEqual({ ...at, to: "keep", reason: "ran anyway" });
    expect(changeBody(at, { to: "swim", minutes: 40 }, "heavy rain at 17:00")).toEqual({ ...at, to: "swim", reason: "heavy rain at 17:00" });
    expect(changeBody(at, { to: "move", day: "2026-10-15" }, "not feeling it")).toEqual({ ...at, to: "move", reason: "not feeling it", day: "2026-10-15" });
  });
});

test("a session's kind, only when its name doesn't say it", () => {
  expect(kindWord("easy", "Easy run")).toBe("");
  expect(kindWord("intervals", "6 × 800 m")).toBe("Intervals");
  expect(tidyTarget("easy, 103-119 bpm", "easy")).toBe("103–119 bpm");
  expect(tidyTarget("6:28 - 7:09 /km", "long")).toBe("6:28–7:09 /km");
});

test("what to ask first follows the plan and the race", () => {
  const v = (o: object) => ({ today: "2026-10-14", goals: {}, plan: null, ...o }) as unknown as PlanView;
  expect(starters(null)).toContain("Make me a training plan");
  expect(starters(v({}))[3]).toBe("What race could I aim for?");
  const planned = starters(v({ plan: { title: "x" }, goals: { race: { name: "City 10K", distance_km: 10, date: "2026-11-01" } } }));
  expect([planned[1], planned[3]]).toEqual(["Should I change anything this week?", "Am I on track for City 10K?"]);
  // A race behind you is no goal any more.
  expect(starters(v({ goals: { race: { name: "City 10K", distance_km: 10, date: "2026-10-01" } } }))[3]).toBe("What race could I aim for?");
});

test("a reported reply opens as an issue you can read first, short enough for a link", () => {
  const u = new URL(reportIssue("Made-up numbers", " wrong week ", { question: "How far?\nThis week", reply: "x".repeat(9000), by: "Gemini" }));
  expect(u.origin + u.pathname).toBe("https://github.com/sanjinpepic/Tartan/issues/new");
  expect(u.searchParams.get("title")).toBe("Coach reply reported: Made-up numbers");
  expect(u.searchParams.get("labels")).toBe("coach-report");
  const body = u.searchParams.get("body")!;
  expect(body).toContain("**Why:** Made-up numbers\n**Note:** wrong week\n**Answered by:** Gemini\n");
  expect(body).toContain("> How far?\n> This week");
  expect(body.length).toBeLessThanOrEqual(5500);
});
