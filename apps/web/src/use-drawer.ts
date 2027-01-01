import { useContext, useLayoutEffect, useRef } from "preact/hooks";
import { DrawerSlide } from "./drawer-slide.ts";
import { DialogOpener, isDrawer, ShownDialog } from "./room-dialogs.tsx";
import { endsOpen, usePull } from "./use-pull.ts";

/**
 * The drawer of a phone: how it opens and shuts, by a tap or a pull. It is the room's dialog from
 * the moment any of it shows until none of it does. `isAway` is whether its tab is.
 */
export function useDrawer(isAway: boolean) {
  const tab = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDialogElement>(null);
  const open = useContext(DialogOpener);
  const { shown, close } = useContext(ShownDialog);
  const moves = useRef<Moves | null>(null);
  moves.current ??= new Moves();
  const drawer = moves.current;
  const isByKey = useLastInput();
  drawer.page = { tab, box, isAway, isByKey, open, close };

  const pull = usePull(drawer);
  useTabAway(isAway, tab, pull.cancel, isByKey);
  useLayoutEffect(() => {
    const element = box.current;
    // Gone with a wider window or with the room.
    return () => element?.close();
  }, []);

  return {
    tab,
    box,
    onPointerDown: pull.onPointerDown,
    isShown: isDrawer(shown),
    isPreview: shown === "peek",
    openByTap: () => drawer.openByTap(),
    slideShut: () => {
      pull.cancel();
      drawer.settle(false);
    },
    // The browser may shut it by itself, as it does for Escape pressed twice.
    closed: () => {
      if (!box.current?.open) drawer.shut();
    },
  };
}

/** A tab that goes takes the focus with it, and breaks off a pull. */
function useTabAway(
  isAway: boolean,
  tab: preact.RefObject<HTMLButtonElement | null>,
  cancel: () => void,
  isByKey: preact.RefObject<boolean>,
) {
  // Read while drawing, when the tab is still there.
  const wasHeld = document.activeElement === tab.current && tab.current !== null;
  useLayoutEffect(() => {
    if (!isAway) return;
    cancel();
    if (wasHeld) focusSong(tab.current, isByKey.current === true);
  }, [isAway]);
}

/**
 * Whether a key came last, and no press of a finger or the mouse. A browser's `:focus-visible`
 * cannot tell: some also ring what the page focuses after a tap.
 */
function useLastInput() {
  const isByKey = useRef(false);
  useLayoutEffect(() => {
    const listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    const note = (event: Event) => {
      isByKey.current = event.type === "keydown";
    };
    window.addEventListener("keydown", note, options);
    window.addEventListener("pointerdown", note, options);
    return () => listening.abort();
  }, []);
  return isByKey;
}

/** As when a vote opens: the reader's own side of it, else the song's name. */
function focusSong(from: Element | null, isByKey: boolean): void {
  const room = from?.closest(".room");
  const own = room?.querySelector<HTMLElement>('.side[aria-pressed="true"]');
  const target = own ?? room?.querySelector<HTMLElement>("h1");
  target?.focus({ preventScroll: true });
  // A keyboard's focus is never left out of sight. After a tap the page stays put.
  if (isByKey) target?.scrollIntoView({ block: "nearest" });
}

type Page = {
  tab: preact.RefObject<HTMLButtonElement | null>;
  box: preact.RefObject<HTMLDialogElement | null>;
  isAway: boolean;
  isByKey: preact.RefObject<boolean>;
  open: (dialog: "activity" | "peek", from: HTMLElement | null) => void;
  close: () => void;
};

/** What a tap, a pull and Close do. Between events it keeps where the drawer is heading. */
class Moves {
  /** Set at every draw. */
  page: Page | null = null;
  readonly #slide = new DrawerSlide();
  #isShown = false;
  #isHeadingOpen = false;
  #pull = { wasOpen: false, from: 0 };

  openByTap(): void {
    const box = this.page?.box.current;
    if (!box || box.open || this.page?.isAway) return;
    this.#show(box, "activity");
    this.settle(true);
  }

  take(dx: number): boolean {
    const box = this.page?.box.current;
    if (!box) return false;
    const wasOpen = this.#isHeadingOpen && box.open;
    if (box.open) this.#slide.hold(box);
    else {
      // From the tab, and only leftwards: rightwards there is nothing to bring.
      if (this.page?.isAway || dx > 0) return false;
      this.#show(box, "peek");
    }
    this.#pull = { wasOpen, from: this.#slide.at };
    return true;
  }

  follow(dx: number): void {
    const box = this.page?.box.current;
    if (box) this.#slide.put(box, this.#pull.from + dx);
  }

  letGo(speed: number): void {
    const { at, width } = this.#slide;
    this.settle(endsOpen({ wasOpen: this.#pull.wasOpen, at, width, speed }));
  }

  drop(): void {
    this.settle(this.#pull.wasOpen);
  }

  /** Slides it open, or shut and then away. */
  settle(isOpen: boolean): void {
    const box = this.page?.box.current;
    if (!box?.open) return;
    this.#isHeadingOpen = isOpen;
    if (isOpen) this.page?.open("activity", this.page.tab.current);
    this.#slide.slideTo(box, isOpen, isOpen ? undefined : () => this.shut());
  }

  shut(): void {
    if (!this.#isShown || this.page === null) return;
    const { tab, box, isByKey, close } = this.page;
    this.#isShown = false;
    this.#isHeadingOpen = false;
    box.current?.close();
    close();
    if (tab.current?.hidden) focusSong(tab.current, isByKey.current === true);
    else tab.current?.focus({ preventScroll: true });
  }

  /** Shows it wholly out of sight, ready to come in. */
  #show(box: HTMLDialogElement, as: "activity" | "peek"): void {
    this.#isShown = true;
    box.showModal();
    this.#slide.hold(box);
    this.#slide.put(box, this.#slide.width);
    this.page?.open(as, this.page.tab.current);
  }
}
