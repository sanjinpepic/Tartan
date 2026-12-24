/**
 * Where a tapped notification leads, on both phones: a reminder opens Today; the nudge after a
 * session syncs now and opens its strength log, or Today; Sunday's review opens Coach; the note
 * after a run opens that run at its moments, or Today when the coach asks how you feel now.
 */
import { autoSync } from "../sync.ts";
import { listenForReminderTaps, type ReminderTap } from "./schedule.ts";
import { shellWorkout } from "./shell.ts";

/** The screen a tap opens; null for a run's note, which opens that run. */
export const tapScreen = (t: ReminderTap): string | null =>
  t.key === "run" && t.activity && !t.ask ? null : t.after && t.kind === "strength" && t.date ? `#lift/${t.date}` : t.key === "review" ? "#coach" : "#today";

export function followTaps(): void {
  void listenForReminderTaps((t) => {
    const to = tapScreen(t);
    if (to === null) {
      // Opened from the notification, the native screens may still be starting: try for a few seconds.
      const id = t.activity!;
      let tries = 0;
      const open = () => void (shellWorkout(id, "moments") || (++tries < 20 && setTimeout(open, 300)));
      return open();
    }
    location.hash = to;
    // After a session: bring it in. Sunday's review: it runs with the sync.
    if (t.after || t.key === "review") void autoSync(true, "open");
  });
}
