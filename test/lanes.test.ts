import { expect, test } from "bun:test";
import { plainSyncError, plainWatchError } from "../web/lib/lanes.ts";

test("Strava failures read as what happened and what to try", () => {
  const say = (m: string) => plainSyncError("strava", new Error(m)).text;
  expect(say("java.security.cert.CertPathValidatorException: Trust anchor for certification path not found.")).toBe("The phone couldn't trust the connection to Strava.");
  expect(say("javax.net.ssl.SSLHandshakeException: Chain validation failed")).toBe("The phone couldn't trust the connection to Strava.");
  expect(say("HTTP 429 Too Many Requests")).toBe("Strava asked Tartan to slow down.");
  expect(say("401 Unauthorized")).toBe("Strava wants you to sign in again.");
  expect(say("Failed to fetch")).toBe("Couldn't reach Strava.");
});

test("a watch failure is plain, and keeps the words that say what to do", () => {
  // Not Android's settings in a browser (the tests run as one).
  expect(plainSyncError("watch", new Error("permission denied")).fix).toBe("Allow Bluetooth for this page in the browser's site settings.");
  expect(plainWatchError("the watch stopped the route at 512 of 2048 bytes (404)")).toBe("Your watch didn't take it. Nothing on the watch changed.");
  expect(plainWatchError("Hill is already on your watch. To put a changed version on, remove it on the watch first; nothing was sent")).toBe(
    "Hill is already on your watch. To put a changed version on, remove it on the watch first.",
  );
});
