import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { Chat } from "./chat.tsx";
import { Icon } from "./icon.tsx";
import { QueueList, WaitingCount } from "./queue-list.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { TabRecord } from "./tab-record.tsx";
import { useActivityNews } from "./use-activity-news.ts";
import { useTabFocus } from "./use-tab-focus.ts";

type Props = {
  connection: RoomConnection;
  view: RoomView;
  isNarrow: boolean;
  /** Whether results lie over the tabs and their panels. */
  isCovered: boolean;
  /** Whether a modal dialog is open over the page. */
  isBehindDialog: boolean;
  /** Whether a phone's drawer with the activity is. */
  isDrawerOpen: boolean;
  /** Whether the focus is in that drawer or on its tab. */
  isDrawerHeld: boolean;
};

const tabs = [
  { id: "queue", icon: "queue", words: "Queue" },
  { id: "activity", icon: "chat", words: "Activity" },
] as const;

type TabId = (typeof tabs)[number]["id"];

/**
 * The queue and the activity behind two tabs. A phone shows the queue alone. The queue stays the
 * same elements at both widths, and behind the other tab it keeps its size, so also its place.
 */
export function RoomTabs(props: Props) {
  const { connection, view, isNarrow, isCovered } = props;
  // Kept while the window is narrow, so that turning a tablet back finds the same tab.
  const [chosen, setChosen] = useState<TabId>("queue");
  const bar = useRef<HTMLDivElement>(null);
  const queue = useRef<HTMLDivElement>(null);
  const activity = useRef<HTMLDivElement>(null);
  const queueTab = useRef<HTMLButtonElement>(null);
  useTabFocus({ isNarrow, isQueueOpen: chosen === "queue", bar, queue, activity });
  useTakeOver(props, setChosen, bar);
  useSlideIn(chosen, chosen === "queue" ? queue : activity);
  const isInSight = !isCovered && !props.isBehindDialog;
  const hasNews = useActivityNews(connection, isInSight && !isNarrow && chosen === "activity");

  const panel = (id: TabId): preact.HTMLAttributes<HTMLDivElement> => {
    if (isNarrow) return { class: "panel" };
    const inert = chosen !== id;
    const named = { id: `panel-${id}`, "aria-labelledby": `tab-${id}` };
    const shared = { role: "tabpanel", inert, ...named } as const;
    // The chat has its own scrolling area, which takes the focus.
    if (id === "activity") return { class: "panel is-chat", ...shared };
    // It takes the focus, or a queue without buttons could not be scrolled with the keyboard.
    return { class: "panel", tabIndex: 0, ...shared };
  };

  return (
    <>
      {!isNarrow && (
        <div class="tabs" ref={bar}>
          <TabList chosen={chosen} choose={setChosen} queueTab={queueTab} hasNews={hasNews} />
          <TabRecord connection={connection} view={view} chosen={chosen} isCovered={isCovered} />
          {chosen === "queue" && <WaitingCount {...view.ownWaiting} />}
        </div>
      )}
      <div ref={queue} {...panel("queue")}>
        <QueueList
          connection={connection}
          view={view}
          hasHeading={isNarrow}
          isShown={isInSight && (isNarrow || chosen === "queue")}
          lastResort={queueTab}
        />
      </div>
      {!isNarrow && (
        <div ref={activity} {...panel("activity")}>
          <Chat connection={connection} />
        </div>
      )}
    </>
  );
}

type ListProps = {
  chosen: TabId;
  choose: (next: TabId) => void;
  queueTab: preact.RefObject<HTMLButtonElement | null>;
  /** Whether Activity holds something new. */
  hasNews: boolean;
};

function TabList({ chosen, choose, queueTab, hasNews }: ListProps) {
  const onKeyDown = (event: KeyboardEvent & { currentTarget: HTMLElement }) => {
    const at = tabs.findIndex((each) => each.id === chosen);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: tabs.length - 1 }[event.key];
    const next = to === undefined ? undefined : tabs.at(to % tabs.length);
    if (next === undefined) return;
    // Else Home and End would scroll as well.
    event.preventDefault();
    choose(next.id);
    event.currentTarget.querySelector<HTMLElement>(`#tab-${next.id}`)?.focus();
  };

  return (
    <div class="tablist" role="tablist" aria-label="Queue and activity" onKeyDown={onKeyDown}>
      {tabs.map(({ id, icon, words }) => (
        <button
          key={id}
          {...(id === "queue" ? { ref: queueTab } : {})}
          type="button"
          class="tab"
          role="tab"
          id={`tab-${id}`}
          aria-selected={chosen === id}
          aria-controls={`panel-${id}`}
          aria-label={id === "activity" && hasNews ? "Activity, something new" : undefined}
          tabIndex={chosen === id ? 0 : -1}
          onClick={() => choose(id)}
        >
          <span class="slot">
            <Icon name={icon} />
          </span>
          {words}
          {id === "activity" && hasNews && <span class="new" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

/**
 * A window that widens with the drawer open shows the activity in its tab instead. A focus on
 * the drawer's closed tab, or in a drawer only pulled into view, goes to the chosen tab.
 */
function useTakeOver(
  { isNarrow, isDrawerOpen, isDrawerHeld }: Props,
  choose: (next: TabId) => void,
  bar: preact.RefObject<HTMLDivElement | null>,
) {
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    const tab = (which: string) => bar.current?.querySelector<HTMLElement>(which);
    const options = { preventScroll: true };
    if (!isNarrow && wasOpen.current) {
      choose("activity");
      tab("#tab-activity")?.focus(options);
    } else if (!isNarrow && isDrawerHeld) {
      tab('[aria-selected="true"]')?.focus(options);
    }
    wasOpen.current = isDrawerOpen;
  });
}

const slide = { duration: 320, easing: "cubic-bezier(.2,.8,.3,1)" };

/** What was chosen comes in from its own side. */
function useSlideIn(chosen: TabId, panel: preact.RefObject<HTMLDivElement | null>) {
  const shown = useRef(chosen);
  useLayoutEffect(() => {
    if (shown.current === chosen) return;
    shown.current = chosen;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = `translateX(${chosen === "queue" ? -28 : 28}px)`;
    panel.current?.animate(
      [
        { opacity: 0, transform: from },
        { opacity: 1, transform: "none" },
      ],
      slide,
    );
  }, [chosen, panel]);
}
