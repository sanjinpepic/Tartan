/** The coach's conversation (#chat, opened from the Coach tab): a chat that reads your merged training data and can change your plan. */
import { routeMap } from "../lib/charts.ts";
import { shellChat } from "../lib/shell.ts";
import { syncSchedule } from "../lib/schedule.ts";
import { ago, el, icon, num, page } from "../lib/dom.ts";
import { renderMarkdown } from "../lib/md.ts";
import { reduced } from "../lib/motion.ts";
import { act, app, deviceMode, notify, readNdjson } from "../state.ts";
import { dragToClose } from "./detail.ts";
import { chips, sheetHead, smallSheet } from "./plan.ts";
import { reportIssue, starters } from "./plan-words.ts";
import { largeTitle } from "./today.ts";
import { coachBadge } from "../lib/badge.ts";
import { canDictate, dictate, type Dictation } from "../lib/speech.ts";
import type { ChatImage } from "../../src/coach.ts";
import type { RouteCard } from "../../src/coach/route-tools.ts";
import type { PlanView } from "../types.ts";

/** A photo for the coach: at most 1280 px on its long side as JPEG, and a 320 px preview. */
async function chatImage(f: File): Promise<ChatImage> {
  if (!f.type.startsWith("image/")) throw new Error("That isn't a photo.");
  const bmp = await createImageBitmap(f);
  const jpeg = (max: number, q: number) => {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", q);
  };
  const full = jpeg(1280, 0.85);
  const thumb = jpeg(320, 0.7);
  bmp.close();
  return { mime: "image/jpeg", data: full.slice(full.indexOf(",") + 1), thumb };
}

/** Speak instead of type (web/lib/speech.ts): the words go into the message box as you say them. */
function voiceFor(box: HTMLTextAreaElement): HTMLElement {
  const mic = el("button", { type: "button", class: "icon-btn composer-tool mic-btn", "aria-label": "Speak your message", "aria-pressed": "false", hidden: true }, icon("mic"));
  let live: Dictation | null = null;
  mic.onclick = () => {
    if (live) return live.stop();
    const before = box.value.trim();
    const join = (w: string) => (before && w ? `${before} ${w}` : before || w);
    box.blur();
    mic.classList.add("listening");
    mic.setAttribute("aria-pressed", "true");
    const hint = box.placeholder;
    box.placeholder = "Listening…";
    live = dictate(
      (w) => {
        box.value = join(w);
        box.dispatchEvent(new Event("input"));
      },
      (level) => mic.style.setProperty("--level", level.toFixed(2)),
    );
    void live.done
      .then((w) => {
        box.value = join(w);
        box.dispatchEvent(new Event("input"));
        if (!w && !before) notify("Didn't catch that. Try again a little closer, or type it.");
      })
      .catch((e: Error) => notify(e.message, "error"))
      .finally(() => {
        live = null;
        mic.classList.remove("listening");
        mic.style.removeProperty("--level");
        mic.setAttribute("aria-pressed", "false");
        box.placeholder = hint;
      });
  };
  void canDictate().then((ok) => (mic.hidden = !ok));
  return mic;
}

type ProviderId = "anthropic" | "google" | "modelhub";
interface ProviderInfo {
  id: ProviderId;
  label: string;
  keyName: string;
  keyHelp: string;
  keySource: string | null;
  model: string;
  models: ReadonlyArray<{ id: string; label: string; note?: string }>;
}
export interface CoachStatus {
  ready: boolean;
  keySource: string | null;
  provider?: ProviderId;
  model: string;
  models: ReadonlyArray<{ id: string; label: string; note?: string }>;
  providers?: ProviderInfo[];
  /** Photos and speaking in the chat, each on unless turned off in Coach settings. */
  photos?: boolean;
  voice?: boolean;
  /** Who writes plans and weekly reviews: the choice, who that is now, and its model by name. */
  planner?: { choice: Planner; uses: ProviderId | "rules"; model?: string };
}
type Planner = "auto" | "google" | "anthropic" | "rules";
const WHO: Record<ProviderId | "rules", string> = { google: "Gemini", anthropic: "Claude", modelhub: "Model Hub", rules: "Tartan's rules" };

const NO_ANSWER = "No answer from the coach. Try again in a moment.";

/** A route the coach made or found: its line, how long, how much climb; it opens the route. */
function routeCard(c: RouteCard): HTMLElement {
  const map = el("span", { class: "chat-route-map", "aria-hidden": "true" });
  if (c.preview?.length) routeMap(map, c.preview.map(([lng, lat]) => [lat, lng]), `Map of ${c.name}`);
  if (c.on_watch) map.append(el("span", { class: "status-pill" }, icon("watch", "ic xs"), "On your watch"));
  return el(
    "a",
    { class: "chat-route", href: `#route/${encodeURIComponent(c.id)}` },
    c.preview?.length ? map : null,
    el(
      "span",
      { class: "chat-route-main" },
      el("b", {}, c.name),
      el("span", { class: "sub" }, [`${num(c.km, 1)} km`, c.ascent_m === undefined ? "" : `${num(c.ascent_m)} m climb`, c.loop ? "loop" : ""].filter(Boolean).join(" · ")),
      c.scenery ? el("span", { class: "sub" }, c.scenery.replace(/^./, (x) => x.toUpperCase())) : null,
    ),
    icon("chevron", "ic sm chev"),
  );
}

const REASONS = ["Wrong or unsafe advice", "Made-up numbers", "Offensive or harmful", "Something else"];

/**
 * Report a coach's reply: why (a few common reasons), a note, and whether to send it to Tartan's
 * developer as a GitHub issue you see before it's sent. Kept with the chat either way.
 */
function openReport(id: string, index: number, reported: (reason: string) => void): void {
  const { dialog, body, close } = smallSheet("Report this reply");
  const why = chips("Why", REASONS.map((x): [string, string] => [x, x]), REASONS[0]!);
  why.group.classList.add("report-why");
  const note = el("textarea", { class: "plain", rows: 2, maxLength: 1000 });
  const send = el("input", { type: "checkbox", checked: true });
  const go = el("button", { type: "button", class: "btn filled" }, "Report");
  go.onclick = () =>
    void act(go, "Reporting", async () => {
      const reason = why.value();
      const res = await app.api.request("/api/coach/report", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversation: id, index, reason, note: note.value }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const r = (await res.json()) as { question: string; reply: string; by?: string };
      close();
      reported(reason);
      if (send.checked) window.open(reportIssue(reason, note.value, r), "_blank", "noopener");
    });
  body.append(
    el("div", { class: "grabber", "aria-hidden": "true" }),
    sheetHead("Report this reply", null, close),
    why.group,
    el("label", { class: "field" }, el("span", {}, "What was wrong? (optional)"), note),
    el("label", { class: "check" }, send, el("span", {}, "Also send it to Tartan's developer: opens a GitHub issue you can check first.")),
    el("div", { class: "row" }, go, el("button", { type: "button", class: "btn text", onclick: close }, "Cancel")),
  );
  document.body.append(dialog);
  dragToClose(dialog);
  dialog.showModal();
}

/** The open conversation; undefined: your latest one, null: a new one. */
let conversation: string | null | undefined;
/** Set by openChat for the next render: text to start the message with, and whether to focus the box. */
let pending: { prefill?: string; focus?: boolean } = {};

/** Open the conversation (default: your latest), optionally starting a message ("About Wed 14 Oct, 6 × 800 m: "). */
export function openChat(o: { conversation?: string | null; prefill?: string; focus?: boolean } = {}): void {
  // Tartan 2: the native chat takes the conversation and the words.
  if (shellChat({ conversation: o.conversation, prefill: o.prefill })) {
    location.hash = "#chat";
    return;
  }
  if (o.conversation !== undefined) conversation = o.conversation;
  pending = { prefill: o.prefill, focus: o.focus };
  if (location.hash === "#chat") window.dispatchEvent(new HashChangeEvent("hashchange"));
  else location.hash = "#chat";
}

export async function renderChat(root: HTMLElement): Promise<void> {
  const status = await app.api.json<CoachStatus>("/api/coach/status");
  // Labelled, not icons alone: what they do is not obvious from a clock and a plus.
  const historyBtn = el("button", { type: "button", class: "btn tonal small", "aria-label": "Conversations" }, icon("history", "ic sm"), "Chats");
  const newBtn = el("button", { type: "button", class: "btn tonal small", "aria-label": "New conversation" }, icon("plus", "ic sm"), "New");
  const back = el("a", { class: "back-link", href: "#coach" }, el("span", { class: "flip" }, icon("chevron", "ic sm")), "Plan");
  root.replaceChildren(back, largeTitle("Ask your coach", "Reads your workouts, sleep and plan", ...(status.ready ? [el("div", { class: "row" }, historyBtn, newBtn)] : [])));
  if (!status.ready) {
    root.append(
      el(
        "section",
        { class: "card" },
        el("h2", {}, "Your plan works without AI"),
        el("p", { class: "sub" }, `Tartan's own rules write your plan from your targets and recent weeks, and you change it on the Coach tab. To ask the coach questions, add a free Gemini key (two minutes, no card)${status.providers?.some((p) => p.id === "modelhub") ? ", or a model on this phone" : ""}.`),
        el("div", { class: "row" }, el("a", { class: "btn filled", href: "#settings/coach" }, icon("coach", "ic sm"), "Set up the coach")),
      ),
    );
    return;
  }
  const opening = pending;
  pending = {};
  if (conversation === undefined) conversation = (await app.api.json<Array<{ id: string }>>("/api/coach/conversations"))[0]?.id ?? null;

  const thread = el("div", { class: "thread", "aria-live": "polite" });
  const input = el("textarea", { class: "composer-input", rows: 1, placeholder: "Ask your coach", "aria-label": "Message the coach" });
  const send = el("button", { type: "submit", class: "send", "aria-label": "Send" }, icon("send"));
  // A photo with the message (a shoe, a meal, a watch screen, a sore spot): resized on the phone first.
  let photo: ChatImage | null = null;
  const attached = el("div", { class: "composer-photo", hidden: true });
  const picker = el("input", { type: "file", accept: "image/*", class: "sr", "aria-hidden": "true", tabIndex: -1 });
  const photoBtn = el("button", { type: "button", class: "icon-btn composer-tool", "aria-label": "Add a photo" }, icon("camera"));
  photoBtn.onclick = () => picker.click();
  const showPhoto = () => {
    attached.hidden = !photo;
    if (!photo) return attached.replaceChildren();
    const remove = el("button", { type: "button", class: "icon-btn", "aria-label": "Remove the photo" }, icon("close", "ic sm"));
    remove.onclick = () => {
      photo = null;
      showPhoto();
    };
    attached.replaceChildren(el("img", { src: photo.thumb!, alt: "Photo to send" }), remove);
  };
  picker.onchange = () =>
    void act(photoBtn, "Adding the photo", async () => {
      const f = picker.files?.[0];
      picker.value = "";
      if (!f) return;
      photo = await chatImage(f);
      showPhoto();
      input.focus();
    });
  const mic = voiceFor(input);
  const tools = el("div", { class: "composer-tools" }, ...(status.photos !== false ? [photoBtn, picker] : []), ...(status.voice !== false ? [mic] : []));
  const composer = el("form", { class: "composer" }, attached, tools, input, send);
  const drawer = el("aside", { class: "history", "aria-label": "Conversations" });
  drawer.hidden = true;
  const syncDrawer = () => root.querySelector(".coach")?.classList.toggle("history-open", !drawer.hidden);
  root.append(el("div", { class: "coach" }, drawer, el("div", { class: "coach-main" }, thread, composer)));

  const empty = () => {
    const first = el("div", { class: "suggestions" });
    void app.api
      .json<PlanView>("/api/plan")
      .catch(() => null)
      .then((v) => first.append(...starters(v).map((s) => el("button", { type: "button", class: "chip action", onclick: () => ask(s) }, s))));
    thread.replaceChildren(
      el(
        "div",
        { class: "coach-empty" },
        el("span", { class: "coach-mark" }, icon("coach", "ic lg")),
        el("h2", {}, "What would you like to know?"),
        el("p", {}, "The coach reads your workouts, load, zones and takeaways before it answers, and shows you what it checked."),
        first,
        el("p", { class: "footnote" }, "Training guidance, not medical advice. AI can be wrong: for pain, illness or anything that worries you, see a doctor."),
      ),
    );
  };

  /** Under an answer: who wrote it, Copy message and Report reply (or what it was reported for). */
  const foot = (b: HTMLElement, text: string, by?: string, reported?: string) => {
    const copy = el("button", { type: "button", class: "text-btn" }, "Copy message");
    copy.onclick = () =>
      void navigator.clipboard.writeText(text).then(
        () => notify("Copied"),
        () => notify("Couldn't copy it. Select the text instead.", "error"),
      );
    const said = (reason: string) => el("span", { class: "msg-reported" }, `Reported: ${reason}`);
    const report = el("button", { type: "button", class: "text-btn" }, "Report reply");
    // Its place in the conversation, as the engine keeps it: one message each, in order, without what never reached it.
    report.onclick = () => conversation && openReport(conversation, [...thread.querySelectorAll(":scope > .msg:not(.unsent)")].indexOf(b), (reason) => report.replaceWith(said(reason)));
    b.append(el("div", { class: "msg-foot" }, by ? el("span", { class: "msg-by" }, by) : null, copy, reported ? said(reported) : report));
  };

  /** An answer that didn't come: why, and Ask again (the question right above it, its photo too while it's here). */
  const failed = (b: HTMLElement, error: string, sent: ChatImage | null = null) => {
    const again = el("button", { type: "button", class: "btn tonal small" }, icon("sync", "ic sm"), "Ask again");
    again.onclick = () => {
      let q = b.previousElementSibling;
      while (q && !q.classList.contains("user")) q = q.previousElementSibling;
      photo = sent;
      void ask(q?.querySelector(".msg-text")?.textContent ?? "");
    };
    b.append(el("p", { class: "msg-error", role: "alert" }, icon("warn", "ic sm"), el("span", {}, error)), el("div", { class: "row" }, again));
  };

  const bubble = (role: "user" | "assistant", text: string, tools: string[] = [], image?: string) => {
    const b = el("div", { class: `msg ${role}` });
    if (image) b.append(el("img", { class: "msg-photo", src: image, alt: "Photo sent to the coach" }));
    if (tools.length) b.append(el("div", { class: "tool-trail" }, ...tools.map((t) => el("span", { class: "chip quiet" }, icon("check", "ic xs"), t))));
    const textNode = el("div", { class: "msg-text" });
    if (role === "assistant") textNode.append(renderMarkdown(text));
    else textNode.textContent = text;
    b.append(textNode);
    return b;
  };

  const load = async (id: string | null) => {
    conversation = id;
    if (!id) return empty();
    const c = await app.api.json<{ display: Array<{ role: "user" | "assistant"; text: string; tools?: string[]; image?: string; by?: string; reported?: string; failed?: boolean; error?: string; routes?: RouteCard[] }> }>(`/api/coach/conversations/${id}`);
    // A turn that failed shows its error with Ask again (the question stays above it); routes shown open them.
    thread.replaceChildren(
      ...c.display.map((m) => {
        const b = bubble(m.role, m.text, m.tools, m.image);
        if (m.role === "user") return b;
        if (m.failed) failed(b, m.error ?? "This answer didn't come through.");
        b.append(...(m.routes ?? []).map(routeCard));
        if (m.text) foot(b, m.text, m.by, m.reported);
        return b;
      }),
    );
    thread.lastElementChild?.scrollIntoView({ block: "end" });
  };

  const ask = async (text: string) => {
    if (photo && !text.trim()) text = "What do you make of this?";
    if (!text.trim() || send.disabled) return;
    const sending = photo;
    photo = null;
    showPhoto();
    thread.querySelector(".coach-empty")?.remove();
    const question = bubble("user", text, [], sending?.thumb);
    thread.append(question);
    const reply = el("div", { class: "msg assistant streaming" });
    const trail = el("div", { class: "tool-trail" });
    const body = el("div", { class: "msg-text" });
    // What it's doing, for how long once it takes a while, and that leaving is fine. The seconds aren't read out.
    const [doing, seconds] = [el("span", {}, "Thinking…"), el("span", { "aria-hidden": "true" })];
    const slow = el("p", { class: "footnote", hidden: true }, "Bigger questions can take a minute or two. You can leave the chat: the answer is kept and shows here when it's done.");
    const working = el("div", { class: "msg-working" }, el("p", { class: "sub" }, el("span", { class: "typing", "aria-hidden": "true" }, el("i"), el("i"), el("i")), el("span", {}, doing, seconds)), slow);
    const began = Date.now();
    const clock = setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      if (s >= 10) seconds.textContent = ` ${s}s`;
      slow.hidden = s < 30;
    }, 1000);
    reply.append(trail, body, working);
    thread.append(reply);
    reply.scrollIntoView({ block: "end", behavior: reduced() ? "auto" : "smooth" });
    input.value = "";
    input.style.height = "";
    let textSoFar = "";
    let frame = 0;
    let planned = false;
    let proposed = 0;
    let by = "";
    let error = "";
    let reached = false;
    const routes: RouteCard[] = [];
    const settle = () =>
      trail.querySelectorAll(".chip.live").forEach((c) => {
        c.classList.remove("live");
        c.querySelector(".spinner")?.replaceWith(icon("check", "ic xs"));
      });
    const say = (words: string) => doing.textContent !== words && (doing.textContent = words);
    await act(send, "Coach", async () => {
      try {
        const res = await app.api.request("/api/coach/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversation, message: text, ...(sending ? { images: [sending] } : {}) }) });
        await readNdjson(res, (m) => {
          if (m.type === "conversation") {
            conversation = String(m.id);
            reached = true;
          } else if (m.type === "by") by = String(m.label);
          else if (m.type === "route") routes.push(m as unknown as RouteCard);
          else if (m.type === "tool") {
            settle();
            say("Looking it up…");
            trail.append(el("span", { class: "chip quiet live" }, el("span", { class: "spinner", "aria-hidden": "true" }), String(m.label)));
          } else if (m.type === "text") {
            settle();
            say("Writing…");
            textSoFar += String(m.delta);
            // Re-render markdown at most once per frame while streaming.
            if (!frame) {
              frame = requestAnimationFrame(() => {
                frame = 0;
                body.replaceChildren(renderMarkdown(textSoFar));
              });
            }
          } else if (m.type === "plan") {
            if (m.proposed) proposed = Number(m.proposed);
            else planned = true;
          } else if (m.type === "error") error = String(m.message);
        });
      } catch {
        error ||= NO_ANSWER;
      }
    });
    clearInterval(clock);
    cancelAnimationFrame(frame);
    // The plan or the training times may have changed: reminders and calendar follow.
    void syncSchedule();
    working.remove();
    settle();
    if (!reached) for (const b of [question, reply]) b.classList.add("unsent");
    reply.classList.remove("streaming");
    if (textSoFar) body.replaceChildren(renderMarkdown(textSoFar));
    // An answer that didn't come stays, with why and a way to ask again.
    if (error || (!textSoFar && !planned && !proposed && !routes.length)) failed(reply, error || "This answer didn't come through.", sending);
    reply.append(...routes.map(routeCard));
    if (planned) reply.append(el("a", { class: "chip action plan-link", href: "#coach" }, icon("plan", "ic sm"), "Plan updated · see the plan"));
    // A change to an existing plan waits for you on the Coach tab.
    if (proposed) {
      reply.append(el("a", { class: "chip action plan-link", href: "#coach" }, icon("plan", "ic sm"), proposed > 1 ? `${proposed} changes to the plan · review them` : "1 change to the plan · review it"));
      coachBadge(true);
    }
    if (textSoFar) foot(reply, textSoFar, by);
  };

  composer.onsubmit = (e) => {
    e.preventDefault();
    void ask(input.value);
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void ask(input.value);
    }
  };
  // Tapping the box brings up the keyboard: keep the end of the chat in view above it, not
  // wherever the page happened to be (the keyboard takes its height out of the screen).
  const toEnd = () => page().scrollTo({ top: page().scrollHeight, behavior: "instant" });
  input.addEventListener("focus", () => {
    requestAnimationFrame(toEnd);
    setTimeout(toEnd, 350);
  });
  const onKeyboard = () => {
    if (!input.isConnected) return window.removeEventListener("keyboard", onKeyboard);
    if (document.activeElement === input) toEnd();
  };
  window.addEventListener("keyboard", onKeyboard);
  input.oninput = () => {
    input.style.height = "";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  };
  newBtn.onclick = () => void load(null);
  historyBtn.onclick = async () => {
    drawer.hidden = !drawer.hidden;
    syncDrawer();
    if (drawer.hidden) return;
    const list = await app.api.json<Array<{ id: string; title: string; updated: string }>>("/api/coach/conversations");
    drawer.replaceChildren(
      el("h2", { class: "section-title" }, "Conversations"),
      list.length
        ? el("ul", { class: "rows" }, ...list.map((c) => el("li", {}, el("button", { type: "button", class: `row${c.id === conversation ? " current" : ""}`, onclick: () => { drawer.hidden = true; syncDrawer(); void load(c.id); } }, el("span", { class: "row-main" }, el("b", { class: "row-title" }, c.title), el("span", { class: "row-sub" }, ago(new Date(c.updated))))))))
        : el("p", { class: "empty" }, "No conversations yet."),
    );
  };
  await load(conversation);
  if (opening.prefill) {
    input.value = opening.prefill;
    input.dispatchEvent(new Event("input"));
  }
  if (opening.focus || opening.prefill) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
}

/** One on/off line, saved the moment it is switched. */
export function switchRow(title: string, sub: string, on: boolean, save: (on: boolean) => Promise<void>): HTMLElement {
  const sw = el("button", { type: "button", role: "switch", class: "switch", "aria-checked": String(on), "aria-label": title }, el("i"));
  sw.onclick = () =>
    void act(sw, title, async () => {
      const next = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", String(next));
      try {
        await save(next);
      } catch (e) {
        sw.setAttribute("aria-checked", String(!next));
        throw e;
      }
    });
  return el("div", { class: "switch-row coach-flag" }, el("div", {}, el("b", {}, title), el("p", { class: "sub" }, sub)), sw);
}
const saveFlag = async (flags: { photos?: boolean; voice?: boolean }, said: string) => {
  await app.api.request("/api/coach/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(flags) });
  notify(said);
};

/** Who writes plans and runs the weekly reviews, saved as it's picked, and what that means now. */
function plannerField(status: CoachStatus): HTMLElement {
  let now = status.planner!;
  const pick = el("select", { id: "coach-planner" });
  const line = el("p", { class: "footnote", "aria-live": "polite" });
  const show = () => {
    const by = now.model ?? WHO[now.uses];
    const options: Array<[Planner, string]> = [["auto", `Automatic (now: ${by})`], ["google", "Gemini, with your key"], ["anthropic", "Claude, with your key"], ["rules", "Tartan's rules"]];
    pick.replaceChildren(...options.map(([v, label]) => el("option", { value: v, selected: v === now.choice }, label)));
    line.textContent =
      now.choice === "rules" ? "Tartan's rules write the plan from your targets and recent weeks, and the coach explains it."
      : now.uses === "rules" ? `No ${now.choice === "auto" ? "cloud" : WHO[now.choice]} key yet, so Tartan's rules write the plan and the coach explains it. Add a Gemini key (its free tier is plenty for a few plans a week) to have it written for you.`
      : status.provider === "modelhub" ? `${by} writes your plan and reviews each week.`
      : `${by} writes your plan, changes it when you ask, and reviews each week. Everyday questions stay with the coach.`;
  };
  pick.onchange = async () => {
    try {
      const res = await app.api.request("/api/coach/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ planner: pick.value }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      now = ((await res.json()) as CoachStatus).planner ?? now;
    } catch (e) {
      notify(`Couldn't save: ${(e as Error).message}`, "error");
    }
    show();
  };
  show();
  return el("div", { class: "coach-planner" }, el("div", { class: "field" }, el("label", { for: "coach-planner" }, "Plans and weekly reviews"), pick), line);
}

export function setupCard(status: CoachStatus, done: () => void): HTMLElement {
  const providers: ProviderInfo[] = status.providers ?? [{ id: "anthropic", label: "Anthropic (Claude)", keyName: "Anthropic API key", keyHelp: "console.anthropic.com → API keys", keySource: status.keySource, model: status.model, models: status.models }];
  let current = providers.find((p) => p.id === status.provider) ?? providers[0]!;
  // Models a key listed (Load models), per provider, for this visit.
  const loaded = new Map<ProviderId, ReadonlyArray<{ id: string; label: string; note?: string }>>();

  const provider = el("select", { "aria-label": "Provider" }, ...providers.map((p) => el("option", { value: p.id, selected: p.id === current.id }, p.label)));
  const model = el("select", { id: "coach-model" });
  const key = el("input", { type: "password", autocomplete: "off" });
  const keyLabel = el("span", {});
  const help = el("p", { class: "footnote" });
  const load = el("button", { type: "button", class: "btn text small" }, icon("sync", "ic sm"), "Load models");
  const save = el("button", { type: "submit", class: "btn filled" }, "Save");
  const keySaid = el("p", { "aria-live": "polite", hidden: true });
  const keyField = el("label", { class: "field" }, keyLabel, key);

  const fillModels = (selected: string) => {
    const list = [...(loaded.get(current.id) ?? current.models)];
    if (!list.some((m) => m.id === selected)) list.unshift({ id: selected, label: selected });
    model.replaceChildren(...list.map((m) => el("option", { value: m.id, selected: m.id === selected, "data-sub": m.note ?? (m.label === m.id ? undefined : m.id) }, m.label)));
  };
  const show = () => {
    const onPhone = current.id === "modelhub";
    keySaid.hidden = true;
    keyField.hidden = help.hidden = load.hidden = onPhone;
    if (onPhone) {
      fillModels(current.model);
      return;
    }
    keyLabel.textContent = current.keySource ? `${current.keyName} (current: ${current.keySource})` : current.keyName;
    key.placeholder = current.id === "google" ? "AIza… or AQ.…" : "sk-ant-…";
    key.setAttribute("aria-label", current.keyName);
    key.value = "";
    // Gemini's free tier: no card needed, within daily limits; Google may use free-tier requests to improve its products.
    const cost =
      current.id === "google"
        ? "Google's free tier needs no card. It has daily request limits (each question takes a few), and on the free tier Google may use what you send to improve its products. With billing turned on, questions are billed to your account."
        : "Each question is billed to your account.";
    help.textContent = `Get a key at ${current.keyHelp}. It is stored only ${deviceMode ? "in this app on your phone and goes nowhere but the provider" : "on this PC, readable by your account alone"}. ${cost}`;
    fillModels(current.model);
  };
  provider.onchange = () => {
    current = providers.find((p) => p.id === provider.value) ?? current;
    show();
  };
  const body = () =>
    JSON.stringify(
      current.id === "modelhub"
        ? { provider: current.id }
        : current.id === "google"
        ? { provider: "google", googleModel: model.value, ...(key.value ? { googleKey: key.value } : {}) }
        : { provider: "anthropic", model: model.value, ...(key.value ? { apiKey: key.value } : {}) },
    );
  /** A typed key, checked with its provider before it's saved: a wrong one never replaces one that works. What it says, or null when it doesn't work (said under the field). */
  const checked = async (): Promise<string | null> => {
    const say = (cls: string, ...what: Array<Node | string>) => {
      keySaid.className = cls;
      keySaid.replaceChildren(...what);
      keySaid.hidden = false;
    };
    say("footnote", "Checking the key…");
    const r = await app.api
      .request("/api/coach/check-key", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: current.id, key: key.value.trim() }) })
      .then((res) => res.json() as Promise<{ ok: boolean; models?: number; error?: string }>)
      .catch(() => null);
    if (!r?.ok) {
      say("field-error", icon("warn", "ic sm"), r?.error ?? `Couldn't check the key: is ${deviceMode ? "the phone" : "this PC"} online?`);
      // Save is further down: bring the field and what's wrong with it back into view.
      key.focus({ preventScroll: true });
      keySaid.scrollIntoView({ block: "center" });
      return null;
    }
    keySaid.hidden = true;
    return `The key works: ${WHO[current.id]} is ready (${r.models} models it can use).`;
  };
  load.onclick = () =>
    act(load, "Loading models", async () => {
      if (key.value && !(await checked())) return;
      // A key just typed is saved first: the list comes from what that key can use.
      if (key.value) await app.api.request("/api/coach/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: body() });
      const res = await app.api.request(`/api/coach/models?provider=${current.id}`);
      const list = (await res.json()) as Array<{ id: string; label: string }> | { error: string };
      if (!Array.isArray(list)) throw new Error(list.error);
      if (!list.length) throw new Error("This key lists no chat models.");
      loaded.set(current.id, list);
      fillModels(model.value);
      notify(`${list.length} ${current.id === "google" ? "Gemini" : "Claude"} models available to your key.`);
    });

  const form = el(
    "form",
    { class: "card setup coach-setup" },
    el("h2", {}, icon("coach", "ic"), status.ready ? "Coach settings" : "Set up your coach"),
    el("p", { class: "sub" }, providers.some((p) => p.id === "modelhub") ? "The coach reads your workouts, sleep and plan: on your own AI key (Claude from Anthropic or Gemini from Google), or on this phone, free and offline (Model Hub)." : "The coach reads your workouts, sleep and plan, on your own AI key: Claude from Anthropic or Gemini from Google."),
    el(
      "div",
      { class: "grid-fields" },
      el("label", { class: "field" }, el("span", {}, "Provider"), provider),
      // Not a <label> around it all: the Load models button must not be the label's target.
      el("div", { class: "field" }, el("span", { class: "label-row" }, el("label", { for: "coach-model" }, "Model"), load), model),
    ),
    keyField,
    keySaid,
    help,
    status.ready && status.planner ? plannerField(status) : null,
    // Photos and speaking in the chat: yours to turn off.
    switchRow("Photos in the chat", "Send a photo with a question (a shoe, a meal, a watch screen, a sore spot). It goes to the coach's model; on the phone's models, to the phone only.", status.photos !== false, (on) => saveFlag({ photos: on }, on ? "Photos are on in the chat." : "Photos are off in the chat.")),
    switchRow("Speak to the coach", "A mic in the message box: say it instead of typing it. On the phone, its own speech recognizer.", status.voice !== false, (on) => saveFlag({ voice: on }, on ? "Speaking is on in the chat." : "Speaking is off in the chat.")),
    el("div", { class: "row" }, save),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    void act(save, "Saving coach settings", async () => {
      const works = key.value && current.id !== "modelhub" ? await checked() : "";
      if (works === null) return;
      await app.api.request("/api/coach/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: body() });
      key.value = "";
      notify(works || `Coach settings saved: ${model.selectedOptions[0]?.textContent ?? model.value}.`);
      done();
    });
  };
  show();
  return form;
}
