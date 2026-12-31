import { Logo } from "./logo.tsx";
import { Sleeves } from "./sleeves.tsx";

/** A page that has one thing to say, in one panel. */
export function OnePanel({
  heading,
  reason,
  children,
}: {
  heading: string;
  /** Why, when the heading says that something was refused. */
  reason?: string | undefined;
  children?: preact.ComponentChildren;
}) {
  return (
    <div class="alone">
      <header>
        <Logo isLink />
      </header>
      <main>
        <section>
          <Sleeves />
          {/* A live region that stays, so what is new is heard when the state changes. */}
          <div role="status">
            <h1>{heading}</h1>
            {reason !== undefined && <p class="lead">{reason}</p>}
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
