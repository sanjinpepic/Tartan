/**
 * The sync board, tapped: each source's lane in words (when it last came in, or what went
 * wrong and what to try), a button to sync it now, and when Tartan syncs by itself.
 */
import { el, icon } from "../lib/dom.ts";
import { BOARD, boardModel, onBoard, type LaneModel } from "../lib/board.ts";
import { dragToClose } from "./detail.ts";

export function openBoard(): void {
  const dialog = el("dialog", { class: "sheet board-sheet", "aria-labelledby": "board-title" });
  let off = () => {};
  const close = () => {
    if (!dialog.open) return;
    dialog.classList.add("closing");
    setTimeout(() => dialog.close(), 240);
  };
  dialog.addEventListener("close", () => {
    off();
    dialog.remove();
  });
  dialog.addEventListener("click", (e) => e.target === dialog && close());
  const list = el("div", { class: "board-lanes" });
  // The same model as the chip and Android's sheet (lib/board.ts), so they never disagree.
  const row = (m: LaneModel) => {
    const go = el("button", { type: "button", class: `btn ${m.failed ? "filled" : "tonal"} small`, disabled: m.busy }, m.busy ? "Syncing…" : m.failed ? "Try again" : "Sync now");
    go.onclick = () => void BOARD[m.id].sync();
    return el(
      "section",
      { class: "board-lane", "data-state": m.state === "on" ? "ok" : m.state, "data-lane": m.id },
      el("span", { class: "board-ic", "aria-hidden": "true" }, icon(m.glyph)),
      el("div", { class: "board-text" }, el("h3", {}, m.name), el("p", { class: "board-status" }, m.status)),
      go,
    );
  };
  const draw = () => list.replaceChildren(...boardModel().map(row));
  dialog.append(
    el(
      "div",
      { class: "sheet-body" },
      el("div", { class: "grabber", "aria-hidden": "true" }),
      el("header", { class: "sheet-head board-head" }, el("div", {}, el("h2", { id: "board-title" }, "Your data"), el("p", { class: "sub" }, "Where your workouts come in from, and when they last did.")), el("button", { type: "button", class: "icon-btn", "aria-label": "Close", onclick: close }, icon("close"))),
      list,
      el("p", { class: "board-note" }, icon("clock", "ic xs"), "Tartan syncs by itself when you open it, when you come back after 20 minutes, and every hour while it's open.", matchMedia("(pointer: coarse)").matches ? " Pull down on Today to sync everything at once." : ""),
    ),
  );
  document.body.append(dialog);
  dragToClose(dialog);
  off = onBoard(draw);
  dialog.showModal();
}
