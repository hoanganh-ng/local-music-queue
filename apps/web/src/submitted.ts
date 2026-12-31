/** What was typed into a form's only field. It also keeps the browser from leaving the page. */
export function submitted(event: Event): string {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  return form.querySelector("input")?.value.trim() ?? "";
}
