import { Logo } from "./logo.tsx";
import { Sleeves } from "./sleeves.tsx";

/** A page that has one thing to say, in one panel. */
export function OnePanel({
  heading,
  children,
}: {
  heading: string;
  children: preact.ComponentChildren;
}) {
  return (
    <div class="alone">
      <header>
        <Logo isLink />
      </header>
      <main>
        <section>
          <Sleeves />
          {/* A live region that stays, so a new heading is heard when the state changes. */}
          <div role="status">
            <h1>{heading}</h1>
          </div>
          {children}
          <a class="btn plain to-home" href="/">
            Home
          </a>
        </section>
      </main>
    </div>
  );
}
