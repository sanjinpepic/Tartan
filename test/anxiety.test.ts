/** Anxiety before and after runs (src/anxiety.ts): what's asked and when, which answer goes with which run, the weeks, the routes and the tools. */
import { beforeAll, expect, test } from "bun:test";
import { askNow, byAmount, Anxiety, rate, reviewFacts, runsOf, weekly, weekLine, type AnxietyWeek, type Entries } from "../src/anxiety.ts";
import { Coach } from "../src/coach.ts";
import { MemoryDisk } from "../src/disk.ts";
import { FILES_FOLDER, importWorkout } from "../src/import.ts";
import { Library } from "../src/library.ts";
import { savePrefs } from "../src/schedule.ts";
import { LocalStore } from "../src/store.ts";
import { dataTools } from "../src/tools.ts";
import { merge, readState, syncWith, writeState, type LinkState } from "../src/transfer.ts";
import { LocalApiBackend } from "../web/local-api.ts";

beforeAll(() => {
  (globalThis as { location?: unknown }).location = new URL("http://localhost/");
});

/** Local wall-clock time → epoch ms (the module works in the device's own days). */
const at = (s: string) => new Date(`${s}:00`).getTime();
const iso = (s: string) => new Date(at(s)).toISOString();
const row = (id: string, start: string, km = 8, sport = "Run") => ({ id, start: iso(start), start_local: `${start}:00`, sport, name: "Easy run", distance_km: km, moving_min: km * 6 });
const before = (when: string, level?: number) => ({ [`before:${iso(when)}`]: { when: "before", at: iso(when), ...(level ? { level } : {}) } }) as Entries;
const after = (run: string, start: string, when: string, level?: number) => ({ [`after:${run}`]: { when: "after", at: iso(when), run, start: iso(start), ...(level ? { level } : {}) } }) as Entries;
const plan = (date: string, ...sessions: Array<{ kind: string; status?: string }>) => ({ today: date, weeks: [{ days: [{ date, sessions: sessions.map((s) => ({ title: "Easy run", status: "planned", ...s })) }] }] });

test("an answer goes with one run: the last one before it starts, never the next run's or a stale one", () => {
  const runs = runsOf([row("b", "2026-11-18T18:00"), row("a", "2026-11-18T07:00"), row("swim", "2026-11-18T12:00", 2, "Swim"), row("tiny", "2026-11-18T13:00", 0.2)]);
  expect(runs.map((r) => r.id)).toEqual(["a", "b"]);
  const e = { ...before("2026-11-18T06:30", 5), ...before("2026-11-18T06:55", 4), ...after("a", "2026-11-18T07:00", "2026-11-18T08:00", 2) };
  expect(rate(runs, e).map((r) => [r.id, r.before, r.after])).toEqual([["a", 4, 2], ["b", undefined, undefined]]);
  // The evening before is too long ago; Not now is no answer.
  expect(rate(runs, before("2026-11-17T18:00", 5))[0]!.before).toBeUndefined();
  expect(rate(runs, before("2026-11-18T06:55"))[0]!.before).toBeUndefined();
  // The run's id changed when copies merged: its start finds it.
  expect(rate(runs, after("old", "2026-11-18T07:02", "2026-11-18T08:00", 3))[0]!.after).toBe(3);
});

test("before: asked with a run planned and not done, or without a plan; not on a rest day, nor twice", () => {
  const now = at("2026-11-18T12:00");
  const ask = (p: ReturnType<typeof plan> | null, e: Entries = {}, rows: ReturnType<typeof row>[] = []) => askNow(runsOf(rows), e, p, now, "2026-11-18")?.when ?? null;
  expect(ask(plan("2026-11-18", { kind: "easy" }))).toBe("before");
  expect(ask(plan("2026-11-18", { kind: "easy", status: "done" }))).toBeNull();
  for (const kind of ["rest", "strength", "swim"]) expect(ask(plan("2026-11-18", { kind }))).toBeNull();
  expect(ask(plan("2026-11-18"))).toBeNull();
  expect(ask(null)).toBe("before");
  expect(ask(plan("2026-11-18", { kind: "easy" }), before("2026-11-18T11:00", 3))).toBeNull();
  expect(ask(plan("2026-11-18", { kind: "easy" }), before("2026-11-18T11:00"))).toBeNull();
  // No plan, and the day's run is done and answered: nothing more.
  expect(ask(null, after("a", "2026-11-18T07:00", "2026-11-18T08:00", 2), [row("a", "2026-11-18T07:00")])).toBeNull();
});

test("after: asked about the run just in, first, for 12 hours, once", () => {
  const rows = runsOf([row("a", "2026-11-18T07:00")]);
  const p = plan("2026-11-18", { kind: "easy" });
  const a = askNow(rows, {}, p, at("2026-11-18T09:00"), "2026-11-18")!;
  expect([a.when, a.run, a.detail]).toEqual(["after", "a", "Easy run · 8.0 km"]);
  expect(askNow(rows, {}, p, at("2026-11-18T21:00"), "2026-11-18")!.when).toBe("before");
  expect(askNow(rows, after("a", "2026-11-18T07:00", "2026-11-18T09:00"), null, at("2026-11-18T09:05"), "2026-11-18")).toBeNull();
});

test("a second answer for the same run takes the first one's place; bad ones are refused", async () => {
  const s = new Anxiety(new MemoryDisk());
  const rows = [row("a", "2026-11-18T07:00")];
  await s.save({ when: "before", level: 4 }, rows, at("2026-11-18T17:00"));
  await s.save({ when: "before", level: 3 }, rows, at("2026-11-18T17:30"));
  const run = { id: "a", start: rows[0]!.start };
  await s.save({ when: "after", level: 2, run }, rows, at("2026-11-18T08:00"));
  await s.save({ when: "after", level: 1, run }, rows, at("2026-11-18T08:10"));
  expect(Object.values(await s.entries()).map((e) => [e.when, e.level])).toEqual([["before", 3], ["after", 1]]);
  await expect(s.save({ when: "before", level: 6 }, rows)).rejects.toThrow(/1 \(calm\) to 5/);
  await expect(s.save({ when: "before", level: 2.5 }, rows)).rejects.toThrow(/1 \(calm\)/);
  await expect(s.save({ when: "during", level: 2 }, rows)).rejects.toThrow(/before or after/);
  await expect(s.save({ when: "after", level: 2 }, rows)).rejects.toThrow(/which run/);
});

test("the weeks: Monday to Sunday, averages over runs with both answers, the words", () => {
  const rows = [row("s", "2026-11-15T09:00", 10), row("a", "2026-11-16T07:00", 6), row("b", "2026-11-18T07:00", 8), row("c", "2026-11-19T07:00", 5)];
  const e = {
    ...before("2026-11-15T08:55", 5), ...after("s", "2026-11-15T09:00", "2026-11-15T10:30", 3),
    ...before("2026-11-16T06:55", 4), ...after("a", "2026-11-16T07:00", "2026-11-16T08:00", 2),
    ...before("2026-11-18T06:55", 3), ...after("b", "2026-11-18T07:00", "2026-11-18T08:00", 2),
    ...before("2026-11-19T06:55", 5),
  };
  const [last, now] = weekly(rate(runsOf(rows), e), "2026-11-19", 2);
  expect(last).toMatchObject({ week: "2026-11-09", current: false, runs: 1, km: 10, rated: 1, change: -2 });
  // The third run has no after: in the runs and in how you arrived, not in before against after.
  expect(now).toMatchObject({ week: "2026-11-16", current: true, runs: 3, km: 19, rated: 2, before: 3.5, after: 2, change: -1.5, arriving: 4, arriving_n: 3 });
  expect(weekLine(now!, "This week")).toBe("This week: 3.5 before, 2.0 after, over 2 runs. 1.5 lower after running.");
  expect(weekLine({ ...now!, before: 2, after: 2.2, change: 0.2, rated: 1 }, "This week")).toBe("This week: 2.0 before, 2.2 after, over 1 run. About the same after running.");
  expect(weekLine({ ...now!, before: 2, after: 3, change: 1 }, "This week")).toContain("1.0 higher after running");
  expect(weekLine({ ...now!, change: null }, "This week")).toBeNull();
});

const wk = (km: number, arriving: number | null, n = 3, current = false): AnxietyWeek => ({ week: "2026-11-16", current, runs: 3, km, rated: 0, before: null, after: null, change: null, arriving, arriving_n: arriving === null ? 0 : n });

test("more running against less: silent until six full weeks, then which way, never as a cause", () => {
  // The week still running and weeks without answers don't count.
  expect(byAmount([wk(10, 4), wk(12, 4), wk(30, 2), wk(20, null), wk(40, 1, 3, true)])).toMatchObject({ state: "soon", weeks_needed: 3 });
  const lower = byAmount([wk(10, 4), wk(12, 4), wk(14, 3.4), wk(28, 3), wk(30, 2), wk(35, 2.2)]);
  expect(lower).toMatchObject({ state: "lower", from_km: 28, more: 2.4, less: 3.8 });
  expect(lower.text).toContain("doesn't prove one causes the other");
  expect(byAmount([wk(10, 2), wk(12, 2), wk(14, 2), wk(28, 3), wk(30, 4), wk(35, 4)]).state).toBe("higher");
  expect(byAmount([wk(10, 3), wk(12, 3), wk(14, 3), wk(28, 3.2), wk(30, 3), wk(35, 3)]).state).toBe("same");
  expect(byAmount([wk(20, 4), wk(20, 4), wk(20, 4), wk(20, 2), wk(20, 2), wk(20, 2)])).toMatchObject({ state: "same", text: expect.stringContaining("all about the same length") });
});

test("high for two weeks: a word about talking to someone, in the view and in the review", async () => {
  const disk = new MemoryDisk();
  const days = ["2026-11-10", "2026-11-12", "2026-11-17", "2026-11-19"];
  const rows = days.map((d) => row(d, `${d}T07:00`));
  const write = (levels: number[]) => disk.write("coach/anxiety.json", JSON.stringify(Object.assign({}, ...days.map((d, i) => before(`${d}T06:55`, levels[i])))));
  const s = new Anxiety(disk);
  const view = () => s.view({ on: true, rows, plan: null, today: "2026-11-19", now: at("2026-11-19T12:00") });
  await write([4, 5, 4, 4]);
  expect((await view()).care).toContain("your doctor");
  expect(reviewFacts(rate(runsOf(rows), await s.entries()), "2026-11-16").at(-1)).toContain("your doctor");
  await write([4, 5, 4, 2]);
  expect((await view()).care).toBeNull();
  expect((await view()).lines).toEqual(["You're starting runs this week at 3.0, down from 4.5 the week before."]);
  // Nothing answered: no weeks, no lines.
  await disk.write("coach/anxiety.json", "{}");
  expect(await view()).toMatchObject({ weeks: [], lines: [], amount: null, care: null });
});

const engine = async () => {
  const disk = new MemoryDisk();
  const store = new LocalStore(disk);
  const lib = new Library(disk);
  const coach = new Coach(lib);
  let api = new LocalApiBackend(disk, false);
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await api.request(path, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: (await r.json()) as any };
  };
  const run = async (hoursAgo: number) => {
    const start = Date.now() - hoursAgo * 3600_000;
    const samples = Array.from({ length: 181 }, (_, i) => ({ t: start + i * 10_000, lat: 60.17 + i * 0.00025, lon: 24.94, hr: 146, distance: (i * 5000) / 180 }));
    await importWorkout(store, FILES_FOLDER, `run-${hoursAgo}`, { start, end: start + 1800_000, sport: "running", samples });
    lib.invalidate();
    api = new LocalApiBackend(disk, false);
  };
  return { disk, lib, coach, call, run };
};

test("the routes: off until turned on; the note after a run points at the question; an answer comes back in words", async () => {
  const { call, run } = await engine();
  expect((await call("GET", "/api/anxiety")).body).toMatchObject({ on: false, ask: null, said: null, weeks: [] });
  await call("GET", "/api/after-run");
  await call("PUT", "/api/schedule", { anxiety: true });
  expect((await call("GET", "/api/anxiety")).body.ask.when).toBe("before");
  const b = (await call("PUT", "/api/anxiety", { when: "before", level: 4 })).body;
  expect(b.ask).toBeNull();
  expect(b.said).toMatchObject({ when: "before", level: 4 });
  await run(1);
  const [note] = (await call("GET", "/api/after-run")).body.notes;
  expect(note.ask).toBe(true);
  expect(note.text).toEndWith("How do you feel now? Tap to say.");
  // The lock screen shows it: never what it's about.
  expect(note.text).not.toMatch(/anxi/i);
  const ask = (await call("GET", "/api/anxiety")).body.ask;
  expect(ask.when).toBe("after");
  const a = (await call("PUT", "/api/anxiety", { when: "after", level: 2, run: ask.run })).body;
  expect(a.ask).toBeNull();
  expect(a.said).toMatchObject({ when: "after", level: 2, run: ask.run });
  // An answer after alone says nothing about what the run did.
  expect(a.weeks).toEqual([]);
  expect((await call("PUT", "/api/anxiety", { when: "after", level: 9, run: ask.run })).status).toBe(400);
  expect((await call("PUT", "/api/anxiety", { when: "after", level: 2, run: "nope" })).status).toBe(400);
});

test("the coach: reads it, keeps an answer, turns the questions on and off, never uses an old run", async () => {
  const { disk, lib, coach, run } = await engine();
  const tool = (n: string) => coach.tools.find((t) => t.name === n)!.run as (a: object) => Promise<any>;
  expect(await tool("log_anxiety")({})).toHaveProperty("error");
  expect((await tool("log_anxiety")({ ask_me: true })).on).toBe(true);
  expect((await tool("get_anxiety")({})).ask.when).toBe("before");
  await run(30);
  expect((await tool("log_anxiety")({ when: "after", level: 2 })).error).toContain("isn't in yet");
  await run(1);
  expect((await tool("log_anxiety")({ when: "after", level: 2 })).said).toMatchObject({ when: "after", level: 2 });
  expect((await tool("get_anxiety")({})).runs[0]).toMatchObject({ after: 2 });
  expect((await tool("log_anxiety")({ ask_me: false })).on).toBe(false);
  // Off: nothing of it reaches the weekly review or the phone's model.
  expect(await coach.anxietyFacts()).toEqual([]);
  await savePrefs(disk, { anxiety: true });
  expect(Array.isArray(await coach.anxietyFacts("2026-11-16"))).toBe(true);
  expect(dataTools(lib).find((t) => t.name === "log_anxiety")).toMatchObject({ readOnly: false, local: true });
});

test("phone and PC: every answer on both, and a side from before this keeps working", async () => {
  const [a, b] = [new MemoryDisk(), new MemoryDisk()];
  await a.write("coach/anxiety.json", JSON.stringify(before("2026-11-18T06:55", 4)));
  await b.write("coach/anxiety.json", JSON.stringify(after("r", "2026-11-18T07:00", "2026-11-18T08:00", 2)));
  const pc = { state: () => readState(b), putState: async (s: LinkState) => void (await writeState(b, merge(await readState(b), s))) } as Parameters<typeof syncWith>[1];
  expect(await syncWith(a, pc)).toBe(true);
  for (const d of [a, b]) expect(Object.keys((await readState(d)).anxiety!).length).toBe(2);
  // An older app sends no anxiety: ours stays, and nothing is written over it.
  const { anxiety: _gone, ...old } = await readState(b);
  expect(Object.keys(merge(await readState(a), old).anxiety!).length).toBe(2);
  expect(await writeState(a, old)).toBe(false);
  expect("anxiety" in (await readState(new MemoryDisk()))).toBe(false);
});
