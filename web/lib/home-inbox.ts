/**
 * What you told your home screen while Tartan was closed (android HomeInbox), filed now: at start,
 * when you come back, with every sync, and at once when Tartan is running. What can't be filed is
 * said in the log and let go, so one bad line never blocks the rest; when the engine itself fails,
 * it stays for next time.
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { Told } from "../../src/home.ts";
import { app, hooks, isNative, log } from "../state.ts";
import { updateWidget } from "./widget.ts";

const Widget = registerPlugin<{
  inbox(): Promise<{ items: Told[] }>;
  filed(o: { ids: string[] }): Promise<void>;
  addListener(event: "inbox", fn: () => void): Promise<PluginListenerHandle>;
}>("TartanWidget");

let running: Promise<void> | null = null;
let again = false;

export function drainInbox(): Promise<void> {
  if (!isNative) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = drain().finally(() => {
    running = null;
    if (again) {
      again = false;
      void drainInbox();
    }
  });
  return running;
}

async function drain(): Promise<void> {
  // (An iPhone, or a build from before this, has no inbox.)
  const items = (await Widget.inbox().catch(() => null))?.items ?? [];
  if (!items.length) return;
  const filed: string[] = [];
  for (const t of items) {
    const res = await app.api.request("/api/home", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(t) }).catch(() => null);
    if (!res || res.status >= 500) break;
    if (!res.ok) log(`From the home screen, not kept: ${((await res.json().catch(() => ({}))) as { error?: string }).error ?? res.status}`);
    filed.push(t.id);
  }
  if (!filed.length) return;
  // The card first, so the home never asks again between the two.
  await updateWidget();
  await Widget.filed({ ids: filed }).catch(() => {});
  hooks.refresh();
}

/** At start: what's waiting, and whatever comes while Tartan runs. */
export function followInbox(): void {
  if (!isNative) return;
  void Widget.addListener("inbox", () => void drainInbox()).catch(() => {});
  void drainInbox();
}
