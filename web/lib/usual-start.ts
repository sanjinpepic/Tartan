/** Today at the clock time of [start] (an ISO time), as epoch ms, if that's still ahead; else undefined. */
export function usualStart(start: string | undefined, now: Date = new Date()): number | undefined {
  const m = start?.match(/T(\d{2}):(\d{2})/);
  if (!m) return undefined;
  const at = new Date(now);
  at.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return at.getTime() > now.getTime() ? at.getTime() : undefined;
}
