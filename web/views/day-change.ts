/**
 * Changing today's session (src/day-swap.ts), in the phones' words (TodayCards.kt): what Today
 * suggests when it has a reason, the change you took with its Undo, and "Different plan today?"
 * on a normal day. All of it comes with GET /api/readiness.
 */
import type { Choice } from "../../src/day-swap.ts";
import { el, icon } from "../lib/dom.ts";
import { thud } from "../lib/haptics.ts";
import { syncSchedule } from "../lib/schedule.ts";
import { act, app, notify } from "../state.ts";
import type { PlanSession, ReadinessView } from "../types.ts";
import { dragToClose } from "./detail.ts";
import { sheetHead, smallSheet } from "./plan.ts";
import { changeBody, choiceLabel, fullDay, takenLine } from "./plan-words.ts";

/** What a change left: the morning's answer again. The caller reads the plan and draws. */
export type Changed = (r: ReadinessView) => Promise<void> | void;

const change = (button: HTMLButtonElement, body: object, changed: Changed) =>
  act(button, "Changing today's session", async () => {
    const res = await app.api.request("/api/plan/swap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const r = (await res.json()) as ReadinessView & { error?: string };
    if (!res.ok || r.error) throw new Error(r.error ?? `HTTP ${res.status}`);
    thud();
    void syncSchedule();
    await changed(r);
  });

/** The change you took today, with Undo (also on the rest day a moved session leaves behind). Null when there is none. */
export function takenChange(r: ReadinessView | null, changed: Changed): HTMLElement | null {
  const w = r?.day_swap;
  if (w?.state !== "taken" || !w.choices[0]) return null;
  const undo = el("button", { type: "button", class: "text-btn" }, "Undo");
  undo.onclick = () => void change(undo, { date: w.date, kind: w.kind, undo: true }, changed);
  return el("p", { class: "day-taken" }, el("span", {}, takenLine(w.title, w.choices[0])), undo);
}

/** Under a session of today's: the suggestion with its choices, or the way to them on a normal day. Null: nothing to change. */
export function dayChange(r: ReadinessView | null, s: Pick<PlanSession, "kind" | "status">, changed: Changed): HTMLElement | null {
  if (!r || s.status === "done") return null;
  const w = r.day_swap;
  if (w?.state === "offer" && w.date === r.date && w.kind === s.kind) {
    const why = w.why ? w.why.replace(/^./, (c) => c.toLowerCase()) : "the weather";
    return el(
      "div",
      { class: "day-offer" },
      el("p", {}, w.why ? el("b", {}, `${w.why}. `) : null, w.reason ?? ""),
      el(
        "div",
        { class: "row" },
        ...w.choices.map((c, i) => {
          const b = el("button", { type: "button", class: `btn ${i ? "text" : "filled"} small` }, choiceLabel(c));
          b.onclick = () => void change(b, changeBody(w, c, why), changed);
          return b;
        }),
      ),
    );
  }
  const d = r.day_choices;
  if (w || !d || d.date !== r.date || d.kind !== s.kind) return null;
  return el("button", { type: "button", class: "text-btn day-ask", onclick: () => openChoices(d, changed) }, "Different plan today?");
}

/** Different plan today?: no guilt, a few ways to go in your order. A nudge shows its words here; a change closes the sheet. */
function openChoices(d: NonNullable<ReadinessView["day_choices"]>, changed: Changed): void {
  const { dialog, body, close } = smallSheet("Different plan today?");
  const row = (c: Choice) => {
    const [ic, title, sub] =
      c.to === "nudge" ? ["spark", "Give me a nudge", "A few words from your own data."]
      : c.to === "swim" ? ["swim", "Swim instead", `About ${c.minutes ?? 0} min easy, the same aerobic work.`]
      : c.to === "ride" ? ["ride", "Ride instead", `About ${c.minutes ?? 0} min easy, the same aerobic work.`]
      : c.to === "treadmill" ? ["run", "Treadmill instead", "The same session, out of the weather."]
      : c.to === "short" ? ["run", "A shorter version", `${c.minutes ?? 20} min easy. You can stop after 10.`]
      : ["plan", "Move it", `To ${fullDay(c.day)}, the next free day.`];
    const words = el("span", { class: "row-sub", "aria-live": c.to === "nudge" ? "polite" : undefined }, sub);
    const b = el("button", { type: "button", class: "row" }, el("span", { class: "row-ic" }, icon(ic!)), el("span", { class: "row-main" }, el("b", { class: "row-title" }, title!), words));
    b.onclick =
      c.to === "nudge"
        ? async () => {
            if (b.disabled) return;
            b.disabled = true;
            words.textContent = "…";
            try {
              const res = await app.api.request("/api/today/nudge", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
              const n = (await res.json()) as { text?: string; error?: string };
              if (!n.text) throw new Error(n.error ?? `HTTP ${res.status}`);
              words.textContent = n.text;
              words.classList.add("said");
            } catch (e) {
              words.textContent = sub!;
              notify(`Couldn't get it: ${(e as Error).message}`, "error");
            }
            b.disabled = false;
          }
        : () =>
            void change(b, changeBody(d, c, "not feeling it"), async (r) => {
              close();
              await changed(r);
            });
    return el("li", {}, b);
  };
  body.append(
    el("div", { class: "grabber", "aria-hidden": "true" }),
    sheetHead("Different plan today?", d.stance.line ?? "No guilt either way. A few ways to go:", close),
    d.reason ? el("p", { class: "sub" }, d.reason) : "",
    el("ul", { class: "rows inset day-choices" }, ...d.choices.map(row)),
  );
  document.body.append(dialog);
  dragToClose(dialog);
  dialog.showModal();
}
