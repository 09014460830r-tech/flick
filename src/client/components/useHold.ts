import { useEffect, useRef } from "react";

export interface Hold {
  /** Pointer position when the card was picked up. */
  x: number;
  y: number;
}

interface Options {
  /** Whether this card may be dragged up and down inside its tab. */
  canReorder: boolean;
  /** The pointer moved sideways (or up into the tabs): carry the card to a lane instead. */
  onCarry: (x: number, y: number) => void;
  /** Dropped at another spot in the list; `to` counts only the rows still in the list. */
  onReorder: (to: number) => void;
  onEnd: () => void;
}

const DECIDE = 12;
/** How far sideways a vertical drag may wander before it turns into carrying. */
const ESCAPE_X = 64;
const SETTLE_MS = 200;

const rowsOf = (row: HTMLElement) =>
  [...(row.parentElement?.children ?? [])].filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.dataset.present === "true",
  );

/**
 * What a held card does next. Dragging mostly up or down slides it to a new place in the
 * same list while the others make room; dragging sideways — or up into the tab bar —
 * hands over to carrying it to another tab. Letting go without moving does nothing.
 */
export function useHold(rowRef: React.RefObject<HTMLElement | null>, hold: Hold | null, options: Options) {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    const row = rowRef.current;
    if (!hold || !row) return;
    const rows = rowsOf(row);
    const from = rows.indexOf(row);
    const rects = rows.map((r) => r.getBoundingClientRect());
    const gap = rows.length > 1 ? Math.max(0, rects[1].top - rects[0].bottom) : 0;
    const step = rects[from].height + gap;
    const mid = (i: number) => rects[i].top + rects[i].height / 2;
    const tabsBottom = document.querySelector("[role=tablist]")?.getBoundingClientRect().bottom ?? 0;
    const canReorder = latest.current.canReorder && rows.length > 1 && from >= 0;

    let mode: "pending" | "reorder" | "done" = "pending";
    let to = from;
    const shiftOthers = () =>
      rows.forEach((r, i) => {
        if (i === from) return;
        const shift = from < to && i > from && i <= to ? -step : to < from && i >= to && i < from ? step : 0;
        r.style.translate = shift ? `0 ${shift}px` : "";
      });
    const reset = () => rows.forEach((r) => (r.style.translate = ""));
    /** Drops the offsets at once: the rows have just been re-rendered in those very places. */
    const snap = () => {
      rows.forEach((r) => r.classList.add("snap"));
      reset();
      void row.offsetHeight;
      rows.forEach((r) => r.classList.remove("snap"));
    };

    const carry = (e: PointerEvent) => {
      mode = "done";
      row.classList.remove("reordering");
      reset();
      latest.current.onCarry(e.clientX, e.clientY);
    };

    const onMove = (e: PointerEvent) => {
      if (mode === "done") return;
      const dx = e.clientX - hold.x;
      const dy = e.clientY - hold.y;
      if (mode === "pending") {
        if (Math.hypot(dx, dy) < DECIDE) return;
        if (!canReorder || Math.abs(dx) >= Math.abs(dy)) return carry(e);
        mode = "reorder";
        row.classList.add("reordering");
      }
      if (Math.abs(dx) > ESCAPE_X || e.clientY < tabsBottom) return carry(e);
      row.style.translate = `0 ${dy}px`;
      const center = mid(from) + dy;
      let next = from;
      for (let i = from + 1; i < rows.length && center > mid(i); i++) next = i;
      for (let i = from - 1; i >= 0 && center < mid(i); i--) next = i;
      if (next !== to) {
        to = next;
        navigator.vibrate?.(6);
        shiftOthers();
      }
    };

    const onUp = () => {
      if (mode === "done") return;
      const wasReordering = mode === "reorder";
      mode = "done";
      if (!wasReordering || to === from) {
        row.classList.remove("reordering");
        reset();
        latest.current.onEnd();
        return;
      }
      // Glide into the gap, then commit the new order with every row already in place.
      const offset = to > from ? rects[to].bottom - rects[from].bottom : rects[to].top - rects[from].top;
      row.classList.remove("reordering");
      row.classList.add("settling");
      row.style.translate = `0 ${offset}px`;
      window.setTimeout(() => {
        row.classList.remove("settling");
        latest.current.onReorder(to);
        snap();
        latest.current.onEnd();
      }, SETTLE_MS);
    };

    // While a card is held, the page must not scroll under the finger.
    const stopScroll = (e: TouchEvent) => e.preventDefault();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("touchmove", stopScroll, { passive: false });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("touchmove", stopScroll);
      if (mode !== "done") {
        row.classList.remove("reordering");
        reset();
      }
    };
  }, [hold, rowRef]);
}
