/** What's told to the home screen (src/home.ts): filed with the time it was said, once, and taken back. */
import { expect, test } from "bun:test";
import { Anxiety, weekly } from "../src/anxiety.ts";
import { MemoryDisk } from "../src/disk.ts";
import { file } from "../src/home.ts";
import { Library } from "../src/library.ts";

const lib = () => { return new Library(new MemoryDisk()); };
const HOUR = 3600_000;

test("how you feel, about no run: kept beside the others, counted as neither before nor after", async () => {
  const l = lib();
  const at = Date.now() - 2 * HOUR;
  expect(await file(l, { id: "aaaa1111", kind: "anxiety", when: "now", level: 4, at })).toBe("kept");
  const e = await new Anxiety(l.disk).entries();
  expect(Object.values(e)).toEqual([{ when: "now", at: new Date(at).toISOString(), level: 4 }]);
  const w = weekly([], new Date(at).toLocaleDateString("sv"), 4, e).at(-1)!;
  expect([w.other, w.other_n, w.arriving, w.rated]).toEqual([4, 1, null, 0]);
  // filed twice is one; taken back, it's gone
  await file(l, { id: "aaaa1111", kind: "anxiety", when: "now", level: 4, at });
  expect(Object.keys(await new Anxiety(l.disk).entries())).toHaveLength(1);
  expect(await file(l, { id: "undo1111", kind: "undo", of: "aaaa1111", of_at: at, at: Date.now() })).toBe("gone");
  expect(await new Anxiety(l.disk).entries()).toEqual({});
});

test("a run said in words: its time is when it started; once, and undone", async () => {
  const l = lib();
  const at = new Date(); at.setHours(12, 0, 0, 0); if (at.getTime() > Date.now()) at.setDate(at.getDate() - 1);
  const t = { id: "bbbb2222", kind: "workout" as const, sport: "Run", km: 5, min: 28, at: at.getTime() };
  expect(await file(l, t)).toBe("kept");
  expect(await file(l, t)).toBe("already");
  const all = await l.logged.all();
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ id: "bbbb2222", sport: "Run", minutes: 28, distance_m: 5000, time: "11:32" });
  expect(await file(l, { id: "undo2222", kind: "undo", of: "bbbb2222", of_at: at.getTime(), at: Date.now() })).toBe("gone");
  expect(await l.logged.all()).toHaveLength(0);
});

test("nonsense is refused, never guessed", async () => {
  const l = lib();
  const now = Date.now();
  for (const t of [
    { id: "x", kind: "anxiety", when: "now", level: 3, at: now }, { id: "cccc3333", kind: "anxiety", when: "now", at: now }, { id: "cccc3333", kind: "anxiety", when: "now", level: 9, at: now },
    { id: "cccc3333", kind: "anxiety", when: "now", level: 3, at: now + 24 * HOUR }, { id: "cccc3333", kind: "workout", sport: "Chess", km: 5, at: now }, { id: "cccc3333", kind: "workout", sport: "Run", at: now },
  ]) await expect(file(l, t as never)).rejects.toThrow();
});
