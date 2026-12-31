/** A form, so that signing in is a real button that leaves the page and comes back to it. */
export function SignIn({ returnPath }: { returnPath: string }) {
  return (
    <form action="/auth/google/start">
      <input type="hidden" name="return" value={returnPath} />
      <button type="submit">Sign in with Google</button>
    </form>
  );
}
