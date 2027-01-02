import { Logo } from "./logo.tsx";
import { Sleeves } from "./sleeves.tsx";

/** A page that has one thing to say, in one panel. */
export function OnePanel({
  heading,
  reason,
  art = <Sleeves />,
  hasHome = true,
  children,
}: {
  heading: preact.ComponentChildren;
  /** Why, when the heading says that something was refused. */
  reason?: string | undefined;
  /** What stands above the heading. */
  art?: preact.ComponentChildren;
  /** Without it, the way home is the logo. */
  hasHome?: boolean;
  children?: preact.ComponentChildren;
}) {
  return (
    <div class="alone">
      <header>
        <Logo isLink />
      </header>
      <main>
        <section>
          {art}
          {/* A live region that stays, so what is new is heard when the state changes. */}
          <div role="status">
            {/* Takes the focus when the page that had it turns into this one. */}
            <h1 tabIndex={-1}>{heading}</h1>
            {reason !== undefined && <p class="lead">{reason}</p>}
          </div>
          {children}
          {hasHome && (
            <a class="btn plain to-home" href="/">
              Home
            </a>
          )}
        </section>
      </main>
    </div>
  );
}
