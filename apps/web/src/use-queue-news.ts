import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { ordinal } from "./ordinal.ts";
import type { Arranged, Refusal } from "./page-actions.ts";
import type { RoomState } from "./room-connection.ts";
import { wordsFor } from "./wording.ts";

/** A refusal is shown. A change that was made can be seen in the queue, so it is only read out. */
type News = { readonly refused: string | null; readonly arranged: string | null };

/** The queue as it was when a move was asked for. */
export type Asked = { readonly entry: string; readonly order: string };

/** News that has not been given yet. It belongs to the name the connection was in. */
type Waiting = { readonly who: string | null } & (
  | { readonly reason: string }
  | { readonly change: NonNullable<Arranged>; readonly asked: Asked | null }
);

/** The lines that are up, with the name and the number of actions at the time they were given. */
type Given = News & { readonly who: string | null; readonly after: number };

const nothing: News = { refused: null, arranged: null };

const queueActions: ReadonlySet<string> = new Set([
  "remove-song",
  "move-song",
  "switch-auto-queue",
]);

/**
 * What the queue has to say about the last changes to it. News that comes while the queue cannot
 * be seen and heard waits here, because the connection forgets it at the next action, whatever
 * that is. It is given once, and stays up until an action after that.
 */
export function useQueueNews(
  state: RoomState,
  view: RoomView,
  asked: preact.RefObject<Asked | null>,
  isShown: boolean,
): News {
  const canGive = useOnceShown(isShown);
  const titles = useTitles(view);
  const waiting = useWaiting(state, asked);
  const given = useRef<Given>({ ...nothing, who: state.who, after: state.asked });

  if (given.current.after !== state.asked || given.current.who !== state.who) {
    given.current = { ...nothing, who: state.who, after: state.asked };
  }
  const next = waiting.current;
  if (next !== null && next.who !== state.who) waiting.current = null;
  else if (next !== null && canGive) {
    const words = wordsOf(next, view, titles);
    if (words !== null) {
      given.current = { ...given.current, ...words };
      waiting.current = null;
    }
  }
  return given.current;
}

/**
 * True a moment after the queue is shown, since a screen reader hears only what changes in a
 * place that is already there.
 */
function useOnceShown(isShown: boolean): boolean {
  const [wasShown, setShown] = useState(isShown);
  useEffect(() => setShown(isShown), [isShown]);
  return isShown && wasShown;
}

/** A removed song is no longer in the view, so titles are kept from earlier ones. */
function useTitles(view: RoomView): ReadonlyMap<string, string> {
  const titles = useRef(new Map<string, string>());
  for (const { entry, song } of view.waiting) titles.current.set(entry, song.title);
  return titles.current;
}

/** The newest news of the queue, except that a mere confirmation does not replace a refusal. */
function useWaiting({ who, refused, arranged }: RoomState, asked: preact.RefObject<Asked | null>) {
  const waiting = useRef<Waiting | null>(null);
  // The connection hands out the same object until it has another.
  const heard = useRef<{ refused: Refusal | null; arranged: Arranged }>({
    refused: null,
    arranged: null,
  });
  const isRefusalWaiting = waiting.current !== null && "reason" in waiting.current;
  if (arranged !== null && arranged !== heard.current.arranged && !isRefusalWaiting) {
    waiting.current = { who, change: arranged, asked: asked.current };
  }
  if (refused !== null && refused !== heard.current.refused && queueActions.has(refused.action)) {
    waiting.current = { who, reason: refused.reason };
  }
  heard.current = { refused, arranged };
  return waiting;
}

/** Null until the view shows the change, because the answer may arrive before the view. */
function wordsOf(
  news: Waiting,
  view: RoomView,
  titles: ReadonlyMap<string, string>,
): Partial<News> | null {
  if ("reason" in news) return { refused: wordsFor(news.reason) };
  const { action, entry } = news.change;
  const place = view.waiting.findIndex((each) => each.entry === entry) + 1;
  const title = titles.get(entry) ?? "";
  if (action === "remove-song") return place === 0 ? { arranged: `Removed ${title}.` } : null;
  const isOld = news.asked?.entry === entry && news.asked.order === orderOf(view);
  // A song that has started meanwhile has no place to name.
  return place === 0 || isOld ? null : { arranged: `${title}, now ${ordinal(place)} in line.` };
}

export function orderOf(view: RoomView): string {
  return view.waiting.map((entry) => entry.entry).join();
}
