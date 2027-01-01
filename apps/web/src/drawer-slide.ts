const slide = { duration: 260, easing: "cubic-bezier(.2,.8,.3,1)" };

/**
 * Where the drawer stands: 0 is open, its width is shut. Only `transform` is written, and the
 * page is read only when a movement begins.
 */
export class DrawerSlide {
  #at = 0;
  #width = 0;
  #moving: Animation | null = null;

  get at() {
    return this.#at;
  }

  get width() {
    return this.#width;
  }

  /** Stops it where it is, part way through a slide too. */
  hold(box: HTMLElement): void {
    this.#width = box.offsetWidth;
    if (this.#moving?.playState === "running") {
      const { transform } = getComputedStyle(box);
      this.put(box, new DOMMatrix(transform).m41);
    }
    this.#stop();
  }

  put(box: HTMLElement, at: number): void {
    this.#at = Math.max(0, Math.min(this.#width, at));
    box.style.transform = this.#at === 0 ? "" : `translateX(${this.#at}px)`;
  }

  /** Slides from where it is to open or shut, and then says so. */
  slideTo(box: HTMLElement, isOpen: boolean, arrived: () => void = () => {}): void {
    this.#stop();
    const from = this.#at;
    this.put(box, isOpen ? 0 : this.#width);
    const isStill = from === this.#at;
    if (isStill || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      arrived();
      return;
    }
    const frames = [from, this.#at].map((at) => ({ transform: `translateX(${at}px)` }));
    this.#moving = box.animate(frames, slide);
    this.#moving.onfinish = arrived;
  }

  #stop(): void {
    if (this.#moving === null) return;
    this.#moving.onfinish = null;
    this.#moving.cancel();
    this.#moving = null;
  }
}
