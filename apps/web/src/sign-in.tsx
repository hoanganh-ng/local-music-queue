import { Icon } from "./icon.tsx";

/** A form, so that signing in is a real button that leaves the page and comes back to it. */
export function SignIn({ returnPath }: { returnPath: string }) {
  return (
    <form action="/auth/google/start">
      <input type="hidden" name="return" value={returnPath} />
      <button type="submit" class="btn google">
        <Icon name="google" />
        Continue with Google
      </button>
    </form>
  );
}
