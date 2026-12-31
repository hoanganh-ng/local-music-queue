import { render } from "preact";
import { afterEach } from "vitest";
import { App, type Environment } from "../src/app.tsx";
import { openSessionChannel } from "../src/signed-out.ts";
import { Clock } from "./clock.ts";
import { StandInSocket, until } from "./stand-ins.ts";

export type Answer = readonly [status: number, body?: object];
/** A promise, so that a test can choose when the cloud answers. */
type Route = Answer | Promise<Answer>;

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  localStorage.clear();
});

const me: Answer = [200, { name: "Anh", who: "person-1", expiresAt: 1 }];

const desktop =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

type Browser = { isCopyRefused?: boolean; userAgent?: string };

/** One open tab, with a stand-in for the cloud. */
export function tab(path: string, routes: Record<string, Route> = {}, browser: Browser = {}) {
  window.history.replaceState(null, "", path);
  const requests: string[] = [];
  const bodies: unknown[] = [];
  const sockets: StandInSocket[] = [];
  const copied: string[] = [];
  const clock = new Clock();
  const channel = openSessionChannel();
  const cloud: { routes: Record<string, Route>; pixels?: Uint8ClampedArray } = {
    routes: { "GET /api/me": me, ...routes },
  };
  const environment: Environment = {
    fetch: async (address, init) => {
      const request = `${init?.method ?? "GET"} ${address}`;
      requests.push(request);
      if (typeof init?.body === "string") bodies.push(JSON.parse(init.body));
      const [status, body] = (await cloud.routes[request]) ?? [404];
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    },
    openSocket: (room, deliberate, events) => {
      const socket = new StandInSocket(deliberate, events, room);
      sockets.push(socket);
      return socket;
    },
    copy: async (text) => {
      if (browser.isCopyRefused) throw new Error("Copying refused");
      copied.push(text);
    },
    readPicture: async () => {
      if (cloud.pixels === undefined) throw new Error("No picture");
      return cloud.pixels;
    },
    later: clock.later,
    now: clock.now,
    random: () => 0,
    storage: localStorage,
    channel,
    userAgent: browser.userAgent ?? desktop,
  };
  const root = document.createElement("div");
  document.body.append(root);
  render(<App environment={environment} />, root);
  cleanups.push(() => {
    render(null, root);
    root.remove();
    channel.close();
  });

  const text = () => root.textContent ?? "";
  /** By its tooltip if it is only an icon, else by its words. */
  const words = (each: HTMLButtonElement) => each.title || each.textContent;
  const button = (name: string) =>
    [...root.querySelectorAll("button")].find((each) => words(each) === name);
  const field = (label: string) =>
    [...root.querySelectorAll("label")].find((each) => each.textContent?.startsWith(label))
      ?.control as HTMLInputElement | null | undefined;
  /** "dialog" presses the one in the open dialog, where a button's words are used twice. */
  const click = async (name: string, inside?: "dialog") => {
    const found = () =>
      inside === undefined
        ? button(name)
        : [...root.querySelectorAll<HTMLButtonElement>("dialog[open] button")].find(
            (each) => words(each) === name,
          );
    await until(() => found()?.disabled === false);
    found()?.click();
  };
  const submit = async (label: string, value: string, name: string) => {
    await until(() => field(label) != null);
    const input = field(label);
    if (input == null) throw new Error("No field");
    input.value = value;
    await click(name);
  };
  const socket = async (number = 1) => {
    await until(() => sockets.length >= number);
    const found = sockets[number - 1];
    if (found === undefined) throw new Error("No socket");
    return found;
  };
  return {
    root,
    text,
    button,
    field,
    click,
    submit,
    socket,
    sockets,
    requests,
    bodies,
    copied,
    clock,
    cloud,
  };
}
