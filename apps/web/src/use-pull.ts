import { useCallback, useLayoutEffect, useRef } from "preact/hooks";

// Less than this is a tap that trembles, and faster than this is a flick.
const slopPx = 10;
const quickPxPerMs = 0.5;
// The speed at letting go is that of the last moment, so that a pull held still has none.
const lastMs = 100;

/** What a finger that has moved this far is doing. Up and down belongs to the chat's scrolling. */
export function pullKind(dx: number, dy: number): "still" | "pull" | "scroll" {
  if (Math.hypot(dx, dy) < slopPx) return "still";
  return Math.abs(dx) > Math.abs(dy) ? "pull" : "scroll";
}

type Point = { readonly x: number; readonly time: number };

/** Pixels a millisecond, to the right, over the last moment before letting go. */
export function speedOf(way: readonly Point[], end: Point): number {
  const from = way.find((each) => end.time - each.time <= lastMs);
  if (from === undefined || end.time <= from.time) return 0;
  return (end.x - from.x) / (end.time - from.time);
}

/** Places are pixels from fully open, to the right: 0 is open, the width is shut. */
type Release = { wasOpen: boolean; at: number; width: number; speed: number };

/** Whether a drawer let go here opens, or goes back to being shut. */
export function endsOpen({ wasOpen, at, width, speed }: Release): boolean {
  if (Math.abs(speed) > quickPxPerMs) return speed < 0;
  // A third of the way from where it came.
  return wasOpen ? at <= width / 3 : width - at > width / 3;
}

/** What a pull moves. */
export type Pulled = {
  /** A pull this way has begun. False if there is nothing for it to move. */
  take: (dx: number) => boolean;
  /** How far the finger is to the right of where it began. */
  follow: (dx: number) => void;
  letGo: (speed: number) => void;
  /** Something else got in the way: back to where it was going before the pull. */
  drop: () => void;
};

/**
 * Follows a finger or the mouse from a press on the tab or on the drawer, and says when it lets
 * go. Returns the handler for the press, and a way to break the pull off.
 */
export function usePull(pulled: Pulled) {
  const breakOff = useRef<((isDropped: boolean) => void) | null>(null);
  const latest = useRef(pulled);
  latest.current = pulled;

  const onPointerDown = useCallback((event: PointerEvent) => {
    // One finger at a time, and with a mouse the main button.
    if (breakOff.current !== null || !event.isPrimary || event.button !== 0) return;
    breakOff.current = follow(event, latest, () => {
      breakOff.current = null;
    });
  }, []);
  const cancel = useCallback(() => breakOff.current?.(true), []);
  // With the drawer gone there is nothing left to put back.
  useLayoutEffect(() => () => breakOff.current?.(false), []);
  return { onPointerDown, cancel };
}

/**
 * Listens on the window, because the tab lies behind the drawer once that is shown, and the
 * mouse may leave either. Returns the way to break off.
 */
function follow(down: PointerEvent, pulled: { current: Pulled }, done: () => void) {
  const way: Point[] = [{ x: down.clientX, time: down.timeStamp }];
  let isPulling = false;
  const listening = new AbortController();
  const end = () => {
    listening.abort();
    done();
  };
  const breakOff = (isDropped: boolean) => {
    end();
    if (isDropped && isPulling) pulled.current.drop();
  };
  const interrupted = () => breakOff(true);
  const move = (event: PointerEvent) => {
    if (event.pointerId !== down.pointerId) return;
    // The button was let go where the page could not hear it.
    if (event.pointerType === "mouse" && event.buttons === 0) return interrupted();
    const dx = event.clientX - down.clientX;
    if (!isPulling) {
      const kind = pullKind(dx, event.clientY - down.clientY);
      // A scroll stays one to its end.
      if (kind === "scroll") return end();
      if (kind === "still") return;
      if (!pulled.current.take(dx)) return end();
      isPulling = true;
    }
    way.push({ x: event.clientX, time: event.timeStamp });
    pulled.current.follow(dx);
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId !== down.pointerId) return;
    end();
    if (!isPulling) return;
    swallowClick();
    pulled.current.letGo(speedOf(way, { x: event.clientX, time: event.timeStamp }));
  };
  const cancelled = (event: PointerEvent) => {
    if (event.pointerId === down.pointerId) interrupted();
  };
  const second = (event: PointerEvent) => {
    if (event.pointerId !== down.pointerId) interrupted();
  };
  const options = { signal: listening.signal };
  window.addEventListener("pointermove", move, options);
  window.addEventListener("pointerup", up, options);
  window.addEventListener("pointercancel", cancelled, options);
  window.addEventListener("pointerdown", second, { ...options, capture: true });
  window.addEventListener("blur", interrupted, options);
  return breakOff;
}

/** A browser may send a click when a pull is let go, which must not open or shut anything. */
function swallowClick(): void {
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal };
  const stop = (event: Event) => {
    listening.abort();
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", stop, options);
  // Only the click of this release: the next press or key is another matter.
  window.addEventListener("pointerdown", () => listening.abort(), options);
  window.addEventListener("keydown", () => listening.abort(), options);
  window.setTimeout(() => listening.abort(), 300);
}
