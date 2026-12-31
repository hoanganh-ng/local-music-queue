export function ordinal(place: number): string {
  const teen = place % 100 >= 11 && place % 100 <= 13;
  const ending = teen ? "th" : (["st", "nd", "rd"][(place % 10) - 1] ?? "th");
  return `${place}${ending}`;
}
