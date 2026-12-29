export type Refused<Reason extends string> = { readonly ok: false; readonly reason: Reason };

export type Outcome<Reason extends string, Value extends object = object> =
  ({ readonly ok: true } & Value) | Refused<Reason>;

export function refuse<Reason extends string>(reason: Reason): Refused<Reason> {
  return { ok: false, reason };
}
